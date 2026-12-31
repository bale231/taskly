// Port di src/api/aiChat.ts della webapp: stesso endpoint, stesso contratto.
import { API_URL } from "./config";
import { fetchWithAuth } from "./todos";

/** Azione proposta dall'assistente: la esegue l'app con le sue API. */
export interface AIAction {
  id: string;
  tool:
    | "create_list"
    | "update_list"
    | "create_category"
    | "rename_category"
    | "delete_category"
    | "update_todo"
    | "add_todos"
    | "set_todos_completed"
    | "set_important"
    | "rename_list"
    | "move_todos"
    | "delete_todos"
    | "delete_list"
    | "archive_list";
  args: Record<string, any>;
  /** Nomi e stati letti dal server: servono al riepilogo e all'«Annulla». */
  meta: Record<string, any>;
}

export interface AIChatContext {
  list_id?: number;
}

export interface AIChatResponse {
  reply: string;
  actions?: AIAction[];
  error?: string;
  /** Assente se l'utente non è autenticato: il server risponde comunque,
   * ma senza legare la chat a un account non la salva. */
  conversation_id?: number;
}

export interface ConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ConversationSummary {
  id: number;
  title: string;
  updated_at: string;
}

export interface ConversationDetail {
  id: number;
  title: string;
  messages: ConversationMessage[];
}

export async function sendAIChatMessage(
  message: string,
  conversationHistory: ConversationMessage[],
  conversationId?: number | null,
  context?: AIChatContext,
  /** Per il tasto stop: annullando, la risposta non arriva all'app. */
  signal?: AbortSignal
): Promise<AIChatResponse> {
  const res = await fetchWithAuth(`${API_URL}/ai-chat/`, {
    method: "POST",
    signal,
    body: JSON.stringify({
      message,
      // Stesso limite della webapp: solo gli ultimi 10 scambi, per non far
      // crescere indefinitamente il body/costo della richiesta al provider AI.
      conversation_history: conversationHistory.slice(-10),
      // Se presente, il server continua quella conversazione invece di
      // aprirne una nuova ad ogni messaggio.
      conversation_id: conversationId ?? undefined,
      // Dove si trova l'utente: «questa lista» si riferisce a lei.
      context,
    }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  return res.json();
}

export async function fetchConversations(): Promise<ConversationSummary[]> {
  const res = await fetchWithAuth(`${API_URL}/ai-chat/conversations/`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchConversation(id: number): Promise<ConversationDetail> {
  const res = await fetchWithAuth(`${API_URL}/ai-chat/conversations/${id}/`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function deleteConversation(id: number): Promise<void> {
  const res = await fetchWithAuth(`${API_URL}/ai-chat/conversations/${id}/`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}


/** Sessione vocale Gemini Live: token temporaneo + istruzioni e strumenti. */
export interface LiveSessionInfo {
  token: string;
  models: string[];
  system_instruction: string;
  tools: unknown[];
}

export async function fetchLiveSession(context?: AIChatContext): Promise<LiveSessionInfo> {
  const res = await fetchWithAuth(`${API_URL}/ai-live/session/`, {
    method: "POST",
    body: JSON.stringify({ context }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail || body?.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export interface LiveToolResult {
  result: Record<string, unknown>;
  action: AIAction | null;
  created: string[];
  created_cats: string[];
  n: number;
}

/** Esegue/convalida sul server uno strumento chiesto dal modello vocale. */
export async function runLiveTool(
  name: string,
  args: Record<string, unknown>,
  state: { created: string[]; created_cats: string[]; n: number }
): Promise<LiveToolResult> {
  const res = await fetchWithAuth(`${API_URL}/ai-live/tool/`, {
    method: "POST",
    body: JSON.stringify({ name, args, ...state }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
