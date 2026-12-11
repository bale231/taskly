/**
 * Conversazione vocale in tempo reale con Gemini Live.
 *
 * L'app apre un WebSocket diretto verso Gemini (audio in entrambi i sensi,
 * gestito dal modulo nativo GeminiLive) usando un token temporaneo emesso dal
 * nostro server: la chiave API non lascia mai il server. Gli strumenti che il
 * modello chiede (leggere liste, aggiungere to-do...) passano dal server per
 * la convalida; le modifiche le esegue l'app, come per la chat scritta.
 */
import { Alert, Linking } from "react-native";
import LiveModule from "../../modules/gemini-live/src/GeminiLiveModule";
import { kv } from "./kv";
import { fetchLiveSession, runLiveTool, type AIAction, type AIChatContext, type LiveSessionInfo } from "../api/aiChat";

const WS_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const READY_TIMEOUT_MS = 12000;

export interface LiveCallbacks {
  onReady: () => void;
  onSpeaking: (on: boolean) => void;
  onUserText: (chunk: string) => void;
  onBotText: (chunk: string) => void;
  onTurnComplete: () => void;
  onInterrupted: () => void;
  onMicLevel: (level: number) => void;
  onOutLevel: (level: number) => void;
  /** Il modello sta eseguendo degli strumenti. */
  onBusy: (busy: boolean) => void;
  /** Nuove azioni da mostrare/eseguire; ritorna true se serve la conferma dell'utente. */
  onActions: (actions: AIAction[]) => boolean;
  /** Connessione persa dopo essere partita. */
  onClosed: (info: { code: number; reason: string }) => void;
}

export interface LiveHandle {
  stop: () => void;
  interrupt: () => void;
}

/** Voci proposte (nome tecnico di Gemini + com'è, in parole). */
export const LIVE_VOICES: { name: string; trait: string }[] = [
  { name: "Kore", trait: "Decisa e chiara" },
  { name: "Puck", trait: "Vivace e solare" },
  { name: "Zephyr", trait: "Luminosa" },
  { name: "Charon", trait: "Posata, informativa" },
  { name: "Aoede", trait: "Leggera e rilassata" },
  { name: "Leda", trait: "Giovane" },
  { name: "Fenrir", trait: "Entusiasta" },
  { name: "Achernar", trait: "Morbida" },
  { name: "Sulafat", trait: "Calda" },
];
const VOICE_KEY = "assistant.liveVoice";
const DEFAULT_VOICE = "Kore";

export function getLiveVoice(): string {
  const v = kv.getString(VOICE_KEY);
  return v && LIVE_VOICES.some((x) => x.name === v) ? v : DEFAULT_VOICE;
}

export function setLiveVoice(name: string): void {
  kv.setString(VOICE_KEY, name);
}

type Attempt = { model: string; minimal: boolean };
let lastWorking: Attempt | null = null;

export async function ensureMicPermission(): Promise<boolean> {
  try {
    const ok = await LiveModule.requestMicrophone();
    if (!ok) {
      Alert.alert(
        "Serve il permesso",
        "Per parlare con l'assistente Taskly ha bisogno del microfono. Puoi attivarlo dalle Impostazioni.",
        [
          { text: "Non ora", style: "cancel" },
          { text: "Apri Impostazioni", onPress: () => Linking.openSettings().catch(() => {}) },
        ]
      );
    }
    return ok;
  } catch {
    return false;
  }
}

