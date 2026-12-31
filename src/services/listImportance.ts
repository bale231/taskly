/**
 * «Importante» di una lista che si spegne da solo quando non resta più nulla
 * da fare (la card segna 0). Scatta solo nel passaggio da «qualcosa da fare»
 * a «niente»: una lista vuota o già finita segnata a mano resta importante.
 */
import { setListImportant } from "../api/todos";
import { noteListImportant } from "./importantOverrides";
import { getCachedUsername, getHomeCache, setHomeCache } from "./storage";

type Todo = { completed: boolean };
type Listener = (listId: number, value: boolean) => void;

/** Entro questo tempo un «Annulla» rimette l'importante. */
const UNDO_WINDOW_MS = 10_000;
const released = new Map<number, number>();
const listeners = new Set<Listener>();

export function onListImportanceChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function cachedLists() {
  const user = getCachedUsername();
  const lists = user ? getHomeCache<{ id: number; is_important?: boolean }[]>("lists", user) : null;
  return { user, lists };
}

function apply(listId: number, value: boolean): void {
  noteListImportant(listId, value);
  const { user, lists } = cachedLists();
  if (user && lists) {
    setHomeCache("lists", lists.map((l) => (l.id === listId ? { ...l, is_important: value } : l)), user);
  }
  listeners.forEach((l) => l(listId, value));
  // Senza rete resta la scelta locale; il prossimo caricamento fa fede.
  setListImportant(listId, value).catch(() => {});
}

/** Da chiamare quando si completano, eliminano o spostano ToDo di una lista. */
export function releaseImportantIfDone(listId: number, before: Todo[], after: Todo[]): void {
  if (!before.some((t) => !t.completed) || after.some((t) => !t.completed)) return;
  if (!cachedLists().lists?.find((l) => l.id === listId)?.is_important) return;
  released.set(listId, Date.now());
  apply(listId, false);
}

/** Da chiamare sull'«Annulla» di un completamento o di un'eliminazione. */
export function restoreImportantIfReleased(listId: number): void {
  const at = released.get(listId);
  released.delete(listId);
  if (at && Date.now() - at < UNDO_WINDOW_MS) apply(listId, true);
}
