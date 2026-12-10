/**
 * Memoria breve degli "importante" appena decisi dall'utente.
 *
 * Il server (o una risposta già in volo quando si è premuto) può per qualche
 * secondo restituire ancora il valore vecchio: senza questo, il bordo
 * spariva e ricompariva appena si rientrava nella schermata. Finché
 * l'override è fresco, vince su ciò che arriva dalla rete.
 */
const TTL_MS = 30_000;
const TOGGLE_WINDOW_MS = 1200;

type Entry = { value: boolean; until: number };
const todos = new Map<number, Entry>();
const lists = new Map<number, Entry>();
let lastToggleAt = 0;

export function noteTodoImportant(id: number, value: boolean): void {
  todos.set(id, { value, until: Date.now() + TTL_MS });
  lastToggleAt = Date.now();
}

export function noteListImportant(id: number, value: boolean): void {
  lists.set(id, { value, until: Date.now() + TTL_MS });
  lastToggleAt = Date.now();
}

/** true se l'utente ha appena premuto "importante" (cambio voluto, non un dato in ritardo). */
export function justToggledImportant(): boolean {
  return Date.now() - lastToggleAt < TOGGLE_WINDOW_MS;
}

function apply<T extends { id: number; is_important?: boolean }>(items: T[], map: Map<number, Entry>): T[] {
  if (map.size === 0) return items;
  const now = Date.now();
  let changed = false;
  const out = items.map((it) => {
    const e = map.get(it.id);
    if (!e) return it;
    if (e.until < now) {
      map.delete(it.id);
      return it;
    }
    if (!!it.is_important === e.value) return it;
    changed = true;
    return { ...it, is_important: e.value };
  });
  return changed ? out : items;
}

export const applyTodoImportant = <T extends { id: number; is_important?: boolean }>(items: T[]) =>
  apply(items, todos);
export const applyListImportant = <T extends { id: number; is_important?: boolean }>(items: T[]) =>
  apply(items, lists);
