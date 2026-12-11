/**
 * Bus minimale per azioni di interfaccia chieste da componenti globali
 * (es. il tour, montato fuori dalle schermate) a una schermata specifica.
 */
export type UiEvent = "newList" | "dataChanged";

type Listener = (event: UiEvent) => void;
const listeners = new Set<Listener>();

export function emitUi(event: UiEvent): void {
  listeners.forEach((l) => l(event));
}

export function onUi(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
