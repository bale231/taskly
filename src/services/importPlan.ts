/**
 * Import della lista della spesa da un link esterno (webapp della dieta):
 *   taskly://add?title=Patate&quantity=14&unit=&source=dieta-settimanale
 *   taskly://add?source=dieta-settimanale&items=<JSON url-encoded>
 *
 * Solo funzioni pure (niente rete né React): parsing del link, scelta delle
 * liste candidate e piano di upsert. Il link arriva da fuori, quindi ogni
 * campo è validato e nulla viene scritto senza conferma dell'utente.
 */

export interface ImportItem {
  title: string;
  quantity: number | null;
  unit: string | null;
  description: string | null;
}

export interface ImportRequest {
  items: ImportItem[];
  source: string | null;
}

export const MAX_ITEMS = 100;

const IMPORT_URL = /^taskly:\/{2,3}add\/?(\?|$)/i;

export function isImportUrl(url: string): boolean {
  return IMPORT_URL.test(url);
}

function decode(part: string): string {
  // `+` = spazio (URLSearchParams); un più "vero" arriva come %2B.
  const spaced = part.replace(/\+/g, " ");
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

function parseQuery(url: string): Record<string, string> {
  const start = url.indexOf("?");
  const out: Record<string, string> = {};
  if (start < 0) return out;
  for (const pair of url.slice(start + 1).split("#")[0].split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    out[decode(eq < 0 ? pair : pair.slice(0, eq))] = eq < 0 ? "" : decode(pair.slice(eq + 1));
  }
  return out;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const clean = String(value).replace(/\s+/g, " ").trim().slice(0, max);
  return clean || null;
}

function toItem(raw: unknown): ImportItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = text(r.title, 255);
  if (!title) return null;
  let unit = text(r.unit, 50);
  let description = text(r.description, 1000);
  let quantity: number | null = null;
  const q = text(r.quantity, 20);
  if (q) {
    const n = Number(q.replace(",", "."));
    if (Number.isInteger(n) && n > 0 && n <= 1_000_000) {
      quantity = n;
    } else {
      // Il server accetta solo quantità intere: il resto va nella descrizione.
      const note = unit ? `${q} ${unit}` : q;
      description = description ? `${note} · ${description}` : note;
      unit = null;
    }
  }
  return { title, quantity, unit, description };
}

/** Confronto fra nomi: senza maiuscole, accenti, emoji e punteggiatura. */
export function normalizeTitle(title: string): string {
  const base = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const words = base.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return words || base.trim();
}

/** Unisce due elenchi: a parità di nome vince l'ultimo arrivato. */
export function mergeItems(previous: ImportItem[], next: ImportItem[]): ImportItem[] {
  const byName = new Map<string, ImportItem>();
  for (const item of [...previous, ...next]) byName.set(normalizeTitle(item.title), item);
  return [...byName.values()].slice(0, MAX_ITEMS);
}

export function parseImportUrl(url: string): ImportRequest | null {
  if (!isImportUrl(url)) return null;
  const query = parseQuery(url);
  let raw: unknown[] = [query];
  if (query.items !== undefined) {
    try {
      const parsed = JSON.parse(query.items);
      raw = Array.isArray(parsed) ? parsed : [];
    } catch {
      raw = [];
    }
  }
  const items = mergeItems([], raw.slice(0, MAX_ITEMS).map(toItem).filter((i): i is ImportItem => !!i));
  return { items, source: text(query.source, 60) };
}

// --- Liste ---

export interface ImportList {
  id: number;
  name: string;
  color: string;
  can_edit?: boolean;
  is_owner?: boolean;
  is_archived?: boolean;
  shared_by?: { username: string; full_name?: string } | null;
}

export const editableLists = (lists: ImportList[]): ImportList[] =>
  lists.filter((l) => !l.is_archived && l.can_edit !== false);

export const groceryLists = (lists: ImportList[]): ImportList[] =>
  editableLists(lists).filter((l) => /spesa/i.test(l.name));

// --- Piano di upsert ---

export interface ExistingTodo {
  id: number;
  title: string;
  completed: boolean;
  quantity?: number | null;
  unit?: string | null;
  description?: string | null;
}

export type PlanAction = "create" | "update" | "reopen" | "same";

export interface PlanRow {
  item: ImportItem;
  action: PlanAction;
  existing?: ExistingTodo;
}

function differs(item: ImportItem, todo: ExistingTodo): boolean {
  if (item.quantity !== null) {
    if ((todo.quantity ?? null) !== item.quantity) return true;
    if ((todo.unit || null) !== item.unit) return true;
  } else if (item.unit !== null && (todo.unit || null) !== item.unit) {
    return true;
  }
  return item.description !== null && (todo.description || null) !== item.description;
}

/** L'articolo dentro una lista: con più omonimi quello ancora aperto, poi il più recente. */
export function findTodo(todos: ExistingTodo[], title: string): ExistingTodo | undefined {
  const name = normalizeTitle(title);
  return todos
    .filter((t) => normalizeTitle(t.title) === name)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || b.id - a.id)[0];
}

/**
 * Per ogni articolo: crearlo, aggiornarne la quantità (mai sommare né
 * duplicare), riaprirlo se era spuntato, oppure lasciarlo com'è.
 */
export function buildPlan(todos: ExistingTodo[], items: ImportItem[]): PlanRow[] {
  return items.map((item) => {
    const existing = findTodo(todos, item.title);
    if (!existing) return { item, action: "create" };
    if (existing.completed) return { item, existing, action: "reopen" };
    return { item, existing, action: differs(item, existing) ? "update" : "same" };
  });
}

// --- Scelta della lista, articolo per articolo ---

/** Id fittizio della lista «Spesa» ancora da creare. */
export const NEW_LIST_ID = 0;

export interface Destination extends ImportList {
  todos?: ExistingTodo[];
}

/** Liste scrivibili, quelle «spesa» in testa; senza nessuna «spesa» si offre di crearla. */
export function destinations(all: Destination[]): Destination[] {
  const editable = editableLists(all) as Destination[];
  const grocery = groceryLists(all) as Destination[];
  const others = editable.filter((l) => !grocery.includes(l));
  if (grocery.length) return [...grocery, ...others];
  return [{ id: NEW_LIST_ID, name: "Spesa", color: "green", todos: [] }, ...others];
}

/**
 * La lista già selezionata quando si chiede dove mettere un articolo: quella
 * che lo contiene (aperto prima che spuntato, l'ultima usata a parità),
 * altrimenti l'ultima usata, altrimenti la prima.
 */
export function suggestList(lists: Destination[], title: string, lastId: number | null): number | null {
  const matches = lists
    .map((list) => ({ list, todo: findTodo(list.todos ?? [], title) }))
    .filter((m) => m.todo);
  const open = matches.filter((m) => !m.todo?.completed);
  const pool = open.length ? open : matches;
  const match = pool.find((m) => m.list.id === lastId) ?? pool[0];
  if (match) return match.list.id;
  return (lists.find((l) => l.id === lastId) ?? lists[0])?.id ?? null;
}
