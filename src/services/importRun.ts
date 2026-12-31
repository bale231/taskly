/** La parte di rete dell'import: le liste fra cui scegliere e il salvataggio di un articolo. */
import { getCurrentUserJWT } from "../api/auth";
import {
  createList,
  createTodo,
  fetchAllListsForce,
  fetchListDetailsForce,
  toggleTodo,
  updateTodo,
} from "../api/todos";
import {
  buildPlan,
  destinations,
  type Destination,
  type ExistingTodo,
  type ImportItem,
  type PlanRow,
} from "./importPlan";
import { kv } from "./kv";
import { updateListTodosCacheTodos } from "./storage";
import { emitUi } from "./uiBus";

const NEW_LIST_NAME = "Spesa";

async function lastListKey(): Promise<string> {
  const user = await getCurrentUserJWT();
  return `import:list:${user?.username ?? user?.email ?? "unknown"}`;
}

/** Le liste proposte e l'ultima usata per un import. */
export async function loadDestinations(): Promise<{ lists: Destination[]; lastId: number | null }> {
  const all = (await fetchAllListsForce()) as Destination[];
  const lastId = Number(kv.getString(await lastListKey())) || null;
  return { lists: destinations(all), lastId };
}

export async function rememberList(listId: number): Promise<void> {
  kv.setString(await lastListKey(), String(listId));
}

/** Creata solo dopo la conferma: un link da solo non scrive mai nulla. */
export async function createGroceryList(): Promise<Destination> {
  const res = await createList(NEW_LIST_NAME, "green");
  return { id: res.id, name: NEW_LIST_NAME, color: "green", can_edit: true, todos: [] };
}

/** I todo completi di quantità e unità (l'elenco delle liste ha solo i nomi). */
export async function loadTodos(listId: number): Promise<ExistingTodo[]> {
  return (await fetchListDetailsForce(listId)).todos;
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

/**
 * Rilegge la lista subito prima di scrivere: l'altra persona può averla
 * cambiata mentre la domanda era aperta, e un «Riprova» non crea doppioni.
 */
export async function saveItem(listId: number, item: ImportItem): Promise<void> {
  const [row] = buildPlan(await loadTodos(listId), [item]);
  await applyRow(listId, row);
}

/** Allinea cache e schermate dopo un salvataggio. */
export async function refreshList(listId: number): Promise<void> {
  try {
    updateListTodosCacheTodos(listId, await loadTodos(listId));
  } catch {
    // la lista si aggiornerà alla prossima apertura
  }
  emitUi("dataChanged");
}
