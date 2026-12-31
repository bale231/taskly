import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import * as Haptics from "expo-haptics";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  FadeOut,
  FadeOutLeft,
  FadeOutRight,
  runOnJS,
  SlideInDown,
  SlideOutDown,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  deleteConversation,
  fetchConversation,
  fetchConversations,
  sendAIChatMessage,
  type AIAction,
  type ConversationMessage,
  type ConversationSummary,
} from "../api/aiChat";
import { getAIResponse } from "../data/appKnowledgeBase";
import { useNetwork } from "../context/NetworkContext";
import { useTheme } from "../context/ThemeContext";
import { useTour } from "../context/TourContext";
import TourTargetView from "./TourTargetView";
import AssistantMascot from "./AssistantMascot";
import { FONT, type Tokens } from "../design/tokens";
import { onOpenSupport } from "../services/supportBus";
import {
  ensureMicPermission,
  getLiveVoice,
  LIVE_VOICES,
  previewVoice,
  setLiveVoice,
  startLiveSession,
  type LiveHandle,
} from "../services/geminiLive";
import { getAnyAppCache } from "../services/storage";
import GlassSurface from "./GlassSurface";
import { Button as NativeButton, Host, Menu } from "@expo/ui/swift-ui";
import BottomFade from "./BottomFade";
import IslandGlassView from "../../modules/island-glass/src/IslandGlassView";
import { buttonBorderShape, buttonStyle, controlSize, labelStyle } from "@expo/ui/swift-ui/modifiers";
import PaperBackdrop from "./PaperBackdrop";
import AssistantActionCard, { ACTION_UNDO_MS, type ActionCardState } from "./AssistantActionCard";
import { needsConfirm, runActions } from "../services/aiActions";
import { navigationRef } from "../navigation/navigationRef";
import AssistantVoiceMode, { type VoicePhase } from "./AssistantVoiceMode";
import { cancelDictation, ensureSpeechPermission, speak, startDictation, stopDictation, stopSpeaking } from "../services/speech";

interface ChatMessage {
  id: number;
  text: string;
  sender: "user" | "bot";
  /** Riga di servizio («Risposta interrotta»): non va nella cronologia inviata al modello. */
  note?: boolean;
  /** "HH:MM" di invio; assente per le chat ripristinate dalla cronologia. */
  time?: string;
  /** Azioni che l'assistente ha fatto (o propone) con questo messaggio. */
  card?: ActionCardState;
}

/** Funzioni «Annulla» delle card (non serializzabili: fuori dallo state). */
const cardUndos = new Map<number, () => Promise<void>>();

function nowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

type Tab = "ai" | "contact";
type RequestType = "question" | "bug" | "suggestion";

/** Messaggio di apertura, ricreato identico quando si avvia una nuova
 * chat o si torna alle domande rapide. */
const WELCOME_MESSAGE: ChatMessage = {
  id: 0,
  text: "Ciao! 👋 Sono l'assistente di Taskly. Come posso aiutarti?",
  sender: "bot",
};

const QUICK_SUGGESTIONS: { text: string; icon: SFSymbol; color: string }[] = [
  { text: "Voglio aggiungere delle ToDo", icon: "plus", color: "#2F5FE3" },
  { text: "Crea una nuova lista", icon: "folder.badge.plus", color: "#1E8449" },
  { text: "Cosa mi resta da fare?", icon: "clock", color: "#A86A00" },
  { text: "Come funziona l'offline?", icon: "questionmark", color: "#6A43D4" },
];

/** Domande di approfondimento mostrate sotto l'ultima risposta, scelte in
 * base all'argomento e senza ripetere quelle già fatte. */
const FOLLOW_UP_POOLS: { match: RegExp; items: string[] }[] = [
  { match: /condivid|accesso|amic|invit/, items: ["Posso togliere l'accesso?", "Chi può modificare una lista?"] },
  { match: /offline|connession|sincron|rete/, items: ["Quando si sincronizza?", "Cosa non posso fare offline?"] },
  { match: /guida|tutorial/, items: ["Come riavvio la guida?", "Come uso l'assistente?"] },
  { match: /categor/, items: ["Come sposto una lista in una categoria?", "Posso condividere una categoria?"] },
  { match: /lista|crea|nuov/, items: ["Come cambio il colore di una lista?", "Come uso le categorie?"] },
];
const FOLLOW_UP_DEFAULT = ["Come condivido una lista?", "Come funziona l'offline?", "Come uso la guida?"];

function followUpsFor(messages: ChatMessage[]): string[] {
  const asked = new Set(messages.filter((m) => m.sender === "user").map((m) => m.text.trim().toLowerCase()));
  const context = messages
    .slice(-2)
    .map((m) => m.text)
    .join(" ")
    .toLowerCase();
  const pool = [...(FOLLOW_UP_POOLS.find((p) => p.match.test(context))?.items ?? []), ...FOLLOW_UP_DEFAULT];
  return pool.filter((q) => !asked.has(q.toLowerCase())).slice(0, 2);
}

/** Anello che si espande e svanisce in loop: fa "pulsare" un pallino. */
function PulseRing({ size, color, delay = 0 }: { size: number; color: string; delay?: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withDelay(delay, withRepeat(withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) }), -1, false));
  }, [p, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - p.value),
    transform: [{ scale: 1 + 1.3 * p.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]}
    />
  );
}

/** Pallino "online": verde, con l'anello che pulsa. */
function OnlineDot({ color, active }: { color: string; active: boolean }) {
  return (
    <View style={{ width: 7, height: 7, alignItems: "center", justifyContent: "center" }}>
      {active ? <PulseRing size={7} color={color} /> : null}
      <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color }} />
    </View>
  );
}

/** Sfera dell'intestazione nella scheda contatti (nell'assistente c'è l'omino). */
function Orb({ size = 38, symbol }: { size?: number; symbol: SFSymbol }) {
  return (
    <LinearGradient
      colors={["#9C7BFF", "#6A43D4", "#2F5FE3"]}
      start={{ x: 0.2, y: 0 }}
      end={{ x: 0.9, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }}
    >
      <SymbolView name={symbol} size={size * 0.5} weight="semibold" tintColor="#FFFFFF" />
    </LinearGradient>
  );
}

const REQUEST_TYPE_LABEL: Record<RequestType, string> = {
  question: "Domanda",
  bug: "Bug",
  suggestion: "Suggerimento",
};

const REQUEST_TYPE_META: Record<RequestType, { short: string; icon: SFSymbol; color: string }> = {
  question: { short: "Domanda", icon: "questionmark.circle", color: "#2F5FE3" },
  bug: { short: "Bug", icon: "ladybug", color: "#C62F3B" },
  suggestion: { short: "Idea", icon: "lightbulb", color: "#A86A00" },
};

const SUPPORT_EMAIL = "bale231@gmail.com";
const PURPLE_LIGHT = { fg: "#6A43D4", bg: "#ECE5FA" };
const PURPLE_DARK = { fg: "#B497FF", bg: "#2A2142" };

let messageIdCounter = 1;

