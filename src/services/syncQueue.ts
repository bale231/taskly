import {
  archiveList as apiArchiveList,
  createCategory as apiCreateCategory,
  createList as apiCreateList,
  createTodo as apiCreateTodo,
  deleteList as apiDeleteList,
  deleteTodo as apiDeleteTodo,
  editCategory as apiEditCategory,
  editList as apiEditList,
  HttpError,
  toggleTodo as apiToggleTodo,
  unarchiveList as apiUnarchiveList,
  updateTodo as apiUpdateTodo,
} from "../api/todos";
import type { Category, Todo, TodoList } from "../types/todo";
import { kv } from "./kv";
import { renameListTodosCache } from "./storage";

/**
 * Coda persistente delle mutazioni (todo, liste, categorie) non ancora
 * confermate dal server: l'utente vede subito l'effetto di ogni azione, anche
 * offline o con connessione instabile, mentre in background la coda allinea
 * il backend appena possibile — anche dopo aver chiuso e riaperto l'app,
 * dato che è persistita.
 *
 * Gli ID temporanei (negativi, mai in conflitto con quelli veri del backend)
 * identificano ciò che è stato creato in locale: quando il server risponde,
 * vengono sostituiti ovunque con quelli reali (vedi remapIds).
 */

type PendingOp =
  | {
      id: string;
      type: "create";
      /** ID temporaneo negativo assegnato in locale, sostituito con quello
       * reale del server appena la creazione va a buon fine. */
      tempId: number;
      listId: number | string;
      title: string;
      quantity?: number | null;
      unit?: string | null;
      description?: string | null;
    }
  | { id: string; type: "toggle"; todoId: number }
  | { id: string; type: "delete"; todoId: number }
  | {
      id: string;
      type: "update";
      todoId: number;
      title: string;
      quantity?: number | null;
      unit?: string | null;
      description?: string | null;
    }
  | {
      id: string;
      type: "listCreate";
      tempId: number;
      name: string;
      color: string;
      categoryId: number | null;
      createdAt: string;
    }
  | { id: string; type: "listEdit"; listId: number; name: string; color: string; categoryId: number | null }
  | { id: string; type: "listDelete"; listId: number }
  | { id: string; type: "listArchive"; listId: number; archived: boolean }
  | { id: string; type: "catCreate"; tempId: number; name: string }
  | { id: string; type: "catEdit"; catId: number; name: string };

/** Ogni operazione può portare un contatore dei tentativi falliti per un
 * errore del server: dopo troppi, si scarta invece di bloccare la coda. */
type QueuedOp = PendingOp & { attempts?: number };

const QUEUE_KEY = "syncQueue:todos";
const TEMP_ID_KEY = "syncQueue:nextTempId";
const MAX_SERVER_ERROR_ATTEMPTS = 6;

let processing = false;
// Incrementato ogni volta che la coda porta a termine (o scarta) un'operazione:
// permette a chi sta scaricando dati dal server di accorgersi che, mentre
// aspettava la risposta, il server è cambiato e la risposta è già vecchia.
let queueEpoch = 0;
// Riesecuzioni concorrenti multiple (es. NetInfo che notifica "online" più
// volte di fila) devono comunque risultare in un solo giro sulla coda:
// questa promise fa da lock cooperativo tra le chiamate sovrapposte.
let currentRun: Promise<void> | null = null;

// Specchio in memoria della coda: enqueueX deve restare istantaneo anche con
// tap ravvicinati. La scrittura su MMKV è sincrona e leggera (la coda è
// piccola), quindi si persiste subito: se l'app viene chiusa a metà, nessuna
// mutazione accodata va persa.
let queueMemory: QueuedOp[] | null = null;

function loadQueueMemory(): QueuedOp[] {
  if (queueMemory) return queueMemory;
  const parsed = kv.getJSON<QueuedOp[]>(QUEUE_KEY);
  queueMemory = Array.isArray(parsed) ? parsed : [];
  return queueMemory;
}

function readQueue(): QueuedOp[] {
  return loadQueueMemory();
}

function writeQueue(queue: QueuedOp[]): void {
  queueMemory = queue;
  kv.setJSON(QUEUE_KEY, queue);
}

/** ID temporanei sempre negativi e decrescenti: non collidono mai con un
 * ID reale del backend (sempre positivo), e restano univoci tra riavvii.
 * Lo stesso contatore serve todo, liste e categorie. */
export async function nextTempId(): Promise<number> {
  const raw = kv.getString(TEMP_ID_KEY);
  const current = raw ? parseInt(raw, 10) : 0;
  const next = (Number.isFinite(current) ? current : 0) - 1;
  kv.setString(TEMP_ID_KEY, String(next));
  return next;
}

