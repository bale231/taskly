/**
 * Esecuzione delle azioni proposte dall'assistente.
 *
 * Il server (Gemini) decide COSA fare e lo manda come elenco di azioni; qui
 * l'app le esegue con le stesse API di sempre (stessi permessi, stesse
 * notifiche ai condivisi). Ogni esecuzione restituisce le righe del
 * riepilogo e, quando si può, una funzione per annullare.
 */
import type { AIAction } from "../api/aiChat";
import {
  archiveList,
  createCategory,
  createList,
  createTodo,
  deleteCategory,
  deleteList,
  deleteTodo,
  editCategory,
  editList,
  moveTodo,
  renameList,
  setListImportant,
  setTodoImportant,
  toggleTodo,
  unarchiveList,
  updateTodo,
} from "../api/todos";
import { noteListImportant, noteTodoImportant } from "./importantOverrides";
import { emitUi } from "./uiBus";

export type ActionIcon =
  | "plus"
  | "folder.badge.plus"
  | "checkmark"
  | "arrow.uturn.backward"
  | "flag.fill"
  | "flag.slash"
  | "pencil"
  | "arrow.left.arrow.right"
  | "trash"
  | "archivebox"
  | "tray.and.arrow.up";

export interface ActionRow {
  icon: ActionIcon;
  text: string;
}

export interface ActionRun {
  rows: ActionRow[];
  undo?: () => Promise<void>;
}

/** Oltre questa soglia anche le modifiche "innocue" chiedono conferma. */
const BULK_LIMIT = 8;

export function actionCount(a: AIAction): number {
  if (a.tool === "add_todos") return (a.args.items ?? []).length;
  if (a.args.todo_ids) return (a.args.todo_ids as number[]).length;
  return 1;
}

export const isDestructive = (a: AIAction): boolean =>
  a.tool === "delete_todos" || a.tool === "delete_list" || a.tool === "delete_category";

/** Eliminazioni e modifiche di massa passano dalla conferma dell'utente. */
export function needsConfirm(actions: AIAction[]): boolean {
  return actions.some((a) => isDestructive(a) || actionCount(a) > BULK_LIMIT);
}

const titlesOf = (a: AIAction): string[] => Object.values((a.meta.todos ?? {}) as Record<string, string>);

function joinTitles(titles: string[], max = 3): string {
  if (titles.length <= max) return titles.join(", ");
  return `${titles.slice(0, max).join(", ")} e altre ${titles.length - max}`;
}

/** Anteprima (prima di eseguire) o riepilogo (dopo): stesse righe. */
export function describeAction(a: AIAction): ActionRow[] {
  const list = (a.meta.list_name as string | undefined) ?? "";
  switch (a.tool) {
    case "create_list":
      return [
        {
          icon: "folder.badge.plus",
          text: `Nuova lista «${a.args.name}»${a.meta.category_name ? `  ·  ${a.meta.category_name}` : ""}`,
        },
      ];
    case "update_list": {
      const parts: string[] = [];
      if (a.args.name) parts.push(`nome «${a.args.name}»`);
      if (a.args.color) parts.push(`colore ${a.args.color}`);
      if ("category" in a.args) parts.push(a.args.category ? `categoria «${a.meta.category_name ?? ""}»` : "senza categoria");
      return [{ icon: "pencil", text: `«${list}»: ${parts.join(", ")}` }];
    }
    case "create_category":
      return [{ icon: "folder.badge.plus", text: `Nuova categoria «${a.args.name}»` }];
    case "rename_category":
      return [{ icon: "pencil", text: `Categoria «${a.meta.category_name ?? ""}»  →  «${a.args.name}»` }];
    case "delete_category":
      return [{ icon: "trash", text: `Elimina la categoria «${a.meta.category_name ?? ""}» (le liste restano)` }];
    case "update_todo": {
      const old = (a.meta.old ?? {}) as { title?: string };
      const parts: string[] = [];
      if (a.args.title) parts.push(`«${a.args.title}»`);
      if ("quantity" in a.args) parts.push(a.args.quantity ? `quantità ${a.args.quantity}${a.args.unit ? ` ${a.args.unit}` : ""}` : "senza quantità");
      else if ("unit" in a.args) parts.push(a.args.unit ? `unità ${a.args.unit}` : "senza unità");
      if ("description" in a.args) parts.push("descrizione");
      return [{ icon: "pencil", text: `${old.title ?? "To-do"}  →  ${parts.join(", ")}` }];
    }
    case "add_todos":
      return (a.args.items as { title: string; quantity?: number | null; unit?: string | null }[]).map((it) => ({
        icon: "plus" as const,
        text: `${it.title}${it.quantity ? ` · ${it.quantity}${it.unit ? ` ${it.unit}` : ""}` : ""}${list ? `  →  ${list}` : ""}`,
      }));
    case "set_todos_completed":
      return [
        {
          icon: a.args.completed ? "checkmark" : "arrow.uturn.backward",
          text: `${a.args.completed ? "Completate" : "Riaperte"}: ${joinTitles(titlesOf(a))}`,
        },
      ];
    case "set_important": {
      const name = a.args.kind === "list" ? list : joinTitles(titlesOf(a));
      return [
        { icon: a.args.important ? "flag.fill" : "flag.slash", text: `${a.args.important ? "Importante" : "Non più importante"}: ${name}` },
      ];
    }
    case "rename_list":
      return [{ icon: "pencil", text: `«${list}»  →  «${a.args.name}»` }];
    case "move_todos":
      return [{ icon: "arrow.left.arrow.right", text: `${joinTitles(titlesOf(a))}  →  ${list}` }];
    case "delete_todos":
      return [{ icon: "trash", text: `Elimina: ${joinTitles(titlesOf(a))}` }];
    case "delete_list":
      return [{ icon: "trash", text: `Elimina la lista «${list}» e tutto il suo contenuto` }];
    case "archive_list":
      return [{ icon: a.args.archived ? "archivebox" : "tray.and.arrow.up", text: `${a.args.archived ? "Archivia" : "Ripristina"}: ${list}` }];
  }
}