/** Campo di testo/superficie neutra sopra il vetro (input, bolle, pillole). */
// L'isoletta della chat: staccata dai bordi, come in 3logiS ma più morbida.
const ISLAND_GAP = 8;
const ISLAND_RADIUS = 34;
const ISLAND_MIN_H = 80;
const COMPOSER_BUTTON = { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" } as const;

function softBg(t: Tokens) {
  return t.dark ? "rgba(255,255,255,0.08)" : "rgba(23,23,26,0.05)";
}

/**
 * Assistente (chat IA + contattaci) come sheet dal basso in vetro nativo.
 * Si apre da openSupport() (pulsante "sparkles" nell'intestazione, vedi
 * supportBus). Non è un <Modal>: è una View assoluta montata una volta sola
 * in App. L'animazione dello sheet è solo translateY: il GlassSurface non
 * deve mai avere un antenato con opacità animata (disattiva il vetro); il
 * fade vale solo per lo sfondo scurito/sfocato dietro.
 */
export default function SupportWidget() {
  const { tokens: t } = useTheme();
  const { isOnline } = useNetwork();
  const insets = useSafeAreaInsets();
  const { height: windowH } = useWindowDimensions();
  // A schermo intero: l'assistente occupa tutta la pagina e si chiude trascinando verso il basso.
  const sheetH = windowH;

  const [isOpen, setIsOpen] = useState(false);
  // Lo sheet va smontato solo DOPO l'animazione di chiusura.
  const [shouldRender, setShouldRender] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("ai");
  const [keyboardUp, setKeyboardUp] = useState(false);
  // Le pagine sfumano in entrata solo quando si cambia scheda: all'apertura sale
  // già il foglio, e il vetro dell'isoletta montato a opacità zero resta spento.
  const [tabsAnimate, setTabsAnimate] = useState(false);
  const [username, setUsername] = useState<string | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [chatInput, setChatInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  // Conversazione corrente lato server: il server la crea al primo
  // messaggio e da lì in poi la si continua invece di aprirne una nuova ad
  // ogni scambio. Resta null per chi non ha fatto accesso.
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showVoices, setShowVoices] = useState(false);
  // Cambia a ogni apertura dell'assistente: ricrea il menu nativo da zero.
  const [menuKey, setMenuKey] = useState(0);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const [requestType, setRequestType] = useState<RequestType>("question");
  const [subject, setSubject] = useState("");
  const [contactMessage, setContactMessage] = useState("");

  const scrollRef = useRef<ScrollView>(null);
  const chatInputRef = useRef<TextInput>(null);

  // Guida dell'assistente: parte la prima volta che si apre (poi dal pulsante ?).
  const { startTour, restartTour } = useTour();
  const startTourRef = useRef(startTour);
  startTourRef.current = startTour;
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => startTourRef.current("assistant"), 1100);
    return () => clearTimeout(timer);
  }, [isOpen]);

  const translateY = useSharedValue(windowH);
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    if (isOpen) {
      setMenuKey((k) => k + 1);
      setShouldRender(true);
      setUsername(getAnyAppCache<{ username?: string }>("profile")?.username ?? null);
      translateY.value = windowH;
      backdropOpacity.value = withTiming(1, { duration: 220 });
      // Nessun rimbalzo: curva morbida che si ferma esattamente a 0.
      translateY.value = withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) });
      // Nessun autofocus: la tastiera si apre solo se tocchi il campo.
      return undefined;
    }
    backdropOpacity.value = withTiming(0, { duration: 180 });
    translateY.value = withTiming(windowH, { duration: 180 }, (finished) => {
      if (finished) runOnJS(setShouldRender)(false);
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s = Keyboard.addListener(showEvt, () => setKeyboardUp(true));
    const h = Keyboard.addListener(hideEvt, () => setKeyboardUp(false));
    return () => {
      s.remove();
      h.remove();
    };
  }, []);

  // L'assistente si apre dal pulsante nell'intestazione delle schermate
  // (vedi supportBus): qui non c'è un pulsante flottante.
  useEffect(() => onOpenSupport(() => setIsOpen(true)), []);

  useEffect(() => {
    if (!shouldRender) return;
    const timer = setTimeout(() => setTabsAnimate(true), 600);
    return () => {
      clearTimeout(timer);
      setTabsAnimate(false);
    };
  }, [shouldRender]);

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));

  const handleCloseRef = useRef<() => void>(() => {});
  const sheetPan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => {
          const d = g.dy > 0 ? g.dy : g.dy * 0.1;
          translateY.value = d;
          backdropOpacity.value = Math.max(0.25, 1 - d / 420);
        },
        onPanResponderRelease: (_, g) => {
          if (g.dy > 110 || g.vy > 0.8) {
            handleCloseRef.current();
          } else {
            translateY.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) });
            backdropOpacity.value = withTiming(1, { duration: 220 });
          }
        },
        onPanResponderTerminate: () => {
          translateY.value = withTiming(0, { duration: 220 });
          backdropOpacity.value = withTiming(1, { duration: 220 });
        },
      }),
    [translateY, backdropOpacity]
  );

  // ── Voce ────────────────────────────────────────────────────────────
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const micLevel = useSharedValue(0);
  const dictationBase = useRef("");
  const detachDictation = useRef<(() => void) | null>(null);
  const detachSpeak = useRef<(() => void) | null>(null);

  const toggleDictation = async () => {
    if (listening) {
      stopDictation();
      return;
    }
    if (!(await ensureSpeechPermission())) return;
    stopSpeaking();
    setSpeakingId(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    // Ciò che c'era già nel campo resta: la dettatura si aggiunge in coda.
    dictationBase.current = chatInput.trim() ? `${chatInput.trimEnd()} ` : "";
    setListening(true);
    detachDictation.current?.();
    detachDictation.current = startDictation({
      onText: (text) => setChatInput(dictationBase.current + text),
      onLevel: (l) => {
        micLevel.value = withTiming(l, { duration: 90 });
      },
      onEnd: () => {
        setListening(false);
        micLevel.value = withTiming(0, { duration: 200 });
        detachDictation.current?.();
        detachDictation.current = null;
      },
    });
  };

  const toggleSpeak = (id: number, text: string) => {
    detachSpeak.current?.();
    if (speakingId === id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    if (listening) cancelDictation();
    setSpeakingId(id);
    detachSpeak.current = speak(text, () => setSpeakingId((cur) => (cur === id ? null : cur)));
  };

  const stopAllVoice = () => {
    cancelDictation();
    stopSpeaking();
    detachDictation.current?.();
    detachDictation.current = null;
    detachSpeak.current?.();
    detachSpeak.current = null;
    setListening(false);
    setSpeakingId(null);
  };

  // ── Conversazione a voce (mani libere) ─────────────────────────────
  // ascolto → (silenzio) → invio → risposta letta → di nuovo ascolto.
  const [voice, setVoice] = useState<{ phase: VoicePhase; caption: string } | null>(null);
  const voiceOn = useRef(false);
  const heard = useRef("");
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSilence = () => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = null;
  };

  function voiceListen() {
    if (!voiceOn.current) return;
    heard.current = "";
    clearSilence();
    setVoice({ phase: "listening", caption: "" });
    detachDictation.current?.();
    detachDictation.current = startDictation({
      onText: (text) => {
        heard.current = text;
        setVoice((v) => (v ? { ...v, caption: text } : v));
        // 1,4 s di silenzio dopo aver parlato = ha finito la frase.
        clearSilence();
        silenceTimer.current = setTimeout(() => stopDictation(), 1400);
      },
      onLevel: (l) => {
        micLevel.value = withTiming(l, { duration: 90 });
      },
      onEnd: () => {
        clearSilence();
        micLevel.value = withTiming(0, { duration: 200 });
        detachDictation.current?.();
        detachDictation.current = null;
        if (!voiceOn.current) return;
        const said = heard.current.trim();
        if (said) voiceAsk(said);
        else setTimeout(voiceListen, 250); // niente detto: il riconoscimento è scaduto, si riparte
      },
    });
  }

  async function voiceAsk(said: string) {
    setVoice({ phase: "thinking", caption: said });
    const reply = await sendTextRef.current(said);
    if (!voiceOn.current) return;
    if (!reply) {
      voiceListen();
      return;
    }
    setVoice({ phase: "speaking", caption: reply });
    detachSpeak.current?.();
    detachSpeak.current = speak(reply, () => {
      detachSpeak.current = null;
      if (voiceOn.current) voiceListen();
    });
  }

  // ── Voce in tempo reale (Gemini Live) ──────────────────────────────
  const live = useRef<LiveHandle | null>(null);
  const outLevel = useSharedValue(0);
  const liveSpeaking = useRef(false);
  const liveBusy = useRef(false);
  const liveThinking = useRef(false);
  const liveThinkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveReconnects = useRef<number[]>([]);
  type LiveTurn = {
    user: string;
    bot: string;
    userMsgId: number | null;
    firstCardId: number | null;
    cardId: number | null;
    actions: AIAction[];
    timer: ReturnType<typeof setTimeout> | null;
  };
  const freshTurn = (): LiveTurn => ({ user: "", bot: "", userMsgId: null, firstCardId: null, cardId: null, actions: [], timer: null });
  const turn = useRef<LiveTurn>(freshTurn());

  const refreshLive = () => {
    const speaking = liveSpeaking.current;
    const phase: VoicePhase = speaking ? "speaking" : liveBusy.current || liveThinking.current ? "thinking" : "listening";
    const caption = speaking ? turn.current.bot.trim() : turn.current.user.trim();
    setVoice((v) => (v ? { phase, caption } : v));
  };

  const patchMessageText = (id: number, text: string) =>
    setChatMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text } : m)));

  /** Il messaggio dell'utente compare in chat appena serve (es. quando arriva una card). */
  const ensureUserMessage = () => {
    const t = turn.current;
    const text = t.user.trim();
    if (!text) return;
    if (t.userMsgId == null) {
      t.userMsgId = messageIdCounter++;
      appendMessage({ id: t.userMsgId, text, sender: "user", time: nowTime() });
    } else patchMessageText(t.userMsgId, text);
  };

  /** Esegue subito la card in attesa (le azioni lievi partono dopo una breve pausa, per raggrupparle). */
  const runPendingCard = () => {
    const t = turn.current;
    if (t.timer) clearTimeout(t.timer);
    t.timer = null;
    if (t.cardId != null && t.actions.length && !needsConfirm(t.actions)) {
      runCard(t.cardId, t.actions);
      t.cardId = null;
      t.actions = [];
    }
  };

  const flushLiveTurn = () => {
    runPendingCard();
    const t = turn.current;
    ensureUserMessage();
    const bot = t.bot.trim();
    if (bot) {
      if (t.firstCardId != null) patchMessageText(t.firstCardId, bot);
      else appendMessage({ id: messageIdCounter++, text: bot, sender: "bot", time: nowTime() });
    }
    turn.current = freshTurn();
    if (liveThinkTimer.current) clearTimeout(liveThinkTimer.current);
    liveThinking.current = false;
    refreshLive();
  };

  const liveCallbacks = {
    onReady: () => {
      refreshLive();
    },
    onSpeaking: (on: boolean) => {
      liveSpeaking.current = on;
      if (on) {
        liveThinking.current = false;
        if (liveThinkTimer.current) clearTimeout(liveThinkTimer.current);
      } else {
        outLevel.value = withTiming(0, { duration: 160 });
      }
      refreshLive();
    },
    onUserText: (chunk: string) => {
      turn.current.user += chunk;
      if (turn.current.userMsgId != null) ensureUserMessage();
      // Se dopo l'ultima parola non succede nulla per un po', sta pensando.
      liveThinking.current = false;
      if (liveThinkTimer.current) clearTimeout(liveThinkTimer.current);
      liveThinkTimer.current = setTimeout(() => {
        if (!liveSpeaking.current) {
          liveThinking.current = true;
          refreshLive();
        }
      }, 900);
      refreshLive();
    },
    onBotText: (chunk: string) => {
      turn.current.bot += chunk;
      refreshLive();
    },
    onTurnComplete: flushLiveTurn,
    onInterrupted: () => {
      liveSpeaking.current = false;
      outLevel.value = withTiming(0, { duration: 160 });
      flushLiveTurn();
    },
    onMicLevel: (l: number) => {
      micLevel.value = withTiming(l, { duration: 90 });
    },
    onOutLevel: (l: number) => {
      outLevel.value = withTiming(l, { duration: 90 });
    },
    onBusy: (busy: boolean) => {
      liveBusy.current = busy;
      refreshLive();
    },
    onActions: (actions: AIAction[]): boolean => {
      const t = turn.current;
      ensureUserMessage();
      t.actions.push(...actions);
      const confirm = needsConfirm(t.actions);
      const status = confirm ? "confirm" : "running";
      if (t.cardId == null) {
        t.cardId = messageIdCounter++;
        if (t.firstCardId == null) t.firstCardId = t.cardId;
        appendMessage({ id: t.cardId, text: "", sender: "bot", time: nowTime(), card: { actions: t.actions.slice(), status } });
        lastCardMsgId.current = t.cardId;
      } else {
        patchCard(t.cardId, { actions: t.actions.slice(), status });
      }
      if (t.timer) clearTimeout(t.timer);
      t.timer = confirm ? null : setTimeout(runPendingCard, 700);
      return confirm;
    },
    onClosed: (info: { code: number; reason: string }) => {
      live.current = null;
      if (!voiceOn.current) return;
      flushLiveTurn();
      // Le sessioni durano pochi minuti: se cade, si riapre da sola (al massimo 3 volte al minuto).
      const now = Date.now();
      liveReconnects.current = liveReconnects.current.filter((x) => now - x < 60000);
      if (liveReconnects.current.length >= 3) {
        voiceStop();
        Alert.alert("Conversazione interrotta", info.reason || "La connessione vocale si è chiusa.");
        return;
      }
      liveReconnects.current.push(now);
      setVoice({ phase: "thinking", caption: "Mi ricollego…" });
      liveStart();
    },
  };
  const liveCallbacksRef = useRef(liveCallbacks);
  liveCallbacksRef.current = liveCallbacks;

  async function liveStart() {
    try {
      const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
      const listId = route?.name === "ListDetail" ? (route.params as { listId?: number } | undefined)?.listId : undefined;
      // Le callback passano da un ref: restano aggiornate anche dopo un ricollegamento.
      const cbs = new Proxy({} as typeof liveCallbacks, {
        get: (_, key) => (liveCallbacksRef.current as Record<string | symbol, unknown>)[key],
      });
      const handle = await startLiveSession(cbs, listId && listId > 0 ? { list_id: listId } : undefined);
      if (!voiceOn.current) {
        handle.stop();
        return;
      }
      live.current = handle;
    } catch (e) {
      if (!voiceOn.current) return;
      // Voce in tempo reale non disponibile: si ripiega sul vecchio metodo (dettatura + lettura).
      Alert.alert(
        "Voce in tempo reale non disponibile",
        `${e instanceof Error ? e.message.slice(0, 220) : "Errore sconosciuto"}\n\nUso la modalità classica.`
      );
      if (await ensureSpeechPermission()) voiceListen();
      else voiceStop();
    }
  }

  const voiceStart = async () => {
    if (voiceOn.current) return;
    if (!(await ensureMicPermission())) return;
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    stopAllVoice();
    voiceOn.current = true;
    lastCardMsgId.current = null;
    turn.current = freshTurn();
    liveSpeaking.current = false;
    liveBusy.current = false;
    liveThinking.current = false;
    liveReconnects.current = [];
    setVoice({ phase: "thinking", caption: "Mi collego…" });
    liveStart();
  };

  const voiceStop = () => {
    voiceOn.current = false;
    clearSilence();
    live.current?.stop();
    live.current = null;
    if (liveThinkTimer.current) clearTimeout(liveThinkTimer.current);
    // Ciò che è stato detto fino a qui resta in chat.
    const t = turn.current;
    if (t.user.trim() || t.bot.trim() || t.actions.length) flushLiveTurn();
    stopAllVoice();
    micLevel.value = withTiming(0, { duration: 200 });
    outLevel.value = withTiming(0, { duration: 200 });
    setVoice(null);
  };

  /** Tocco sulla sfera: se sta parlando lo zittisce e torna ad ascoltare. */
  const voiceOrbPress = () => {
    if (!voice) return;
    if (voice.phase === "speaking") {
      if (live.current) {
        live.current.interrupt();
        return;
      }
      detachSpeak.current?.();
      detachSpeak.current = null;
      stopSpeaking();
      voiceListen();
    }
  };

  const handleClose = () => {
    Keyboard.dismiss();
    if (voiceOn.current) voiceStop();
    else {
      clearSilence();
      stopAllVoice();
      setVoice(null);
    }
    setIsOpen(false);
  };

  handleCloseRef.current = handleClose;

  const appendMessage = (msg: ChatMessage) => {
    setChatMessages((prev) => [...prev, msg]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  };

  const patchCard = (id: number, patch: Partial<ActionCardState>) => {
    setChatMessages((prev) => prev.map((m) => (m.id === id && m.card ? { ...m, card: { ...m.card, ...patch } } : m)));
    // La card cambia altezza (righe, bottoni): tiene il fondo in vista.
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
  };

  /** Esegue le azioni di una card: righe che si spuntano, poi «Annulla» per qualche secondo. */
  const runCard = async (id: number, actions: ActionCardState["actions"]) => {
    patchCard(id, { status: "running" });
    try {
      const run = await runActions(actions);
      if (run.undo) cardUndos.set(id, run.undo);
      patchCard(id, { status: "done", rows: run.rows, canUndo: !!run.undo });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (run.undo) {
        setTimeout(() => {
          cardUndos.delete(id);
          patchCard(id, { canUndo: false });
        }, ACTION_UNDO_MS);
      }
    } catch {
      patchCard(id, { status: "error" });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
  };

  const confirmCard = (id: number) => {
    const card = chatMessages.find((m) => m.id === id)?.card;
    if (card && card.status === "confirm") runCard(id, card.actions);
  };

  const cancelCard = (id: number) => patchCard(id, { status: "cancelled" });

  const undoCard = async (id: number) => {
    const undo = cardUndos.get(id);
    if (!undo) return;
    cardUndos.delete(id);
    patchCard(id, { canUndo: false });
    try {
      await undo();
      patchCard(id, { status: "undone" });
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } catch {
      patchCard(id, { status: "error" });
    }
  };

  /** Messaggio bot con l'ultima card di azioni (la mostra anche la modalità vocale). */
  const lastCardMsgId = useRef<number | null>(null);

  /** Invia il testo e ritorna la risposta dell'assistente (null se non è partito). */
  /** La domanda scritta che sta aspettando risposta (per poterla fermare). */
  const pending = useRef<{ controller: AbortController; msgId: number; text: string } | null>(null);

  /** Smette di aspettare la risposta: quello che arriva dopo viene ignorato. */
  const abandonPending = () => {
    const p = pending.current;
    if (!p) return null;
    pending.current = null;
    p.controller.abort();
    setIsTyping(false);
    return p;
  };

  /** Tasto stop. Se il campo è vuoto la domanda ci torna, pronta da correggere. */
  const stopReply = () => {
    const p = abandonPending();
    if (!p) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const restore = !chatInput.trim();
    if (restore) setChatInput(p.text);
    setChatMessages((prev) => (restore ? prev.filter((m) => m.id !== p.msgId) : prev));
    appendMessage({ id: messageIdCounter++, text: "Risposta interrotta", sender: "bot", note: true });
  };

  const sendText = async (text: string): Promise<string | null> => {
    const trimmed = text.trim();
    if (!trimmed || isTyping) return null;
    lastCardMsgId.current = null;

    const request = { controller: new AbortController(), msgId: messageIdCounter++, text: trimmed };
    pending.current = request;
    // Vero se nel frattempo è stata fermata (o si è cambiata chat).
    const stopped = () => pending.current !== request;

    appendMessage({ id: request.msgId, text: trimmed, sender: "user", time: nowTime() });
    setChatInput("");
    setIsTyping(true);

    const history: ConversationMessage[] = chatMessages
      .filter((m) => m.id !== 0 && !m.note)
      .map((m) => ({ role: m.sender === "user" ? "user" : "assistant", content: m.text }));

    try {
      if (isOnline) {
        // Se l'utente sta guardando una lista, «questa lista» è quella.
        const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
        const listId = route?.name === "ListDetail" ? (route.params as { listId?: number } | undefined)?.listId : undefined;
        const response = await sendAIChatMessage(
          trimmed,
          history,
          conversationId,
          listId && listId > 0 ? { list_id: listId } : undefined,
          request.controller.signal
        );
        if (stopped()) return null;
        const botId = messageIdCounter++;
        const actions = response.actions ?? [];
        appendMessage({
          id: botId,
          text: response.reply,
          sender: "bot",
          time: nowTime(),
          card: actions.length ? { actions, status: needsConfirm(actions) ? "confirm" : "running" } : undefined,
        });
        if (actions.length) lastCardMsgId.current = botId;
        // Modifiche leggere: partono subito (con «Annulla»); le altre aspettano il «Conferma».
        if (actions.length && !needsConfirm(actions)) runCard(botId, actions);
        // Il server assegna l'id al primo messaggio: da qui in poi lo si
        // rimanda, così gli scambi successivi finiscono nella stessa
        // conversazione invece di crearne una per ognuno.
        if (response.conversation_id) setConversationId(response.conversation_id);
        pending.current = null;
        setIsTyping(false);
        return response.reply;
      }
    } catch {
      // Rete presente ma il servizio AI non risponde correttamente (es.
      // "Servizio AI non configurato" lato server): passa al fallback come
      // se fosse offline, invece di mostrare un errore all'utente.
    }

    if (stopped()) return null;
    const fallback = getAIResponse(trimmed);
    await new Promise((r) => setTimeout(r, 300));
    if (stopped()) return null;
    pending.current = null;
    appendMessage({ id: messageIdCounter++, text: fallback, sender: "bot", time: nowTime() });
    setIsTyping(false);
    return fallback;
  };
  const sendTextRef = useRef(sendText);
  sendTextRef.current = sendText;

  /** Riporta la chat allo stato iniziale, con le domande rapide di nuovo
   * visibili. La conversazione precedente non si perde: resta salvata sul
   * server e si riapre dalla cronologia. */
  const handleNewChat = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // Già una chat nuova: non cambia nulla a schermo, quindi si porta il
    // cursore nel campo di scrittura invece di sembrare un pulsante rotto.
    if (chatMessages.length <= 1 && !conversationId) {
      setShowHistory(false);
      chatInputRef.current?.focus();
      return;
    }
    abandonPending();
    setChatMessages([WELCOME_MESSAGE]);
    setConversationId(null);
    setChatInput("");
    setShowHistory(false);
  };

  const handleOpenHistory = async () => {
    setShowHistory(true);
    setIsLoadingHistory(true);
    try {
      setConversations(await fetchConversations());
    } catch {
      // Non autenticato o rete assente: si mostra l'elenco vuoto col
      // relativo messaggio, senza interrompere l'uso del bot.
      setConversations([]);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleSelectConversation = async (id: number) => {
    abandonPending();
    setIsLoadingHistory(true);
    try {
      const detail = await fetchConversation(id);
      setChatMessages([
        WELCOME_MESSAGE,
        ...detail.messages.map((m, i) => ({
          id: i + 1,
          text: m.content,
          sender: (m.role === "user" ? "user" : "bot") as ChatMessage["sender"],
        })),
      ]);
      // Gli id ripartono dal fondo della conversazione caricata, così i
      // messaggi nuovi non collidono con quelli appena ripristinati.
      messageIdCounter = detail.messages.length + 1;
      setConversationId(detail.id);
      setShowHistory(false);
    } catch {
      setShowHistory(false);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleDeleteConversation = async (id: number) => {
    try {
      await deleteConversation(id);
    } catch {
      return; // la riga resta: l'eliminazione non è andata a buon fine
    }
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (id === conversationId) handleNewChat();
  };

  const handleSendContact = () => {
    const subjectLine = `[Taskly - ${REQUEST_TYPE_LABEL[requestType]}] ${subject || "Richiesta di supporto"}`;
    const body = contactMessage || "";
    const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subjectLine)}&body=${encodeURIComponent(body)}`;
    Linking.openURL(mailto).catch(() => {});
  };

  const purple = t.dark ? PURPLE_DARK : PURPLE_LIGHT;

  if (!shouldRender) return null;

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]} pointerEvents="box-none">
      {/* Sfondo: blur + velo, con il fade solo qui. */}
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <BlurView style={StyleSheet.absoluteFill} intensity={40} tint={t.dark ? "dark" : "light"} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.25)" }]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} accessibilityLabel="Chiudi assistente" />
      </Animated.View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, justifyContent: "flex-end" }}
        pointerEvents="box-none"
      >
        <Animated.View
          style={[
            sheetStyle,
            {
              height: sheetH,
              flexShrink: 1,
              borderTopLeftRadius: 44,
              borderTopRightRadius: 44,
              overflow: "hidden",
              backgroundColor: t.bg,
            },
          ]}
        >
          {/* Carta con gli aloni di colore, come il resto dell'app. */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
            <PaperBackdrop />
          </View>

          <View style={{ flex: 1, paddingTop: insets.top }}>
            {/* Trascinando maniglia e intestazione verso il basso il pannello
                segue il dito e si chiude (soglia o scatto), come uno sheet nativo. */}
            <View {...sheetPan.panHandlers}>
            {/* Maniglia */}
            <View
              style={{
                width: 36,
                height: 5,
                borderRadius: 3,
                alignSelf: "center",
                marginTop: 8,
                backgroundColor: t.bar,
              }}
            />

            {/* Intestazione */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingHorizontal: 18,
                paddingTop: 12,
                paddingBottom: 10,
              }}
            >
              <Animated.View key={`orb-${activeTab}`} entering={ZoomIn.duration(240)}>
                {activeTab === "ai" ? <AssistantMascot size={46} /> : <Orb size={38} symbol="envelope.fill" />}
              </Animated.View>
              <View style={{ flex: 1 }}>
                <Animated.Text
                  key={`title-${activeTab}`}
                  entering={FadeInDown.duration(240)}
                  style={{ fontFamily: FONT.black, fontSize: 18, color: t.ink, lineHeight: 22 }}
                >
                  {activeTab === "ai" ? "Assistente" : "Contattaci"}
                </Animated.Text>
                {activeTab === "ai" ? (
                  <Animated.View
                    key="sub-ai"
                    entering={FadeInDown.duration(240).delay(40)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
                  >
                    <OnlineDot color={isOnline ? (t.dark ? "#4ADE80" : "#1E8449") : t.sub} active={isOnline} />
                    <Text
                      style={{
                        fontFamily: FONT.bold,
                        fontSize: 12,
                        color: isOnline ? (t.dark ? "#4ADE80" : "#1E8449") : t.sub,
                      }}
                    >
                      {isOnline ? "online" : "offline"}
                    </Text>
                  </Animated.View>
                ) : (
                  <Animated.Text
                    key="sub-contact"
                    entering={FadeInDown.duration(240).delay(40)}
                    style={{ fontFamily: FONT.bold, fontSize: 12, color: t.sub }}
                  >
                    Scrivici un messaggio
                  </Animated.Text>
                )}
              </View>
              <TourTargetView targetId="assistant-menu">
                {/* Menu nativo con un tocco. Il riquadro è di misura fissa (44×44):
                    se il componente nativo si misura in ritardo, il pulsante non
                    si sposta e resta cliccabile. `key`: si ricrea a ogni apertura. */}
                <View style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                  <Host key={`menu-${menuKey}`} matchContents colorScheme={t.dark ? "dark" : "light"}>
                    <Menu
                      label="Menu"
                      systemImage="ellipsis"
                      modifiers={[labelStyle("iconOnly"), buttonStyle("glass"), buttonBorderShape("circle"), controlSize("large")]}
                    >
                      {activeTab === "ai" ? (
                        <>
                          <NativeButton label="Nuova chat" systemImage="square.and.pencil" onPress={() => handleNewChat()} />
                          <NativeButton label="Cronologia" systemImage="clock" onPress={() => handleOpenHistory()} />
                          <NativeButton label={`Voce: ${getLiveVoice()}`} systemImage="waveform" onPress={() => setShowVoices(true)} />
                          <NativeButton
                            label="Rivedi la guida"
                            systemImage="questionmark.circle"
                            onPress={() => setTimeout(() => restartTour("assistant"), 180)}
                          />
                          <NativeButton label="Contattaci" systemImage="envelope" onPress={() => setActiveTab("contact")} />
                        </>
                      ) : (
                        <NativeButton label="Torna all'assistente" systemImage="sparkles" onPress={() => setActiveTab("ai")} />
                      )}
                    </Menu>
                  </Host>
                </View>
              </TourTargetView>
              <GlassRoundButton symbol="xmark" label="Chiudi" size={44} onPress={handleClose} />
            </View>

            </View>

            {/* `key` sul tab attivo: il vecchio contenuto esce e il nuovo
                entra in dissolvenza, in sincrono con lo scorrimento del
                riquadro del segmented control. */}
            {/* Il contenitore tiene il posto: le due pagine si sovrappongono
                (assoluto) mentre una esce e l'altra entra scorrendo di lato. */}
            <View style={{ flex: 1, overflow: "hidden" }}>
            <Animated.View
              key={activeTab}
              entering={tabsAnimate ? (activeTab === "ai" ? FadeInLeft : FadeInRight).duration(280).easing(Easing.out(Easing.cubic)) : undefined}
              exiting={(activeTab === "ai" ? FadeOutLeft : FadeOutRight).duration(200)}
              style={StyleSheet.absoluteFill}
            >
              {activeTab === "ai" ? (
                <TourTargetView targetId="assistant-chat" style={{ flex: 1 }}>
                <ChatTab
                  messages={chatMessages}
                  input={chatInput}
                  onInputChange={setChatInput}
                  onSend={() => sendText(chatInput)}
                  onStop={stopReply}
                  isTyping={isTyping}
                  username={username}
                  onContact={() => setActiveTab("contact")}
                  onQuickSuggestion={sendText}
                  onCardConfirm={confirmCard}
                  onCardCancel={cancelCard}
                  onCardUndo={undoCard}
                  listening={listening}
                  micLevel={micLevel}
                  onMic={toggleDictation}
                  onVoiceMode={voiceStart}
                  speakingId={speakingId}
                  onSpeak={toggleSpeak}
                  scrollRef={scrollRef}
                  inputRef={chatInputRef}
                  keyboardUp={keyboardUp}
                  fadesIn={tabsAnimate}
                />
                </TourTargetView>
              ) : (
                <View style={{ flex: 1, paddingBottom: keyboardUp ? 8 : insets.bottom + 4 }}>
                  <ContactTab
                    requestType={requestType}
                    onRequestTypeChange={setRequestType}
                    subject={subject}
                    onSubjectChange={setSubject}
                    message={contactMessage}
                    onMessageChange={setContactMessage}
                    onSend={handleSendContact}
                  />
                </View>
              )}
            </Animated.View>
            </View>

            {voice ? (
              <AssistantVoiceMode
                phase={voice.phase}
                caption={voice.caption}
                level={micLevel}
                outLevel={outLevel}
                card={chatMessages.find((m) => m.id === lastCardMsgId.current)?.card}
                onClose={voiceStop}
                onOrbPress={voiceOrbPress}
                onConfirm={() => lastCardMsgId.current != null && confirmCard(lastCardMsgId.current)}
                onCancelCard={() => lastCardMsgId.current != null && cancelCard(lastCardMsgId.current)}
                onUndo={() => lastCardMsgId.current != null && undoCard(lastCardMsgId.current)}
              />
            ) : null}

            {showVoices && <VoicePanel onClose={() => setShowVoices(false)} />}


            {showHistory && (
              <HistoryPanel
                conversations={conversations}
                isLoading={isLoadingHistory}
                currentId={conversationId}
                onSelect={handleSelectConversation}
                onDelete={handleDeleteConversation}
                onClose={() => setShowHistory(false)}
              />
            )}
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Bottone tondo in vetro con simbolo SF (nuova chat, cronologia, chiudi). */
function GlassRoundButton({
  symbol,
  label,
  onPress,
  size = 36,
}: {
  symbol: SFSymbol;
  label: string;
  onPress: () => void;
  size?: number;
}) {
  const { tokens: t } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={4}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <GlassSurface
        style={StyleSheet.absoluteFill}
        colorScheme={t.dark ? "dark" : "light"}
        tint={t.dark ? "dark" : "light"}
        intensity={70}
        isInteractive
      />
      <SymbolView name={symbol} size={size * 0.44} weight="semibold" tintColor={t.ink} />
    </Pressable>
  );
}

/**
 * Elenco delle conversazioni salvate, sovrapposto alla chat. Copre l'intero
 * pannello (sotto l'intestazione) invece di comparire di lato: lo spazio è
 * poco e una lista affiancata renderebbe illeggibili titoli e chat.
 */
/** Scelta della voce della conversazione a voce, con anteprima. */
function VoicePanel({ onClose }: { onClose: () => void }) {
  const { tokens: t } = useTheme();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState(getLiveVoice());
  const [loading, setLoading] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const reqId = useRef(0);

  useEffect(
    () => () => {
      reqId.current++;
      stopRef.current?.();
    },
    []
  );

  const choose = (name: string) => {
    if (name === selected) return;
    setSelected(name);
    setLiveVoice(name);
    Haptics.selectionAsync().catch(() => {});
  };

  const play = async (name: string) => {
    choose(name);
    const wasActive = playing === name || loading === name;
    reqId.current++;
    stopRef.current?.();
    stopRef.current = null;
    setPlaying(null);
    setLoading(null);
    if (wasActive) return; // secondo tocco = ferma
    const id = reqId.current;
    setLoading(name);
    try {
      const stop = await previewVoice(name, (on) => {
        if (id !== reqId.current) return;
        if (on) {
          setLoading(null);
          setPlaying(name);
        } else {
          setPlaying(null);
          setLoading(null);
        }
      });
      if (id !== reqId.current) {
        stop();
        return;
      }
      stopRef.current = stop;
    } catch (e) {
      if (id !== reqId.current) return;
      setLoading(null);
      Alert.alert("Anteprima non disponibile", e instanceof Error ? e.message.slice(0, 200) : "Riprova tra un attimo.");
    }
  };

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 30 }]}>
      <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.45)" }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Chiudi" />
      </Animated.View>
      <Animated.View
        entering={SlideInDown.duration(320).easing(Easing.out(Easing.cubic))}
        exiting={SlideOutDown.duration(220)}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          borderTopLeftRadius: 32,
          borderTopRightRadius: 32,
          backgroundColor: t.bg,
          paddingTop: 10,
          paddingBottom: insets.bottom + 12,
          paddingHorizontal: 16,
        }}
      >
        <View style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: t.sub + "55" }} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14 }}>
          <Text style={{ fontFamily: FONT.black, fontSize: 21, letterSpacing: -0.3, color: t.ink }}>Voce dell'assistente</Text>
          <GlassRoundButton symbol="xmark" label="Chiudi" size={36} onPress={onClose} />
        </View>
        <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub, marginTop: 4, marginBottom: 10 }}>
          Vale per la conversazione a voce. Tocca ▶ per sentirne un'anteprima.
        </Text>
        <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 4 }} showsVerticalScrollIndicator={false}>
          {LIVE_VOICES.map((v) => {
            const sel = v.name === selected;
            const busy = loading === v.name;
            const on = playing === v.name;
            return (
              <View
                key={v.name}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 8, borderRadius: 18, backgroundColor: sel ? softBg(t) : "transparent" }}
              >
                <Pressable
                  onPress={() => play(v.name)}
                  accessibilityLabel={on || busy ? `Ferma l'anteprima di ${v.name}` : `Ascolta ${v.name}`}
                  style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: sel ? t.ink : t.sub }}
                >
                  {busy ? (
                    <ActivityIndicator color={t.bg} />
                  ) : (
                    <SymbolView name={on ? "stop.fill" : "play.fill"} size={16} weight="bold" tintColor={t.bg} />
                  )}
                </Pressable>
                <Pressable onPress={() => choose(v.name)} style={{ flex: 1, paddingVertical: 4 }}>
                  <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }}>{v.name}</Text>
                  <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub }}>{v.trait}</Text>
                </Pressable>
                {sel ? (
                  <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: t.ink }}>
                    <SymbolView name="checkmark" size={13} weight="bold" tintColor={t.bg} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function HistoryPanel({
  conversations,
  isLoading,
  currentId,
  onSelect,
  onDelete,
  onClose,
}: {
  conversations: ConversationSummary[];
  isLoading: boolean;
  currentId: number | null;
  onSelect: (id: number) => void;
  onDelete: (id: number) => void;
  onClose: () => void;
}) {
  const { tokens: t } = useTheme();
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(120)}
      style={{
        position: "absolute",
        top: 71,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: t.surface,
        zIndex: 20,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 18,
          paddingVertical: 12,
        }}
      >
        <Text style={{ fontFamily: FONT.black, fontSize: 17, color: t.ink }}>Chat salvate</Text>
        <GlassRoundButton symbol="xmark" label="Chiudi cronologia" onPress={onClose} size={32} />
      </View>

      {isLoading ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={t.ink} />
        </View>
      ) : conversations.length === 0 ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28 }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, lineHeight: 20, textAlign: "center", color: t.sub }}>
            Nessuna chat salvata. Le conversazioni si salvano automaticamente quando hai effettuato l'accesso.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 16, gap: 8 }}>
          {conversations.map((c) => (
            <View
              key={c.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                borderRadius: 20,
                backgroundColor: softBg(t),
                borderWidth: c.id === currentId ? 2 : 0,
                borderColor: t.ink,
              }}
            >
              <Pressable
                onPress={() => onSelect(c.id)}
                style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 12 }}
              >
                <Text numberOfLines={1} style={{ fontFamily: FONT.extrabold, fontSize: 15, color: t.ink }}>
                  {c.title || "Chat senza titolo"}
                </Text>
                <Text style={{ fontFamily: FONT.semibold, fontSize: 12, color: t.sub, marginTop: 1 }}>
                  {formatConversationDate(c.updated_at)}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => onDelete(c.id)}
                accessibilityLabel="Elimina chat"
                hitSlop={6}
                style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: 4 }}
              >
                <SymbolView name="trash" size={17} weight="semibold" tintColor={t.danger} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}
    </Animated.View>
  );
}