function buildSetup(info: LiveSessionInfo, att: Attempt): string {
  const generationConfig: Record<string, unknown> = { responseModalities: ["AUDIO"] };
  if (!att.minimal) {
    generationConfig.speechConfig = {
      languageCode: "it-IT",
      voiceConfig: { prebuiltVoiceConfig: { voiceName: getLiveVoice() } },
    };
  }
  const setup: Record<string, unknown> = {
    model: att.model,
    generationConfig,
    systemInstruction: { parts: [{ text: info.system_instruction }] },
    tools: [{ functionDeclarations: info.tools }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
  // Pausa un po' più lunga di quella predefinita: non taglia chi pensa a metà frase.
  if (!att.minimal) setup.realtimeInputConfig = { automaticActivityDetection: { silenceDurationMs: 700 } };
  return JSON.stringify({ setup });
}

/** Prima la configurazione completa col modello migliore, poi più semplice / modello precedente. */
function attemptsFor(models: string[]): Attempt[] {
  if (lastWorking) return [lastWorking];
  const out: Attempt[] = [];
  for (const model of models) {
    out.push({ model, minimal: false }, { model, minimal: true });
  }
  return out;
}

type Outcome = { ok: true; handle: LiveHandle } | { ok: false; error: string };

function tryConnect(info: LiveSessionInfo, att: Attempt, cb: LiveCallbacks): Promise<Outcome> {
  return new Promise((resolve) => {
    let settled = false;
    let isReady = false;
    let stopped = false;
    // Stato per gli strumenti: nomi di liste/categorie create e contatore azioni.
    const state = { created: [] as string[], created_cats: [] as string[], n: 0 };

    const subs: { remove: () => void }[] = [];
    const cleanup = () => subs.splice(0).forEach((s) => s.remove());
    const handle: LiveHandle = {
      stop: () => {
        stopped = true;
        cleanup();
        LiveModule.stop();
      },
      interrupt: () => LiveModule.interrupt(),
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      LiveModule.stop();
      resolve({ ok: false, error: "Nessuna risposta dal servizio vocale (timeout)" });
    }, READY_TIMEOUT_MS);

    async function handleToolCalls(rawCalls: string) {
      let calls: { id?: string; name: string; args?: Record<string, unknown> }[] = [];
      try {
        calls = JSON.parse(rawCalls);
      } catch {
        return;
      }
      cb.onBusy(true);
      const actions: AIAction[] = [];
      const responses: { id?: string; name: string; response: Record<string, unknown>; write: boolean }[] = [];
      for (const call of calls) {
        try {
          const r = await runLiveTool(call.name, call.args ?? {}, state);
          state.created = r.created;
          state.created_cats = r.created_cats;
          state.n = r.n;
          if (r.action) actions.push(r.action);
          responses.push({ id: call.id, name: call.name, response: r.result, write: !!r.action });
        } catch {
          responses.push({ id: call.id, name: call.name, response: { error: "Operazione non riuscita" }, write: false });
        }
      }
      if (stopped) return;
      const confirm = actions.length ? cb.onActions(actions) : false;
      const functionResponses = responses.map((r) => ({
        id: r.id,
        name: r.name,
        response:
          r.write && confirm
            ? {
                ok: true,
                note: "Serve la conferma dell'utente nell'app: di' che hai preparato l'azione e che deve confermare.",
              }
            : r.response,
      }));
      LiveModule.sendJSON(JSON.stringify({ toolResponse: { functionResponses } }));
      cb.onBusy(false);
    }

    subs.push(
      LiveModule.addListener("onReady", () => {
        if (settled) return;
        settled = true;
        isReady = true;
        clearTimeout(timer);
        resolve({ ok: true, handle });
        cb.onReady();
      }),
      LiveModule.addListener("onClosed", (e) => {
        console.log("[Live] chiusa", e.code, e.reason);
        clearTimeout(timer);
        cleanup();
        if (!settled) {
          settled = true;
          resolve({ ok: false, error: `${e.reason || "Connessione chiusa"} (codice ${e.code})` });
        } else if (isReady && !stopped) {
          cb.onClosed(e);
        }
      }),
      LiveModule.addListener("onSpeaking", (e) => isReady && cb.onSpeaking(e.speaking)),
      LiveModule.addListener("onInputText", (e) => {
        console.log("[Live] utente:", e.text);
        if (isReady) cb.onUserText(e.text);
      }),
      LiveModule.addListener("onOutputText", (e) => isReady && cb.onBotText(e.text)),
      LiveModule.addListener("onTurnComplete", () => isReady && cb.onTurnComplete()),
      LiveModule.addListener("onInterrupted", () => isReady && cb.onInterrupted()),
      LiveModule.addListener("onLevel", (e) => isReady && cb.onMicLevel(e.level)),
      LiveModule.addListener("onOutLevel", (e) => isReady && cb.onOutLevel(e.level)),
      LiveModule.addListener("onToolCall", (e) => {
        console.log("[Live] strumenti:", e.calls);
        if (isReady) handleToolCalls(e.calls);
      })
    );

    LiveModule.start(`${WS_URL}?access_token=${encodeURIComponent(info.token)}`, buildSetup(info, att), true);
  });
}

/**
 * Apre la sessione vocale. Se la configurazione migliore viene rifiutata
 * ripiega su quelle più semplici; se nessuna funziona lancia con il motivo.
 */
export async function startLiveSession(cb: LiveCallbacks, context?: AIChatContext): Promise<LiveHandle> {
  let info = await fetchLiveSession(context);
  let lastError = "";
  for (const att of attemptsFor(info.models)) {
    const out = await tryConnect(info, att, cb);
    if (out.ok) {
      lastWorking = att;
      return out.handle;
    }
    lastError = out.error;
    // Il token vale una sola sessione di apertura: per riprovare ne serve uno nuovo.
    info = await fetchLiveSession(context);
  }
  lastWorking = null;
  throw new Error(lastError || "Voce in tempo reale non disponibile");
}



const PREVIEW_TEXT = "Ciao, sono l'assistente di Taskly. Ti piace questa voce?";

/**
 * Fa sentire una voce: apre una breve sessione solo in ascolto (microfono
 * spento), le fa dire una frase e chiude. Ritorna la funzione per fermarla.
 * `onState(true)` quando parte l'audio, `onState(false)` quando finisce.
 */
export async function previewVoice(voice: string, onState: (playing: boolean) => void): Promise<() => void> {
  const info = await fetchLiveSession();
  const model = lastWorking && !lastWorking.minimal ? lastWorking.model : info.models[0];
  const setup = JSON.stringify({
    setup: {
      model,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { languageCode: "it-IT", voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
      systemInstruction: {
        parts: [{ text: "Sei una voce di prova. Quando ricevi un testo, pronuncialo esattamente com'è, con tono naturale e senza aggiungere nulla." }],
      },
    },
  });

  let done = false;
  const subs: { remove: () => void }[] = [];
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    subs.splice(0).forEach((x) => x.remove());
    LiveModule.stop();
    onState(false);
  };
  const timer = setTimeout(finish, 20000);
  let spoke = false;
  subs.push(
    LiveModule.addListener("onReady", () => {
      LiveModule.sendJSON(JSON.stringify({ realtimeInput: { text: `Pronuncia esattamente questa frase: ${PREVIEW_TEXT}` } }));
    }),
    LiveModule.addListener("onSpeaking", (e) => {
      if (e.speaking) {
        spoke = true;
        onState(true);
      } else if (spoke) finish();
    }),
    LiveModule.addListener("onTurnComplete", () => {
      // Se non ha detto nulla non c'è audio da aspettare.
      if (!spoke) finish();
    }),
    LiveModule.addListener("onClosed", finish)
  );
  LiveModule.start(`${WS_URL}?access_token=${encodeURIComponent(info.token)}`, setup, false);
  return finish;
}
