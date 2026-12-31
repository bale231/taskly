/**
 * L'import in attesa di conferma. Sta nello storage locale perché deve
 * sopravvivere al login (link aperto da sloggati) e alla chiusura dell'app.
 */
import { mergeItems, parseImportUrl, type ImportItem, type ImportRequest } from "./importPlan";
import { kv } from "./kv";

const KEY = "import:pending";
/** Oltre questo tempo un link mai confermato non viene più riproposto. */
const TTL_MS = 60 * 60 * 1000;

export interface PendingImport extends ImportRequest {
  stamp: number;
}

type Listener = () => void;
const listeners = new Set<Listener>();

export function onPendingImport(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPendingImport(): PendingImport | null {
  const pending = kv.getJSON<PendingImport>(KEY);
  if (!pending) return null;
  if (Date.now() - pending.stamp > TTL_MS) {
    kv.remove(KEY);
    return null;
  }
  return pending;
}

/** Scarta l'import mostrato, ma non uno arrivato nel frattempo. */
export function clearPendingImport(stamp: number): void {
  if (kv.getJSON<PendingImport>(KEY)?.stamp === stamp) kv.remove(KEY);
}

/**
 * Toglie un articolo già salvato o saltato: se ci si interrompe a metà si
 * riparte dai restanti. Un link più nuovo con un'altra quantità resta.
 */
export function resolvePendingItem(item: ImportItem): void {
  const pending = kv.getJSON<PendingImport>(KEY);
  if (!pending) return;
  const handled = JSON.stringify(item);
  const items = pending.items.filter((i) => JSON.stringify(i) !== handled);
  if (items.length) kv.setJSON(KEY, { ...pending, items });
  else kv.remove(KEY);
}

/**
 * Registra un link di import. Più tocchi nella webapp prima di confermare si
 * sommano nella stessa anteprima.
 */
export function receiveImportUrl(url: string | null): void {
  const request = url ? parseImportUrl(url) : null;
  if (!request) return;
  const items = mergeItems(getPendingImport()?.items ?? [], request.items);
  kv.setJSON(KEY, { items, source: request.source, stamp: Date.now() } satisfies PendingImport);
  listeners.forEach((l) => l());
}
