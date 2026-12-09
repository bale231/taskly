/**
 * Bus minimale per aprire l'assistente (chatbot/contatti) da fuori dal
 * componente che lo ospita: il pulsante sta nell'intestazione nativa delle
 * schermate, il pannello è montato una volta sola in alto nell'app.
 */
type Listener = () => void;
const listeners = new Set<Listener>();

export function openSupport(): void {
  listeners.forEach((l) => l());
}

export function onOpenSupport(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