function genOpId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function push(op: PendingOp): void {
  const queue = readQueue();
  queue.push({ ...op, id: genOpId() } as QueuedOp);
  writeQueue(queue);
}

// --- ToDo ---

export async function enqueueCreateTodo(params: {
  tempId: number;
  listId: number | string;
  title: string;
  quantity?: number | null;
  unit?: string | null;
  description?: string | null;
}): Promise<void> {
  push({ id: "", type: "create", ...params });
}

export async function enqueueToggleTodo(todoId: number): Promise<void> {
  push({ id: "", type: "toggle", todoId });
}

export async function enqueueDeleteTodo(todoId: number): Promise<void> {
  const queue = readQueue();
  // Se il todo era stato creato offline (ID temporaneo mai confermato) e
  // viene eliminato prima di essere sincronizzato, non ha senso mandare al
  // server né la create né le operazioni successive su di esso: si annulla
  // tutto localmente invece di accodare un delete per un ID che il server
  // non conoscerà mai.
  const createOp = queue.find((op) => op.type === "create" && op.tempId === todoId);
  if (createOp) {
    writeQueue(queue.filter((op) => !opTargetsTodo(op, todoId)));
    return;
  }
  push({ id: "", type: "delete", todoId });
}

export async function enqueueUpdateTodo(params: {
  todoId: number;
  title: string;
  quantity?: number | null;
  unit?: string | null;
  description?: string | null;
}): Promise<void> {
  push({ id: "", type: "update", ...params });
}

// --- Liste ---

export async function enqueueCreateList(params: {
  tempId: number;
  name: string;
  color: string;
  categoryId: number | null;
  createdAt: string;
}): Promise<void> {
  push({ id: "", type: "listCreate", ...params });
}

export async function enqueueEditList(params: {
  listId: number;
  name: string;
  color: string;
  categoryId: number | null;
}): Promise<void> {
  push({ id: "", type: "listEdit", ...params });
}

// Liste appena eliminate: una risposta del server partita PRIMA che la DELETE
// fosse arrivata (backend lento, richieste in coda) può ancora contenerle e,
// arrivando a coda ormai vuota, le farebbe ricomparire per qualche istante
// (poi sparire alla fetch dopo, e così via). Si tengono "in lapide" per un
// po': applyPendingToHome le toglie comunque, anche dopo la conferma.
const DELETED_LIST_TTL_MS = 2 * 60 * 1000;
const deletedLists = new Map<number, number>();

function markListDeleted(listId: number): void {
  deletedLists.set(listId, Date.now() + DELETED_LIST_TTL_MS);
}

function isListDeleted(listId: number): boolean {
  const until = deletedLists.get(listId);
  if (until === undefined) return false;
  if (Date.now() > until) {
    deletedLists.delete(listId);
    return false;
  }
  return true;
}

export async function enqueueDeleteList(listId: number): Promise<void> {
  markListDeleted(listId);
  const queue = readQueue();
  // Lista creata offline e mai sincronizzata: sparisce senza che il server
  // ne sappia nulla, insieme a tutto ciò che era stato accodato al suo
  // interno (todo creati, spuntati, rinominati...).
  if (queue.some((op) => op.type === "listCreate" && op.tempId === listId)) {
    const tempTodoIds = new Set<number>();
    for (const op of queue) {
      if (op.type === "create" && String(op.listId) === String(listId)) tempTodoIds.add(op.tempId);
    }
    writeQueue(
      queue.filter((op) => {
        if (opTargetsList(op, listId)) return false;
        if ("todoId" in op && tempTodoIds.has(op.todoId)) return false;
        return true;
      })
    );
    return;
  }
  push({ id: "", type: "listDelete", listId });
}

export async function enqueueArchiveList(listId: number, archived: boolean): Promise<void> {
  push({ id: "", type: "listArchive", listId, archived });
}

// --- Categorie ---

export async function enqueueCreateCategory(params: { tempId: number; name: string }): Promise<void> {
  push({ id: "", type: "catCreate", ...params });
}

export async function enqueueEditCategory(catId: number, name: string): Promise<void> {
  push({ id: "", type: "catEdit", catId, name });
}

function opTargetsTodo(op: PendingOp, todoId: number): boolean {
  if (op.type === "create") return op.tempId === todoId;
  return "todoId" in op && op.todoId === todoId;
}

