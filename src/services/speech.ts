/**
 * Voce dell'assistente: dettatura (testo in tempo reale mentre parli) e
 * lettura ad alta voce delle risposte. Usa il modulo nativo SpeechDictation
 * (riconoscimento e sintesi vocale di iOS).
 */
import { Alert, Linking } from "react-native";
import SpeechModule from "../../modules/speech-dictation/src/SpeechDictationModule";

const LOCALE = "it-IT";

export async function ensureSpeechPermission(): Promise<boolean> {
  try {
    const ok = await SpeechModule.requestPermissions();
    if (!ok) {
      Alert.alert(
        "Serve il permesso",
        "Per parlare con l'assistente Taskly ha bisogno del microfono e del riconoscimento vocale. Puoi attivarli dalle Impostazioni.",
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

export interface DictationHandlers {
  onText: (text: string, isFinal: boolean) => void;
  onLevel: (level: number) => void;
  onEnd: () => void;
}

/** Avvia la dettatura. Ritorna la funzione che stacca i listener (da chiamare a fine). */
export function startDictation(h: DictationHandlers): () => void {
  const subs = [
    SpeechModule.addListener("onResult", (e) => h.onText(e.text, e.isFinal)),
    SpeechModule.addListener("onLevel", (e) => h.onLevel(e.level)),
    SpeechModule.addListener("onEnd", () => h.onEnd()),
    SpeechModule.addListener("onError", (e) =>
      Alert.alert("Dettatura non disponibile", e.message || "Non riesco ad usare il microfono.")
    ),
  ];
  SpeechModule.start(LOCALE);
  return () => subs.forEach((s) => s.remove());
}

/** Smette di ascoltare e lascia arrivare il testo finale. */
export const stopDictation = () => SpeechModule.stop();
/** Interrompe subito, senza aspettare il testo finale. */
export const cancelDictation = () => SpeechModule.cancel();

/** Toglie ciò che suonerebbe male letto ad alta voce (emoji, markdown). */
function speakable(text: string): string {
  return text
    .replace(/[*_`#>]/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function speak(text: string, onEnd: () => void): () => void {
  const sub = SpeechModule.addListener("onSpeakEnd", () => {
    sub.remove();
    onEnd();
  });
  SpeechModule.speak(speakable(text), LOCALE);
  return () => sub.remove();
}

export const stopSpeaking = () => SpeechModule.stopSpeaking();
