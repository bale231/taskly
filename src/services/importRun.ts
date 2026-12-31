/** La parte di rete dell'import: trova la lista della spesa e applica il piano. */
import { getCurrentUserJWT } from "../api/auth";
import {
  createList,
  createTodo,
  fetchAllListsForce,
  fetchListDetailsForce,
  toggleTodo,
  updateTodo,
} from "../api/todos";
import { buildPlan, editableLists, groceryLists, type ImportItem, type ImportList, type PlanRow } from "./importPlan";
import { kv } from "./kv";
import { updateListTodosCacheTodos } from "./storage";
import { emitUi } from "./uiBus";

const NEW_LIST_NAME = "Spesa";

async function choiceKey(): Promise<string> {
  const user = await getCurrentUserJWT();
  return `import:list:${user?.username ?? user?.email ?? "unknown"}`;
}

export interface ListChoice {
  /** null = va scelta dall'utente oppure va creata (candidates vuoto). */
  list: ImportList | null;
  /** Liste fra cui si può scegliere. */
  candidates: ImportList[];
}

export async function findGroceryList(): Promise<ListChoice> {
  const all = (await fetchAllListsForce()) as ImportList[];
  const candidates = groceryLists(all);
  const key = await choiceKey();
  const savedId = Number(kv.getString(key));
  const saved = editableLists(all).find((l) => l.id === savedId);
  if (saved) {
    return { list: saved, candidates: candidates.some((l) => l.id === saved.id) ? candidates : [saved, ...candidates] };
  }
  if (savedId) kv.remove(key);
  return { list: candidates.length === 1 ? candidates[0] : null, candidates };
}

export async function rememberGroceryList(listId: number): Promise<void> {
  kv.setString(await choiceKey(), String(listId));
}

/** Creata solo dopo la conferma: un link da solo non scrive mai nulla. */
export async function createGroceryList(): Promise<ImportList> {
  const res = await createList(NEW_LIST_NAME, "green");
  return { id: res.id, name: NEW_LIST_NAME, color: "green", can_edit: true };
}

export async function planFor(listId: number, items: ImportItem[]): Promise<PlanRow[]> {
  const details = await fetchListDetailsForce(listId);
  return buildPlan(details.todos, items);
}

async function applyRow(listId: number, { item, action, existing }: PlanRow): Promise<void> {
  if (action === "create" || !existing) {
    await createTodo(listId, item.title, item.quantity, item.unit, item.description);
    return;
  }
  if (action === "same") return;
  const setQuantity = item.quantity !== null;
  await updateTodo(
    existing.id,
    existing.title,
    setQuantity ? item.quantity : undefined,
    setQuantity ? item.unit : item.unit ?? undefined,
    item.description ?? undefined
  );
  if (existing.completed) await toggleTodo(existing.id);
}

export interface ImportResult {
  done: PlanRow[];
  failed: PlanRow[];
}

/**
 * Rilegge la lista subito prima di scrivere (l'altra persona può averla
 * cambiata mentre l'anteprima era aperta) e va avanti anche se un articolo
 * fallisce, riportando quali sono riusciti e quali no.
 */
export async function runImport(
  listId: number,
  items: ImportItem[],
  onProgress: (count: number) => void
): Promise<ImportResult> {
  const rows = await planFor(listId, items);
  const result: ImportResult = { done: [], failed: [] };
  // Al contrario: le nuove finiscono in cima, così l'ordine resta quello del link.
  for (const row of [...rows].reverse()) {
    try {
      await applyRow(listId, row);
      result.done.unshift(row);
    } catch {
      result.failed.unshift(row);
    }
    onProgress(result.done.length + result.failed.length);
  }
  try {
    const details = await fetchListDetailsForce(listId);
    updateListTodosCacheTodos(listId, details.todos);
  } catch {
    // la lista si aggiornerà alla prossima apertura
  }
  emitUi("dataChanged");
  return result;
}
