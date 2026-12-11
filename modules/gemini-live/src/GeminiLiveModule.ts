import { NativeModule, requireNativeModule } from 'expo';

type Events = {
  /** Il server ha accettato la configurazione: microfono acceso, si può parlare. */
  onReady: () => void;
  /** Trascrizione (a pezzi) di ciò che dice l'utente. */
  onInputText: (e: { text: string }) => void;
  /** Trascrizione (a pezzi) di ciò che dice l'assistente. */
  onOutputText: (e: { text: string }) => void;
  /** Il modello chiede degli strumenti: `calls` è il JSON dell'array functionCalls. */
  onToolCall: (e: { calls: string }) => void;
  /** Il modello ha finito il suo turno. */
  onTurnComplete: () => void;
  /** L'utente ha parlato sopra l'assistente: l'audio in coda è stato scartato. */
  onInterrupted: () => void;
  /** true quando sta uscendo audio dall'assistente. */
  onSpeaking: (e: { speaking: boolean }) => void;
  /** Volume del microfono, 0–1. */
  onLevel: (e: { level: number }) => void;
  /** Volume della voce dell'assistente, 0–1. */
  onOutLevel: (e: { level: number }) => void;
  /** Il server annuncia che chiuderà a breve la connessione. */
  onGoAway: () => void;
  /** Connessione chiusa (code/reason dal server, o -1 per errori di rete). */
  onClosed: (e: { code: number; reason: string }) => void;
};

declare class GeminiLiveModule extends NativeModule<Events> {
  requestMicrophone(): Promise<boolean>;
  /** Apre il WebSocket, manda `setupJson` e, a setup completato, avvia audio. `listen` false = solo riproduzione (anteprima voce). */
  start(url: string, setupJson: string, listen: boolean): void;
  /** Invia un messaggio JSON già pronto (es. toolResponse). */
  sendJSON(json: string): void;
  /** Zittisce subito l'assistente (tocco sulla sfera). */
  interrupt(): void;
  stop(): void;
}

export default requireNativeModule<GeminiLiveModule>('GeminiLive');
