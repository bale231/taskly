/** Bus minimale: chiunque può chiedere una "botta" di coriandoli a schermo
 * intero; li disegna il ConfettiLayer montato una volta sola nella radice. */
type Listener = () => void;
const listeners = new Set<Listener>();

export function emitConfetti(): void {
  listeners.forEach((l) => l());
}

export function onConfetti(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