function opTargetsList(op: PendingOp, listId: number): boolean {
  switch (op.type) {
    case "listCreate":
      return op.tempId === listId;
    case "listEdit":
    case "listDelete":
    case "listArchive":
      return op.listId === listId;
    case "create":
      return String(op.listId) === String(listId);
    default:
      return false;
  }
}

/** True se esistono mutazioni non ancora confermate dal server. */
export async function hasPendingSync(): Promise<boolean> {
  return readQueue().length > 0;
}

/**
 * Riapplica le operazioni ANCORA IN CODA ai dati appena scaricati dal
 * server. Senza, un refresh della Home (a ogni ritorno in primo piano)
 * sovrascriverebbe con la versione del server ciò che l'utente ha appena
 * fatto ma che non è ancora stato confermato: la lista creata
 * un attimo fa sparirebbe, quella eliminata ricomparirebbe.
 */
export function applyPendingToHome(
  lists: TodoList[],
  categories: Category[]
): { lists: TodoList[]; categories: Category[] } {
  const queue = readQueue();
  if (queue.length === 0 && deletedLists.size === 0) return { lists, categories };

  let nextLists = lists;
  let nextCategories = categories;
  if (deletedLists.size > 0) nextLists = nextLists.filter((l) => !isListDeleted(l.id));

  const findCategory = (id: number | null): Category | null =>
    id === null ? null : nextCategories.find((c) => c.id === id) ?? null;

  for (const op of queue) {
    switch (op.type) {
      case "catCreate":
        if (!nextCategories.some((c) => c.id === op.tempId)) {
          nextCategories = [...nextCategories, { id: op.tempId, name: op.name, is_owner: true }];
        }
        break;
      case "catEdit":
        nextCategories = nextCategories.map((c) => (c.id === op.catId ? { ...c, name: op.name } : c));
        break;
      case "listCreate":
        if (!nextLists.some((l) => l.id === op.tempId)) {
          nextLists = [
            ...nextLists,
            {
              id: op.tempId,
              name: op.name,
              color: op.color,
              created_at: op.createdAt,
              todos: [],
              category: findCategory(op.categoryId),
              is_owner: true,
              is_archived: false,
              can_edit: true,
            },
          ];
        }
        break;
      case "listEdit":
        nextLists = nextLists.map((l) =>
          l.id === op.listId
            ? { ...l, name: op.name, color: op.color, category: findCategory(op.categoryId) }
            : l
        );
        break;
      case "listDelete":
        nextLists = nextLists.filter((l) => l.id !== op.listId);
        break;
      case "listArchive":
        nextLists = nextLists.map((l) => (l.id === op.listId ? { ...l, is_archived: op.archived } : l));
        break;
      default:
        break;
    }
  }

  return { lists: nextLists, categories: nextCategories };
}

/**
 * Come applyPendingToHome ma per i todo di UNA lista: riapplica create,
 * spunte, modifiche ed eliminazioni ancora in coda ai todo scaricati dal
 * server. Senza, aprire (o tornare in) una lista mentre ci sono modifiche
 * non ancora sincronizzate mostrava per un attimo — o per sempre — la
 * versione vecchia del server, facendo "sparire" ciò che l'utente aveva
 * appena aggiunto offline.
 */
export function applyPendingToTodos(listId: number | string, todos: Todo[]): Todo[] {
  const queue = readQueue();
  if (queue.length === 0) return todos;

  let next = todos;
  for (const op of queue) {
    switch (op.type) {
      case "create":
        if (String(op.listId) === String(listId) && !next.some((t) => t.id === op.tempId)) {
          next = [
            ...next,
            {
              id: op.tempId,
              title: op.title,
              completed: false,
              quantity: op.quantity ?? null,
              unit: op.unit ?? null,
              description: op.description ?? null,
            },
          ];
        }
        break;
      case "toggle":
        next = next.map((t) =>
          t.id === op.todoId
            ? { ...t, completed: !t.completed, ...(!t.completed && "is_important" in t ? { is_important: false } : {}) }
            : t
        );
        break;
      case "delete":
        next = next.filter((t) => t.id !== op.todoId);
        break;
      case "update":
        next = next.map((t) =>
          t.id === op.todoId
            ? {
                ...t,
                title: op.title,
                ...(op.quantity !== undefined ? { quantity: op.quantity } : {}),
                ...(op.unit !== undefined ? { unit: op.unit } : {}),
                ...(op.description !== undefined ? { description: op.description } : {}),
              }
            : t
        );
        break;
      default:
        break;
    }
  }
  return next;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Aspetta (al massimo qualche secondo) che la coda finisca il giro in corso. */
async function waitForQueueIdle(timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while ((processing || processQueueTimer) && Date.now() < deadline) await sleep(80);
}

/**
 * Scarica dati dal server in modo coerente con la coda: se mentre la richiesta
 * era in volo la coda ha completato (o stava completando) delle operazioni, la
 * risposta può essere precedente a quelle modifiche — quindi si ripete. Le
 * operazioni ancora in coda alla fine vengono poi riapplicate dai vari
 * applyPendingTo*. Al massimo 3 tentativi: oltre, meglio una risposta
 * leggermente vecchia che un ciclo infinito.
 */
export async function fetchSettled<T>(fetcher: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await waitForQueueIdle();
    const epoch = queueEpoch;
    const data = await fetcher();
    const settled = !processing && !processQueueTimer && queueEpoch === epoch;
    if (settled || attempt >= 2) return data;
  }
}

