import { getCurrentUserJWT } from "../api/auth";
import { fetchFriendRequests, fetchFriends } from "../api/friends";
import { fetchNotifications } from "../api/notifications";
import {
  fetchAllCategories,
  fetchAllLists,
  fetchCategorySortAlpha,
  fetchListDetails,
  fetchListsSortOrder,
  getSelectedCategory,
} from "../api/todos";
import { setAppCache, setHomeCache, setHomePrefs, setListTodosCache, type HomePrefs } from "./storage";
import { applyPendingToHome, applyPendingToTodos, fetchSettled } from "./syncQueue";

/**
 * Scarica in blocco tutto ciò che l'app userà durante la sessione (liste con
 * i loro todo annidati, categorie, preferenze di ordinamento, amici,
 * richieste di amicizia, notifiche) e lo salva nelle cache locali, così che
 * ogni schermata legga da lì invece di rifare una fetch al proprio
 * mount/focus. Va chiamata una sola volta: subito dopo il login, oppure
 * all'avvio dell'app se l'utente risulta già loggato (token persistiti).
 *
 * Le sole SCRITTURE (creare/modificare/eliminare) restano gestite altrove
 * con optimistic update + coda di sync in background — qui si parla solo
 * del caricamento iniziale, in lettura.
 *
 * Ogni dataset è recuperato con `allSettled`: se uno fallisce (es. un
 * endpoint momentaneamente giù), non deve bloccare gli altri né far fallire
 * l'intero prefetch — le schermate che non trovano cache per quel dataset
 * ricadranno comunque sulla propria fetch on-demand come rete di sicurezza.
 */
export async function prefetchAll(): Promise<void> {
  const user = await getCurrentUserJWT();
  if (!user) return;

  const username: string = user.username ?? user.email ?? "unknown";

  // FASE 1 — essenziale per la Home, in parallelo ma solo 3 richieste:
  // liste, categorie, profilo (già in mano, solo da cachare). È la parte
  // che l'utente aspetta a vista, va scaricata per prima e velocemente.
  // Insieme a liste e categorie arrivano anche le preferenze della Home
  // (ordine liste, ordine categorie, categoria selezionata): senza averle
  // salvate qui, al primo avvio dopo il login la Home partiva con i valori
  // di default e li correggeva solo a fetch finita (liste che cambiano
  // ordine/categoria davanti agli occhi).
  const [lists, categories, listSort, catAlpha, selected] = await Promise.all([
    fetchSettled(() => fetchAllLists()).catch(() => null),
    fetchSettled(() => fetchAllCategories()).catch(() => null),
    fetchListsSortOrder().catch(() => null),
    fetchCategorySortAlpha().catch(() => null),
    getSelectedCategory().catch(() => null),
  ]);
  // Alla cache va ciò che l'utente vede davvero: i dati del server PIÙ le
  // modifiche ancora in coda. Salvare i dati puri del server cancellava dal
  // prossimo avvio liste e todo creati offline e non ancora sincronizzati.
  const merged = applyPendingToHome(
    Array.isArray(lists) ? lists : [],
    Array.isArray(categories) ? categories : []
  );
  // Se un fetch è fallito, la cache esistente resta com'è (non si scrive null).
  if (lists) setHomeCache("lists", merged.lists, username);
  if (categories) setHomeCache("categories", merged.categories, username);
  setAppCache("profile", user, username);

  // Preferenze della Home: si salvano solo le risposte valide, come fa la Home.
  const prefsPatch: Partial<HomePrefs> = {};
  if (listSort !== null && listSort !== undefined) prefsPatch.listSort = listSort;
  if (catAlpha !== null && catAlpha !== undefined) prefsPatch.categorySortAlpha = catAlpha;
  if (
    selected &&
    Object.prototype.hasOwnProperty.call(selected, "selected_category") &&
    Array.isArray(categories)
  ) {
    const id = selected.selected_category;
    prefsPatch.selectedCategoryId =
      id !== null && id !== undefined && merged.categories.some((c: { id: number }) => c.id === id) ? id : null;
  }
  if (Object.keys(prefsPatch).length > 0) setHomePrefs(prefsPatch);

  // FASE 2 — tutto il resto, A CONCORRENZA LIMITATA (non `Promise.all` a
  // raffica): il backend (PythonAnywhere free tier) ha di fatto un solo
  // worker. Sparare insieme una richiesta per il dettaglio di OGNI lista
  // (utenti con 15-20+ liste) più preferenze/amici/richieste/notifiche
  // significava decine di richieste simultanee che si accodavano a vicenda
  // — comprese quelle della UI stessa (Home, la lista che l'utente sta
  // davvero aprendo in quel momento) — ed è la causa del lag diffuso
  // lamentato. Qui si scarica un pezzo alla volta, con poche richieste
  // realmente in volo insieme.
  const listDetailsTasks: Array<() => Promise<void>> = Array.isArray(lists)
    ? lists.map((list: { id: number }) => async () => {
        const data = await fetchSettled(() => fetchListDetails(list.id)).catch(() => null);
        if (data) {
          setListTodosCache(list.id, {
            ...data,
            todos: applyPendingToTodos(list.id, data.todos ?? []),
          });
        }
      })
    : [];

  const otherTasks: Array<() => Promise<void>> = [
    () => fetchListsSortOrder().then(() => {}),
    () => fetchCategorySortAlpha().then(() => {}),
    () => getSelectedCategory().then(() => {}),
    () => fetchFriends().then((data) => setAppCache("friends", data, username)),
    () => fetchFriendRequests().then((data) => setAppCache("friendRequests", data, username)),
    () => fetchNotifications().then((data) => setAppCache("notifications", data, username)),
  ];

  // I dettagli delle liste (= le todo) PRIMA di tutto il resto: sono ciò
  // che l'utente aprirà per primo, mentre amici/notifiche/preferenze
  // servono solo se entra in quelle schermate. Con un backend a worker
  // singolo l'ordine della coda è di fatto l'ordine di arrivo dei dati:
  // mettere le todo in fondo significava averle in cache per ultime,
  // proprio quando l'utente le stava già aprendo a mano.
  await runWithLimit([...listDetailsTasks, ...otherTasks], PREFETCH_CONCURRENCY);
}

