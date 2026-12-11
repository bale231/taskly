import { applyListImportant, applyTodoImportant } from "./importantOverrides";
import { kv } from "./kv";
import { clearSiriTokens, syncSiriTokens } from "./siriSync";

/**
 * Persistenza locale di Taskly su storage SINCRONO (vedi kv.ts).
 *
 * Nella webapp la scelta fra localStorage e sessionStorage implementava
 * "Rimani loggato": sessionStorage moriva alla chiusura del tab. Qui la
 * semantica è replicata così:
 *   - i token stanno sempre nello storage locale
 *   - `persistent` registra se l'utente aveva scelto "Rimani loggato"
 *   - all'avvio, se `persistent` è false, i token vengono scartati
 *     (vedi clearSessionTokensIfNeeded) — l'equivalente del tab chiuso.
 *
 * Tutte le letture sono sincrone: è ciò che permette di decidere la
 * schermata iniziale e mostrare liste/categorie già al primo frame.
 */

const ACCESS_TOKEN = "accessToken";
const REFRESH_TOKEN = "refreshToken";
const PERSISTENT = "authPersistent";
const THEME = "theme";
const LISTS_COUNT = "lastListsCount";

export function getAccessToken(): string | null {
  return kv.getString(ACCESS_TOKEN);
}

export function getRefreshToken(): string | null {
  return kv.getString(REFRESH_TOKEN);
}

export function setTokens(accessToken: string, refreshToken: string, persistent: boolean): void {
  kv.setString(ACCESS_TOKEN, accessToken);
  kv.setString(REFRESH_TOKEN, refreshToken);
  kv.setString(PERSISTENT, persistent ? "1" : "0");
  syncSiriTokens(accessToken, refreshToken);
}

/** Aggiorna il solo access token (dopo un refresh), preservando il resto. */
export function setAccessToken(accessToken: string): void {
  kv.setString(ACCESS_TOKEN, accessToken);
  const refresh = getRefreshToken();
  if (refresh) syncSiriTokens(accessToken, refresh);
}

/** Il backend può ruotare il refresh token: in quel caso va sovrascritto. */
export function setRefreshToken(refreshToken: string): void {
  kv.setString(REFRESH_TOKEN, refreshToken);
  const access = getAccessToken();
  if (access) syncSiriTokens(access, refreshToken);
}

export function clearTokens(): void {
  kv.removeMany([ACCESS_TOKEN, REFRESH_TOKEN, PERSISTENT, THEME]);
  clearHomeCache();
  clearAppCache();
  clearPrefs();
  clearSiriTokens();
}

export function isPersistentSession(): boolean {
  return kv.getString(PERSISTENT) === "1";
}

/**
 * Da chiamare una volta sola all'avvio, prima di leggere i token.
 * Se l'utente non aveva scelto "Rimani loggato", i token dell'avvio
 * precedente vengono buttati — replica la morte di sessionStorage.
 */
export function clearSessionTokensIfNeeded(): void {
  if (!kv.getString(ACCESS_TOKEN)) return;
  if (!isPersistentSession()) clearTokens();
}

export function getStoredTheme(): "light" | "dark" | null {
  const saved = kv.getString(THEME);
  return saved === "dark" ? "dark" : saved === "light" ? "light" : null;
}

export function setStoredTheme(theme: "light" | "dark"): void {
  kv.setString(THEME, theme);
}

/**
 * Numero di liste dell'ultimo caricamento riuscito: usato solo per
 * dimensionare lo skeleton di caricamento della Home quando non c'è ancora
 * nessuna cache (primissimo avvio dopo il login).
 */