/**
 * Elabora la coda in ordine, una operazione alla volta. Chiamata dopo ogni
 * enqueue e alla riconnessione (vedi NetworkContext). Un errore di rete o un
 * guasto temporaneo del server interrompe il giro (si riprova al prossimo
 * trigger, l'operazione resta in coda); un rifiuto vero (4xx: es. lista/todo
 * già cancellati altrove) scarta la singola operazione e continua con le
 * successive, altrimenti un dato ormai non valido bloccherebbe la coda per
 * sempre.
 *
 * Debounced: tap ravvicinati (es. spuntare più todo in rapida sequenza)
 * entrano tutti nello stesso giro invece di uno a testa.
 */
const PROCESS_QUEUE_DEBOUNCE_MS = 150;
let processQueueTimer: ReturnType<typeof setTimeout> | null = null;

export async function processQueue(): Promise<void> {
  if (processQueueTimer) clearTimeout(processQueueTimer);
  return new Promise((resolve) => {
    processQueueTimer = setTimeout(() => {
      processQueueTimer = null;
      runProcessQueueNow().then(resolve);
    }, PROCESS_QUEUE_DEBOUNCE_MS);
  });
}

async function runProcessQueueNow(): Promise<void> {
  if (processing) return currentRun ?? undefined;
  processing = true;
  currentRun = runQueue().finally(() => {
    processing = false;
    currentRun = null;
  });
  return currentRun;
}

async function runQueue(): Promise<void> {
  for (;;) {
    const queue = readQueue();
    if (queue.length === 0) return;

    const op = queue[0];
    try {
      await applyOp(op);
      // Rimuove solo la prima: rilegge la coda ad ogni iterazione invece di
      // tenerne una copia, così un enqueue arrivato nel frattempo non viene
      // perso da una scrittura che sovrascriverebbe con uno snapshot vecchio.
      writeQueue(readQueue().filter((o) => o.id !== op.id));
      queueEpoch++;
    } catch (err) {
      const kind = classifyError(err);
      if (kind === "network") {
        // Rete assente o sessione da rinnovare: l'operazione resta in coda
        // intatta, si riprova al prossimo trigger (riconnessione, nuova azione).
        return;
      }
      if (kind === "server") {
        const attempts = (op.attempts ?? 0) + 1;
        if (attempts >= MAX_SERVER_ERROR_ATTEMPTS) {
          console.warn("syncQueue: operazione scartata dopo troppi errori", op, err);
          // Eliminazione mai riuscita: la lista esiste ancora sul server.
          if (op.type === "listDelete") deletedLists.delete(op.listId);
          writeQueue(readQueue().filter((o) => o.id !== op.id));
          queueEpoch++;
          continue;
        }
        writeQueue(readQueue().map((o) => (o.id === op.id ? { ...o, attempts } : o)));
        return;
      }
      console.warn("syncQueue: operazione scartata dopo errore applicativo", op, err);
      writeQueue(readQueue().filter((o) => o.id !== op.id));
      queueEpoch++;
    }
  }
}

async function applyOp(op: QueuedOp): Promise<void> {
  switch (op.type) {
    case "create": {
      const created = await apiCreateTodo(op.listId, op.title, op.quantity, op.unit, op.description);
      if (created?.id) remapIds(op.tempId, created.id);
      return;
    }
    case "toggle":
      await apiToggleTodo(op.todoId);
      return;
    case "delete":
      await apiDeleteTodo(op.todoId);
      return;
    case "update":
      await apiUpdateTodo(op.todoId, op.title, op.quantity, op.unit, op.description);
      return;
    case "listCreate": {
      const created = await apiCreateList(op.name, op.color, op.categoryId);
      if (!created?.id) throw new PermanentError("listCreate: risposta senza id");
      renameListTodosCache(op.tempId, created.id);
      remapIds(op.tempId, created.id);
      return;
    }
    case "listEdit":
      await apiEditList(op.listId, op.name, op.color, op.categoryId);
      return;
    case "listDelete":
      await apiDeleteList(op.listId);
      return;
    case "listArchive":
      if (op.archived) await apiArchiveList(op.listId);
      else await apiUnarchiveList(op.listId);
      return;
    case "catCreate": {
      const created = await apiCreateCategory(op.name);
      if (!created?.id) throw new PermanentError("catCreate: risposta senza id");
      remapIds(op.tempId, created.id);
      return;
    }
    case "catEdit":
      await apiEditCategory(op.catId, op.name);
      return;
  }
}

