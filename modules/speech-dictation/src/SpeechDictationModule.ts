import { NativeModule, requireNativeModule } from 'expo';

type Events = {
  /** Testo riconosciuto finora (parziale finché `isFinal` è false). */
  onResult: (e: { text: string; isFinal: boolean }) => void;
  /** Il riconoscimento è terminato (fine voluta, silenzio o errore). */
  onEnd: () => void;
  onError: (e: { message: string }) => void;
  /** Volume del microfono, 0–1, circa 15 volte al secondo. */
  onLevel: (e: { level: number }) => void;
  /** La voce ha finito di leggere (o è stata fermata). */
  onSpeakEnd: () => void;
};

declare class SpeechDictationModule extends NativeModule<Events> {
  /** Chiede i permessi di riconoscimento vocale e microfono; true se concessi. */
  requestPermissions(): Promise<boolean>;
  start(locale: string): void;
  stop(): void;
  cancel(): void;
  speak(text: string, locale: string): void;
  stopSpeaking(): void;
}

export default requireNativeModule<SpeechDictationModule>('SpeechDictation');