export function getLastListsCount(): number | null {
  const saved = kv.getString(LISTS_COUNT);
  const n = saved ? parseInt(saved, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function setLastListsCount(count: number): void {
  kv.setString(LISTS_COUNT, String(count));
}

const HOME_CACHE_LISTS = "cache:home:lists";
const HOME_CACHE_CATEGORIES = "cache:home:categories";
const HOME_CACHE_USERNAME = "cache:home:username";

/**
 * Username a cui appartiene la cache salvata, o null se non c'è. Serve alla
 * Home per mostrare SUBITO la cache al primo render, senza aspettare di
 * sapere (via rete) chi è l'utente: finché c'è un token, la cache salvata è
 * dell'ultimo utente loggato su questo dispositivo.
 */
export function getCachedUsername(): string | null {
  return kv.getString(HOME_CACHE_USERNAME);
}

/**
 * Cache persistente di liste/categorie: mostrata subito all'apertura
 * dell'app invece dello skeleton, mentre una fetch reale in background la
 * aggiorna silenziosamente se qualcosa è cambiato nel frattempo.
 *
 * Scopata per username: se l'utente loggato è diverso da quello a cui
 * appartiene la cache salvata, viene considerata assente invece di rischiare
 * di mostrare per un istante i dati di un altro account.
 */
export function getHomeCache<T>(key: "lists" | "categories", currentUsername: string): T | null {
  if (kv.getString(HOME_CACHE_USERNAME) !== currentUsername) return null;
  const data = kv.getJSON<T>(key === "lists" ? HOME_CACHE_LISTS : HOME_CACHE_CATEGORIES);
  // Le scelte "importante" appena fatte vincono su una cache scritta da una
  // risposta più vecchia (prefetch o fetch partite prima del salvataggio).
  if (key === "lists" && Array.isArray(data)) return applyListImportant(data as never) as T;
  return data;
}

export function setHomeCache(key: "lists" | "categories", data: unknown, username: string): void {
  if (key === "lists" && Array.isArray(data)) data = applyListImportant(data as never);
  kv.setJSON(key === "lists" ? HOME_CACHE_LISTS : HOME_CACHE_CATEGORIES, data);
  kv.setString(HOME_CACHE_USERNAME, username);
}

export function clearHomeCache(): void {
  kv.removeMany([HOME_CACHE_LISTS, HOME_CACHE_CATEGORIES, HOME_CACHE_USERNAME]);
}

/**
 * Preferenze della Home che prima si rileggevano dal backend a ogni avvio
 * (categoria selezionata, ordinamento liste, ordinamento alfabetico delle
 * categorie): salvate qui, la Home parte già con i valori giusti invece di
 * mostrare per un istante quelli di default (es. "Tutte" al posto della
 * categoria scelta) e poi saltare.
 */
const PREFS_KEY = "cache:home:prefs";

export interface HomePrefs {
  selectedCategoryId: number | null;
  listSort: "created" | "alphabetical" | "complete";
  categorySortAlpha: boolean;
}

export function getHomePrefs(): HomePrefs | null {
  return kv.getJSON<HomePrefs>(PREFS_KEY);
}

export function setHomePrefs(patch: Partial<HomePrefs>): void {
  const current = getHomePrefs() ?? {
    selectedCategoryId: null,
    listSort: "created" as const,
    categorySortAlpha: false,
  };
  kv.setJSON(PREFS_KEY, { ...current, ...patch });
}

function clearPrefs(): void {
  kv.remove(PREFS_KEY);
}

/**
 * Stessa idea di getHomeCache/setHomeCache ma per i todo di UNA lista
 * specifica (ListDetailScreen): chiave per listId, non serve lo username
 * dato che l'id della lista è già univoco e non condiviso tra account
 * diversi.
 *
 * Oltre alla copia persistita, resta uno specchio in memoria: evita di
 * rifare il parse del JSON (anche di centinaia di todo) a ogni rientro in
 * una lista già vista in questa sessione.
 */
const listTodosCacheMemory = new Map<string, unknown>();

export function getListTodosCache<T>(listId: number | string): T | null {
  const key = String(listId);
  const inMemory = listTodosCacheMemory.get(key);
  if (inMemory) return inMemory as T;

  const parsed = kv.getJSON<T>(`cache:list:${key}`);
  if (parsed) listTodosCacheMemory.set(key, parsed);
  return parsed;
}

/** Alias storico: la lettura è ormai sempre sincrona. */
export const getListTodosCacheSync = getListTodosCache;

export function setListTodosCache(listId: number | string, data: unknown): void {
  // Una risposta vecchia non deve cancellare un "importante" appena deciso.
  const d = data as { todos?: Array<{ id: number; is_important?: boolean }> } | null;
  if (d && Array.isArray(d.todos)) data = { ...d, todos: applyTodoImportant(d.todos) };
  listTodosCacheMemory.set(String(listId), data);
  kv.setJSON(`cache:list:${listId}`, data);
  const todos = (data as { todos?: unknown[] } | null)?.todos;
  if (Array.isArray(todos)) emitListTodosChanged(listId, todos);
}

/**
 * Notifica chi mostra un riepilogo delle ToDo di una lista (la card nella
 * Home: conteggio da fare/completate) che le ToDo di quella lista sono
 * cambiate in locale. Senza, la card si aggiornava solo quando la Home
 * riscaricava le liste dal server: offline restava ferma sul vecchio numero
 * anche dopo aver aggiunto o spuntato qualcosa.
 */
type ListTodosListener = (listId: number, todos: unknown[]) => void;
const listTodosListeners = new Set<ListTodosListener>();

export function onListTodosChanged(listener: ListTodosListener): () => void {
  listTodosListeners.add(listener);
  return () => {
    listTodosListeners.delete(listener);
  };
}

function emitListTodosChanged(listId: number | string, todos: unknown[]): void {
  const id = Number(listId);
  listTodosListeners.forEach((listener) => listener(id, todos));
}

/** Sposta la cache dei todo di una lista creata in locale (ID temporaneo)
 * sotto l'ID reale assegnato dal server, senza perdere ciò che l'utente ci ha
 * già aggiunto nel frattempo. */
export function renameListTodosCache(tempId: number, realId: number): void {
  const entry = getListTodosCache(tempId);
  if (entry) setListTodosCache(realId, entry);
  listTodosCacheMemory.delete(String(tempId));
  kv.remove(`cache:list:${tempId}`);
}

const LIST_TODOS_CACHE_DEBOUNCE_MS = 400;
const listTodosCacheTimers = new Map<string, ReturnType<typeof setTimeout>>();
const listTodosCachePending = new Map<string, unknown[]>();

/**
 * Aggiorna solo l'array `todos` dentro la cache esistente (nome, colore,
 * ordinamento, ecc. restano quelli già salvati): usata dagli optimistic
 * update (toggle/crea/modifica/elimina un todo), che conoscono solo la lista
 * di todo aggiornata, non l'intero ListDetailsResponse.
 *
 * Con debounce: con liste da 90-100+ todo, riserializzare l'intera
 * struttura ad OGNI tap rallentava la UI. Lo specchio in memoria si
 * aggiorna subito; la scrittura persistita parte una volta sola dopo un
 * breve periodo di inattività.
 */
// Contatori della Home: quando le ToDo di una lista cambiano (spunta, nuova,
// eliminata...) anche il riassunto di quella lista nella cache della Home deve
// cambiare, altrimenti tornando indietro la Home mostra i numeri vecchi e li
// corregge solo quando arriva la fetch (salto visibile).
const homeSummaryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const homeSummaryPending = new Map<string, unknown[]>();

function patchHomeListSummary(listId: string): void {
  const todos = homeSummaryPending.get(listId);
  homeSummaryPending.delete(listId);
  if (!todos) return;
  const lists = kv.getJSON<{ id: number; todos?: unknown[] }[]>(HOME_CACHE_LISTS);
  if (!Array.isArray(lists)) return;
  const idx = lists.findIndex((l) => String(l.id) === listId);
  if (idx === -1) return;
  const summary = (todos as { id: number; title?: string; text?: string; completed?: boolean; is_important?: boolean }[]).map(
    (t) => ({ id: t.id, title: t.title, text: t.text, completed: !!t.completed, is_important: !!t.is_important })
  );
  const next = lists.slice();
  next[idx] = { ...lists[idx], todos: summary };
  kv.setJSON(HOME_CACHE_LISTS, next);
}

export function updateListTodosCacheTodos(listId: number | string, todos: unknown[]): void {
  const key = String(listId);
  homeSummaryPending.set(key, todos);
  const prevSummaryTimer = homeSummaryTimers.get(key);
  if (prevSummaryTimer) clearTimeout(prevSummaryTimer);
  homeSummaryTimers.set(
    key,
    setTimeout(() => {
      homeSummaryTimers.delete(key);
      patchHomeListSummary(key);
    }, 120)
  );
  const existingEntry = listTodosCacheMemory.get(key);
  if (existingEntry && typeof existingEntry === "object") {
    listTodosCacheMemory.set(key, { ...(existingEntry as object), todos });
  }
  listTodosCachePending.set(key, todos);
  emitListTodosChanged(listId, todos);

  const existingTimer = listTodosCacheTimers.get(key);
  if (existingTimer) clearTimeout(existingTimer);

  listTodosCacheTimers.set(
    key,
    setTimeout(() => {
      listTodosCacheTimers.delete(key);
      const latestTodos = listTodosCachePending.get(key);
      listTodosCachePending.delete(key);
      if (latestTodos) flushListTodosCache(key);
    }, LIST_TODOS_CACHE_DEBOUNCE_MS)
  );
}

function flushListTodosCache(listId: string): void {
  const entry = listTodosCacheMemory.get(listId);
  if (entry && typeof entry === "object") kv.setJSON(`cache:list:${listId}`, entry);
}

const APP_CACHE_KEYS = {
  friends: "cache:app:friends",
  friendRequests: "cache:app:friendRequests",
  notifications: "cache:app:notifications",
  profile: "cache:app:profile",
  username: "cache:app:username",
} as const;

type AppCacheKind = keyof Omit<typeof APP_CACHE_KEYS, "username">;

/**
 * Cache persistente generica per i dataset del prefetch globale (amici,
 * richieste di amicizia, notifiche, profilo utente), scopata per username
 * per evitare di mostrare dati dell'account sbagliato dopo un logout/login
 * con un altro utente sullo stesso dispositivo.
 */
export function getAppCache<T>(kind: AppCacheKind, currentUsername: string): T | null {
  if (kv.getString(APP_CACHE_KEYS.username) !== currentUsername) return null;
  return kv.getJSON<T>(APP_CACHE_KEYS[kind]);
}

/**
 * Come getAppCache, ma senza verificare lo username corrente: usata per il
 * profilo utente, l'unico caso in cui lo username non è ancora noto al
 * momento della lettura. Il rischio — mostrare per un istante il profilo
 * cachato di un altro account — si autocorregge appena arriva la risposta
 * fresca.
 */
export function getAnyAppCache<T>(kind: AppCacheKind): T | null {
  return kv.getJSON<T>(APP_CACHE_KEYS[kind]);
}

export function setAppCache(kind: AppCacheKind, data: unknown, username: string): void {
  kv.setJSON(APP_CACHE_KEYS[kind], data);
  kv.setString(APP_CACHE_KEYS.username, username);
}

export function clearAppCache(): void {
  kv.removeMany([
    APP_CACHE_KEYS.friends,
    APP_CACHE_KEYS.friendRequests,
    APP_CACHE_KEYS.notifications,
    APP_CACHE_KEYS.profile,
    APP_CACHE_KEYS.username,
  ]);
}