/** Data relativa e compatta: in una lista di chat "2 ore fa" dice più di
 * una data completa, e le conversazioni vecchie restano distinguibili. */
function formatConversationDate(iso: string): string {
  const date = new Date(iso);
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);

  if (diffMin < 1) return "Adesso";
  if (diffMin < 60) return `${diffMin} min fa`;

  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH} ${diffH === 1 ? "ora" : "ore"} fa`;

  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `${diffD} ${diffD === 1 ? "giorno" : "giorni"} fa`;

  return date.toLocaleDateString("it-IT", { day: "numeric", month: "short" });
}

function TypingDots({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 4, paddingVertical: 4 }}>
      {[0, 1, 2].map((i) => (
        <TypingDot key={i} delay={i * 150} color={color} />
      ))}
    </View>
  );
}

function TypingDot({ delay, color }: { delay: number; color: string }) {
  const translateY = useSharedValue(0);

  useEffect(() => {
    translateY.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(-4, { duration: 300, easing: Easing.out(Easing.ease) }),
          withTiming(0, { duration: 300, easing: Easing.in(Easing.ease) })
        ),
        -1,
        false
      )
    );
  }, [delay, translateY]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  return <Animated.View style={[style, { width: 6, height: 6, borderRadius: 3, backgroundColor: color }]} />;
}

/** Microfono: tondo scuro; mentre ascolta diventa rosso (stop) e un anello gli si allarga attorno seguendo il volume della voce. */
function MicButton({ listening, level, onPress }: { listening: boolean; level: SharedValue<number>; onPress: () => void }) {
  const { tokens: t } = useTheme();
  const ring = useAnimatedStyle(() => ({
    opacity: listening ? 0.18 + level.value * 0.35 : 0,
    transform: [{ scale: 1 + level.value * 0.9 }],
  }));
  return (
    <View style={{ width: 52, height: 52, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", width: 52, height: 52, borderRadius: 26, backgroundColor: t.danger }, ring]}
      />
      <Pressable
        onPress={onPress}
        accessibilityLabel={listening ? "Smetti di dettare" : "Detta un messaggio"}
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: listening ? t.danger : t.selBg,
        }}
      >
        <SymbolView name={listening ? "stop.fill" : "mic.fill"} size={listening ? 17 : 20} weight="bold" tintColor={listening ? "#FFFFFF" : t.selInk} />
      </Pressable>
    </View>
  );
}

function ChatTab({
  messages,
  input,
  onInputChange,
  onSend,
  onStop,
  isTyping,
  username,
  onContact,
  onQuickSuggestion,
  onCardConfirm,
  onCardCancel,
  onCardUndo,
  listening,
  micLevel,
  onMic,
  onVoiceMode,
  speakingId,
  onSpeak,
  scrollRef,
  inputRef,
  keyboardUp,
  fadesIn,
}: {
  messages: ChatMessage[];
  input: string;
  onInputChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  isTyping: boolean;
  username: string | null;
  onContact: () => void;
  onQuickSuggestion: (text: string) => void;
  onCardConfirm: (id: number) => void;
  onCardCancel: (id: number) => void;
  onCardUndo: (id: number) => void;
  listening: boolean;
  micLevel: SharedValue<number>;
  onMic: () => void;
  onVoiceMode: () => void;
  speakingId: number | null;
  onSpeak: (id: number, text: string) => void;
  scrollRef: React.RefObject<ScrollView | null>;
  inputRef: React.RefObject<TextInput | null>;
  keyboardUp: boolean;
  /** La pagina sta entrando in dissolvenza (cambio scheda). */
  fadesIn: boolean;
}) {
  const { tokens: t } = useTheme();
  const botBg = t.dark ? "rgba(255,255,255,0.08)" : softBg(t);
  const canSend = input.trim().length > 0;
  const purple = t.dark ? PURPLE_DARK : PURPLE_LIGHT;
  // Solo il messaggio di benvenuto: schermata d'apertura con le schede.
  const isEmpty = messages.length <= 1 && !isTyping;
  const last = messages[messages.length - 1];
  // ── L'isoletta in fondo ──
  const [islandH, setIslandH] = useState(ISLAND_MIN_H);
  // Il vetro nasce spento se montato mentre la pagina sfuma in entrata: in quel
  // caso lo si monta a dissolvenza finita.
  const [glassOn, setGlassOn] = useState(!fadesIn);
  useEffect(() => {
    if (glassOn) return;
    const timer = setTimeout(() => setGlassOn(true), 600);
    return () => clearTimeout(timer);
  }, [glassOn]);

  const followUps = !isEmpty && !isTyping && last && last.sender === "bot" && last.id !== 0 && !last.card && !last.note ? followUpsFor(messages) : [];

  return (
    <>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        // I messaggi scorrono sotto il vetro e in fondo si fermano sopra l'isoletta.
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: islandH + ISLAND_GAP + 12, gap: 10 }}
        scrollIndicatorInsets={{ bottom: islandH + ISLAND_GAP }}
        keyboardShouldPersistTaps="handled"
      >
        {isEmpty ? (
          <Animated.View entering={FadeIn.duration(220)} style={{ alignItems: "center", paddingTop: 20 }}>
            <AssistantMascot size={150} />
            <Text
              style={{
                fontFamily: FONT.black,
                fontSize: 25,
                letterSpacing: -0.5,
                lineHeight: 29,
                color: t.ink,
                textAlign: "center",
                marginTop: 8,
              }}
            >
              {username ? `Ciao ${username},` : "Ciao!"}
              {"\n"}come posso aiutarti?
            </Text>
            <Text style={{ fontFamily: FONT.semibold, fontSize: 13.5, lineHeight: 19, color: t.sub, textAlign: "center", marginTop: 8 }}>
              Dimmi cosa vuoi fare — «aggiungi latte e uova a Spesa» — oppure chiedimi come si usa Taskly.
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 22 }}>
              {QUICK_SUGGESTIONS.map((q) => (
                <Pressable
                  key={q.text}
                  onPress={() => onQuickSuggestion(q.text)}
                  style={{
                    width: "48%",
                    flexGrow: 1,
                    minHeight: 92,
                    borderRadius: 20,
                    padding: 12,
                    justifyContent: "space-between",
                    backgroundColor: softBg(t),
                  }}
                >
                  <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: q.color }}>
                    <SymbolView name={q.icon} size={16} weight="bold" tintColor="#FFFFFF" />
                  </View>
                  <Text style={{ fontFamily: FONT.extrabold, fontSize: 13.5, lineHeight: 17, color: t.ink }}>{q.text}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable onPress={onContact} hitSlop={8} style={{ marginTop: 16 }}>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 13.5, color: t.accent }}>Serve una persona? Contattaci</Text>
            </Pressable>
          </Animated.View>
        ) : (
          <>
            {messages.map((msg) => {
              const mine = msg.sender === "user";
              if (msg.note) {
                return (
                  <Animated.Text
                    key={msg.id}
                    entering={FadeIn.duration(200)}
                    style={{ alignSelf: "center", fontFamily: FONT.bold, fontSize: 12, color: t.sub }}
                  >
                    {msg.text}
                  </Animated.Text>
                );
              }
              return (
                <Animated.View
                  key={msg.id}
                  entering={FadeIn.duration(200)}
                  style={{
                    maxWidth: mine ? "82%" : "92%",
                    alignSelf: mine ? "flex-end" : "flex-start",
                    flexDirection: "row",
                    alignItems: "flex-end",
                    gap: 8,
                  }}
                >
                  {mine ? null : <AssistantMascot size={32} />}
                  <View style={{ flexShrink: 1 }}>
                    {mine ? (
                      <View
                        style={{
                          borderRadius: 20,
                          borderBottomRightRadius: 6,
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          backgroundColor: t.selBg,
                        }}
                      >
                        <Text style={{ fontFamily: FONT.bold, color: t.selInk, fontSize: 14.5, lineHeight: 20 }}>{msg.text}</Text>
                      </View>
                    ) : (
                      // Risposta a testo libero, senza fumetto: si legge meglio e pesa meno.
                      <View style={{ paddingTop: 3 }}>
                        {msg.text ? <Text style={{ fontFamily: FONT.semibold, color: t.ink, fontSize: 14.5, lineHeight: 21 }}>{msg.text}</Text> : null}
                        {msg.id !== 0 && msg.text ? (
                          <Pressable
                            onPress={() => onSpeak(msg.id, msg.text)}
                            hitSlop={10}
                            accessibilityLabel={speakingId === msg.id ? "Ferma la lettura" : "Leggi ad alta voce"}
                            style={{ alignSelf: "flex-start", marginTop: 6, flexDirection: "row", alignItems: "center", gap: 5 }}
                          >
                            <SymbolView
                              name={speakingId === msg.id ? "stop.circle.fill" : "speaker.wave.2.fill"}
                              size={15}
                              weight="semibold"
                              tintColor={speakingId === msg.id ? t.accent : t.sub}
                            />
                            {speakingId === msg.id ? (
                              <Text style={{ fontFamily: FONT.extrabold, fontSize: 12, color: t.accent }}>Ferma</Text>
                            ) : null}
                          </Pressable>
                        ) : null}
                      </View>
                    )}
                    {msg.card ? (
                      <AssistantActionCard
                        card={msg.card}
                        onConfirm={() => onCardConfirm(msg.id)}
                        onCancel={() => onCardCancel(msg.id)}
                        onUndo={() => onCardUndo(msg.id)}
                      />
                    ) : null}
                    {msg.time ? (
                      <Text
                        style={{
                          fontFamily: FONT.bold,
                          fontSize: 10.5,
                          color: t.sub,
                          marginTop: 3,
                          marginHorizontal: 6,
                          alignSelf: mine ? "flex-end" : "flex-start",
                        }}
                      >
                        {msg.time}
                      </Text>
                    ) : null}
                  </View>
                </Animated.View>
              );
            })}

            {isTyping && (
              <Animated.View
                entering={FadeIn.duration(150)}
                exiting={FadeOut.duration(150)}
                style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, alignSelf: "flex-start" }}
              >
                <AssistantMascot size={32} />
                <View
                  style={{
                    borderRadius: 20,
                    borderBottomLeftRadius: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    backgroundColor: botBg,
                  }}
                >
                  <TypingDots color={t.sub} />
                </View>
              </Animated.View>
            )}

            {/* Domande di approfondimento sotto l'ultima risposta. */}
            {followUps.length > 0 && (
              <Animated.View entering={FadeIn.duration(220)} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginLeft: 34 }}>
                {followUps.map((q) => (
                  <Pressable
                    key={q}
                    onPress={() => onQuickSuggestion(q)}
                    style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: "center", backgroundColor: purple.bg }}
                  >
                    <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: purple.fg }}>{q}</Text>
                  </Pressable>
                ))}
              </Animated.View>
            )}
          </>
        )}
      </ScrollView>

      <BottomFade height={islandH + ISLAND_GAP + 36} />

      {/* Composer: isoletta di vetro che segue la forma del telefono e cresce fino a 5 righe */}
      <View
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h === islandH) return;
          setIslandH(h);
          if (!isEmpty) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 30);
        }}
        style={{
          position: "absolute",
          left: ISLAND_GAP,
          right: ISLAND_GAP,
          bottom: ISLAND_GAP,
          minHeight: ISLAND_MIN_H,
          flexDirection: "row",
          // I tasti restano in basso mentre il campo si allunga.
          alignItems: "flex-end",
          paddingLeft: 24,
          paddingRight: 14,
          paddingVertical: 14,
          gap: 8,
        }}
      >
        {glassOn ? (
          <IslandGlassView
            maxRadius={ISLAND_RADIUS}
            screenGap={ISLAND_GAP}
            atScreenEdge={!keyboardUp}
            dark={t.dark}
            // Un filo di bianco: sullo sfondo scuro il vetro puro quasi spariva.
            tint={t.dark ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.35)"}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <TextInput
          ref={inputRef}
          value={input}
          onChangeText={onInputChange}
          placeholder={listening ? "Ti ascolto…" : "Scrivi un messaggio..."}
          placeholderTextColor={t.sub}
          onSubmitEditing={onSend}
          returnKeyType="send"
          multiline
          // Invio spedisce, come prima: non va a capo.
          submitBehavior="blurAndSubmit"
          style={{
            flex: 1,
            fontFamily: FONT.semibold,
            fontSize: 17,
            lineHeight: 23,
            color: t.ink,
            paddingTop: 14.5,
            paddingBottom: 14.5,
            minHeight: 52,
            maxHeight: 5 * 23 + 29,
          }}
        />
        {isTyping && !listening ? (
          <Animated.View key="stop" entering={ZoomIn.duration(180)}>
            <Pressable onPress={onStop} accessibilityLabel="Ferma la risposta" style={[COMPOSER_BUTTON, { backgroundColor: t.selBg }]}>
              <SymbolView name="stop.fill" size={17} weight="bold" tintColor={t.selInk} />
            </Pressable>
          </Animated.View>
        ) : canSend && !listening ? (
          <Animated.View key="send" entering={ZoomIn.duration(180)}>
            <Pressable onPress={onSend} accessibilityLabel="Invia" style={[COMPOSER_BUTTON, { backgroundColor: t.accent }]}>
              <SymbolView name="arrow.up" size={21} weight="bold" tintColor="#FFFFFF" />
            </Pressable>
          </Animated.View>
        ) : (
          <Animated.View key="mic" entering={ZoomIn.duration(180)} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {!listening ? (
              <Pressable
                onPress={onVoiceMode}
                accessibilityLabel="Parla con l'assistente"
                style={[COMPOSER_BUTTON, { backgroundColor: t.dark ? "rgba(255,255,255,0.1)" : "rgba(23,23,26,0.07)" }]}
              >
                <SymbolView name="waveform" size={21} weight="bold" tintColor={t.ink} />
              </Pressable>
            ) : null}
            <MicButton listening={listening} level={micLevel} onPress={onMic} />
          </Animated.View>
        )}
      </View>
    </>
  );
}

function ContactTab({
  requestType,
  onRequestTypeChange,
  subject,
  onSubjectChange,
  message,
  onMessageChange,
  onSend,
}: {
  requestType: RequestType;
  onRequestTypeChange: (t: RequestType) => void;
  subject: string;
  onSubjectChange: (v: string) => void;
  message: string;
  onMessageChange: (v: string) => void;
  onSend: () => void;
}) {
  const { tokens: t } = useTheme();
  const inputBg = softBg(t);
  const canSend = subject.trim().length > 0 && message.trim().length > 0;

  const label = (text: string) => (
    <Text style={{ fontFamily: FONT.extrabold, fontSize: 12, color: t.sub, letterSpacing: 0.3, marginTop: 4 }}>
      {text}
    </Text>
  );

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 10, gap: 10 }}
      keyboardShouldPersistTaps="handled"
    >
      {label("Di cosa si tratta?")}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(Object.keys(REQUEST_TYPE_LABEL) as RequestType[]).map((type) => {
          const active = requestType === type;
          const meta = REQUEST_TYPE_META[type];
          return (
            <Pressable
              key={type}
              onPress={() => onRequestTypeChange(type)}
              style={{
                flex: 1,
                borderRadius: 20,
                paddingVertical: 12,
                alignItems: "center",
                gap: 8,
                backgroundColor: inputBg,
                borderWidth: 2.5,
                borderColor: active ? t.ink : "transparent",
              }}
            >
              <View style={{ width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: meta.color }}>
                <SymbolView name={meta.icon} size={18} weight="semibold" tintColor="#FFFFFF" />
              </View>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 12.5, color: t.ink }} numberOfLines={1}>
                {meta.short}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {label("Oggetto")}
      <TextInput
        value={subject}
        onChangeText={onSubjectChange}
        placeholder="Oggetto del messaggio"
        placeholderTextColor={t.sub}
        style={{
          borderRadius: 18,
          paddingHorizontal: 16,
          paddingVertical: 12,
          backgroundColor: inputBg,
          color: t.ink,
          fontFamily: FONT.semibold,
          fontSize: 15,
        }}
      />

      {label("Messaggio")}
      <TextInput
        value={message}
        onChangeText={onMessageChange}
        placeholder="Descrivi la tua richiesta..."
        placeholderTextColor={t.sub}
        multiline
        numberOfLines={4}
        style={{
          borderRadius: 18,
          paddingHorizontal: 16,
          paddingVertical: 12,
          backgroundColor: inputBg,
          color: t.ink,
          fontFamily: FONT.semibold,
          fontSize: 15,
          minHeight: 100,
          textAlignVertical: "top",
        }}
      />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 4, marginTop: 2 }}>
        <SymbolView name="clock" size={14} weight="semibold" tintColor={t.sub} />
        <Text style={{ fontFamily: FONT.bold, fontSize: 12, color: t.sub }}>Rispondiamo di solito entro un giorno</Text>
      </View>

      <Pressable
        onPress={onSend}
        disabled={!canSend}
        style={{
          marginTop: 8,
          height: 50,
          borderRadius: 25,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: canSend ? t.selBg : inputBg,
        }}
      >
        <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: canSend ? t.selInk : t.sub }}>
          Invia messaggio
        </Text>
      </Pressable>
    </ScrollView>
  );
}