// Il prefetch gira in background mentre l'utente naviga: ogni sua richiesta
// occupa l'unico worker del backend, quindi la fetch della schermata che
// l'utente sta REALMENTE aprendo può ritrovarsi in coda dietro di esse e
// impiegare secondi. Le schermate segnalano qui il proprio lavoro urgente:
// finché ce n'è almeno uno in corso, il prefetch smette di partire con nuovi
// task (quelli già in volo finiscono) e riprende appena la UI ha finito.
let urgentRequests = 0;
const PAUSE_POLL_MS = 60;

/** Da usare attorno a una fetch che l'utente sta aspettando a vista. */
export async function withNetworkPriority<T>(work: () => Promise<T>): Promise<T> {
  urgentRequests++;
  try {
    return await work();
  } finally {
    urgentRequests--;
  }
}

async function waitWhilePaused(): Promise<void> {
  while (urgentRequests > 0) {
    await new Promise((resolve) => setTimeout(resolve, PAUSE_POLL_MS));
  }
}

/** Al massimo tante richieste in volo insieme quante ne regge comodamente il
 * backend a worker singolo, senza mettere in coda dietro di sé le richieste
 * della UI (Home, la lista che l'utente sta davvero aprendo). Le richieste
 * in eccesso attendono che si liberi uno slot invece di partire tutte subito. */
const PREFETCH_CONCURRENCY = 3;

async function runWithLimit(tasks: Array<() => Promise<void>>, limit: number): Promise<void> {
  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      // Cede il passo alle fetch che l'utente sta aspettando a vista.
      await waitWhilePaused();
      const task = tasks[cursor++];
      try {
        await task();
      } catch {
        // Un dataset non scaricato qui verrà comunque richiesto on-demand
        // dalla schermata che lo usa: non deve bloccare gli altri task.
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}