/** Righe di anteprima di un gruppo di azioni. */
export const describeActions = (actions: AIAction[]): ActionRow[] => actions.flatMap(describeAction);

type Undo = () => Promise<void>;

/** id numerico di una categoria: già un id, oppure il nome di una creata poco fa. */
function resolveCat(raw: unknown, createdCats: Map<string, number>): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const txt = String(raw);
  return /^\d+$/.test(txt) ? Number(txt) : createdCats.get(txt.toLowerCase());
}

/** Esegue UNA azione. `created` ricorda le liste create in questa stessa
 * risposta, così «aggiungi a <lista appena creata>» trova l'id vero. */
async function runOne(a: AIAction, created: Map<string, number>, createdCats: Map<string, number>): Promise<{ undo?: Undo }> {
  const m = a.meta as Record<string, any>;
  switch (a.tool) {
    case "create_list": {
      const res = await createList(a.args.name, a.args.color ?? "blue", resolveCat(a.args.category, createdCats));
      created.set(String(a.args.name).toLowerCase(), res.id);
      return { undo: async () => void (await deleteList(res.id)) };
    }
    case "update_list": {
      const old = (m.old ?? {}) as { name: string; color: string; category: number | null };
      const cat = "category" in a.args ? (a.args.category ? resolveCat(a.args.category, createdCats) ?? null : null) : undefined;
      await editList(a.args.list_id, a.args.name ?? old.name, a.args.color ?? old.color, cat);
      return { undo: async () => void (await editList(a.args.list_id, old.name, old.color, old.category ?? null)) };
    }
    case "create_category": {
      const res = await createCategory(a.args.name);
      createdCats.set(String(a.args.name).toLowerCase(), res.id);
      return { undo: async () => void (await deleteCategory(res.id)) };
    }
    case "rename_category": {
      const old = String(m.category_name ?? "");
      await editCategory(a.args.category_id, a.args.name);
      return { undo: old ? async () => void (await editCategory(a.args.category_id, old)) : undefined };
    }
    case "delete_category":
      await deleteCategory(a.args.category_id);
      return {}; // irreversibile: per questo chiede conferma
    case "update_todo": {
      const old = (m.old ?? {}) as { title: string; quantity: number | null; unit: string | null; description: string | null };
      await updateTodo(
        a.args.todo_id,
        a.args.title ?? old.title,
        "quantity" in a.args ? a.args.quantity : undefined,
        "unit" in a.args ? a.args.unit : undefined,
        "description" in a.args ? a.args.description : undefined
      );
      return {
        undo: async () => void (await updateTodo(a.args.todo_id, old.title, old.quantity, old.unit, old.description)),
      };
    }
    case "add_todos": {
      const raw = String(a.args.list);
      const listId = /^\d+$/.test(raw) ? Number(raw) : created.get(raw.toLowerCase());
      if (!listId) throw new Error("Lista non trovata");
      const ids: number[] = [];
      for (const it of a.args.items as { title: string; quantity?: number | null; unit?: string | null }[]) {
        const todo = await createTodo(listId, it.title, it.quantity ?? null, it.unit ?? null);
        ids.push(todo.id);
      }
      return {
        undo: async () => {
          for (const id of ids) await deleteTodo(id);
        },
      };
    }
    case "set_todos_completed": {
      const states = (m.completed ?? {}) as Record<string, boolean>;
      const toggled: number[] = [];
      for (const id of a.args.todo_ids as number[]) {
        if (!!states[String(id)] === !!a.args.completed) continue; // già così
        await toggleTodo(id);
        toggled.push(id);
      }
      return {
        undo: async () => {
          for (const id of toggled) await toggleTodo(id);
        },
      };
    }
    case "set_important": {
      const on = !!a.args.important;
      const was = !!m.was;
      const id = a.args.id as number;
      if (a.args.kind === "list") {
        noteListImportant(id, on);
        await setListImportant(id, on);
        return {
          undo: async () => {
            noteListImportant(id, was);
            await setListImportant(id, was);
          },
        };
      }
      noteTodoImportant(id, on);
      await setTodoImportant(id, on);
      return {
        undo: async () => {
          noteTodoImportant(id, was);
          await setTodoImportant(id, was);
        },
      };
    }
    case "rename_list": {
      const old = String(m.list_name ?? "");
      await renameList(a.args.list_id, a.args.name);
      return { undo: old ? async () => void (await renameList(a.args.list_id, old)) : undefined };
    }
    case "move_todos": {
      const origin = (m.lists ?? {}) as Record<string, number>;
      for (const id of a.args.todo_ids as number[]) await moveTodo(id, a.args.to_list_id);
      return {
        undo: async () => {
          for (const id of a.args.todo_ids as number[]) {
            if (origin[String(id)]) await moveTodo(id, origin[String(id)]);
          }
        },
      };
    }
    case "delete_todos": {
      const snap = (m.snap ?? {}) as Record<string, { title: string; quantity: number | null; unit: string | null; completed: boolean; important: boolean; list: number }>;
      for (const id of a.args.todo_ids as number[]) await deleteTodo(id);
      return {
        // Le to-do eliminate si ricreano (nuovo id, stesso contenuto).
        undo: async () => {
          for (const s of Object.values(snap)) {
            const t = await createTodo(s.list, s.title, s.quantity, s.unit);
            if (s.completed) await toggleTodo(t.id);
            if (s.important) await setTodoImportant(t.id, true);
          }
        },
      };
    }
    case "delete_list":
      await deleteList(a.args.list_id);
      return {}; // irreversibile: per questo chiede conferma
    case "archive_list": {
      const to = !!a.args.archived;
      if (to) await archiveList(a.args.list_id);
      else await unarchiveList(a.args.list_id);
      return {
        undo: async () => {
          if (to) await unarchiveList(a.args.list_id);
          else await archiveList(a.args.list_id);
        },
      };
    }
  }
}

/** Esegue tutte le azioni in ordine. Se una fallisce si ferma e annulla
 * quelle già fatte, così non resta mai una modifica a metà. */
export async function runActions(actions: AIAction[]): Promise<ActionRun> {
  const created = new Map<string, number>();
  const createdCats = new Map<string, number>();
  const undos: Undo[] = [];
  try {
    for (const a of actions) {
      const r = await runOne(a, created, createdCats);
      if (r.undo) undos.push(r.undo);
      else if (a.tool === "delete_list" || a.tool === "delete_category") undos.length = 0; // dopo un'eliminazione definitiva niente "Annulla" parziale
    }
  } catch (e) {
    for (const u of undos.reverse()) await u().catch(() => {});
    emitUi("dataChanged");
    throw e;
  }
  emitUi("dataChanged");
  const hasDeleteList = actions.some((a) => a.tool === "delete_list" || a.tool === "delete_category");
  return {
    rows: describeActions(actions),
    undo:
      undos.length > 0 && !hasDeleteList
        ? async () => {
            for (const u of [...undos].reverse()) await u();
            emitUi("dataChanged");
          }
        : undefined,
  };
}