/** Sostituisce l'ID temporaneo con quello reale in tutte le operazioni
 * ancora in coda che lo referenziano (es. l'utente ha spuntato un todo, o
 * creato una lista dentro una categoria, prima che la creazione fosse
 * confermata), poi avvisa chi ha lo stato in memoria. */
function remapIds(tempId: number, realId: number): void {
  const remapped = readQueue().map((op): QueuedOp => {
    switch (op.type) {
      case "create":
        return String(op.listId) === String(tempId) ? { ...op, listId: realId } : op;
      case "toggle":
      case "delete":
      case "update":
        return op.todoId === tempId ? { ...op, todoId: realId } : op;
      case "listCreate":
        return op.categoryId === tempId ? { ...op, categoryId: realId } : op;
      case "listEdit":
        return {
          ...op,
          listId: op.listId === tempId ? realId : op.listId,
          categoryId: op.categoryId === tempId ? realId : op.categoryId,
        };
      case "listDelete":
      case "listArchive":
        return op.listId === tempId ? { ...op, listId: realId } : op;
      case "catEdit":
        return op.catId === tempId ? { ...op, catId: realId } : op;
      default:
        return op;
    }
  });
  writeQueue(remapped);
  tempIdListeners.forEach((listener) => listener(tempId, realId));
}

type TempIdListener = (tempId: number, realId: number) => void;
const tempIdListeners = new Set<TempIdListener>();

/** Un componente montato (es. HomeScreen, ListDetailScreen) si registra qui
 * per aggiornare l'ID nel proprio stato React quando una creazione in coda
 * viene confermata — altrimenti la UI resterebbe con l'ID temporaneo per
 * sempre, anche se il server ne ha ormai assegnato uno reale. Gli ID
 * temporanei sono unici fra todo, liste e categorie: ogni ascoltatore
 * cerca il proprio e ignora gli altri. */
export function onTempIdResolved(listener: TempIdListener): () => void {
  tempIdListeners.add(listener);
  return () => tempIdListeners.delete(listener);
}

/** Errore nostro, non recuperabile (es. il server ha risposto senza l'ID
 * atteso): l'operazione va scartata, ritentarla non servirebbe. */
class PermanentError extends Error {}

type ErrorKind = "network" | "server" | "drop";

/**
 * Distingue cosa fare dopo un'operazione fallita:
 *  - "network": rete assente o sessione da rinnovare — si riprova al prossimo
 *    trigger, SENZA contare il tentativo (offline può durare ore).
 *  - "server": guasto temporaneo (5xx, troppe richieste, errore sconosciuto) —
 *    si riprova, ma dopo troppi tentativi si scarta per non bloccare la coda.
 *  - "drop": rifiuto vero del server (4xx) o errore nostro — si scarta.
 *
 * NOTA: con la fetch di Expo 57 un'assenza di rete NON è un TypeError ma un
 * Error con un messaggio ("fetch failed: ... Internet connection appears to
 * be offline"). Riconoscerla solo come TypeError faceva scartare ogni
 * operazione fatta offline, che spariva per sempre alla riapertura.
 */
const NETWORK_MESSAGE =
  /network|offline|internet connection|fetch failed|failed to fetch|timed out|timeout|connection (was )?(lost|reset|refused)|could not connect|cannot connect|unreachable|ECONN|ENOTFOUND/i;

function classifyError(err: unknown): ErrorKind {
  if (err instanceof PermanentError) return "drop";
  if (err instanceof HttpError) {
    if (err.status === 401) return "network";
    if (err.status >= 500 || err.status === 408 || err.status === 429) return "server";
    return "drop";
  }
  if (err instanceof TypeError) return "network";
  if (err instanceof SyntaxError) return "drop";
  const message = err instanceof Error ? err.message : String(err);
  if (NETWORK_MESSAGE.test(message)) return "network";
  return "server";
}
