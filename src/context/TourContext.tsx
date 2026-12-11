import { kv } from "../services/kv";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { navigate } from "../navigation/navigationRef";
import { TOURS, type TourId } from "../tours/definitions";

const STORAGE_KEY = "tours:completed";

/** Rettangolo (in coordinate assolute schermo) dell'elemento attualmente
 * evidenziato dal tour attivo, misurato dal componente target stesso
 * tramite useTourTarget(). */
export interface TargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface TourContextType {
  /** True solo dopo aver letto lo stato persistito dei tour completati:
   * prima di questo, startTour() rifiuta ogni chiamata (per non far partire
   * un tour già completato in una sessione precedente). Un chiamante che
   * ha bisogno di ritentare startTour() non appena diventa possibile
   * (es. al mount di una schermata, prima che la rehydration sia pronta)
   * deve osservare questo flag invece di un setTimeout a tempo fisso. */
  rehydrated: boolean;
  /** Tour correntemente in corso, o null se nessuno. */
  activeTourId: TourId | null;
  /** Indice dello step corrente all'interno del tour attivo. */
  activeStepIndex: number;
  /** Rettangolo del target dello step corrente, riportato da useTourTarget(). */
  activeRect: TargetRect | null;
  /** Il target dello step corrente, per sapere quale targetId aspettarsi.
   * null anche per uno step "intro" senza targetId. */
  activeTargetId: string | null;
  /** Avvia un tour, solo se non è già stato completato/saltato in passato. */
  startTour: (id: TourId) => void;
  /** Rivede la guida di una pagina anche se già completata (menù ⋯). */
  restartTour: (id: TourId) => void;
  /** Passa allo step successivo, o chiude il tour se era l'ultimo. Se lo
   * step successivo richiede una navigazione, la esegue prima di mostrarlo. */
  nextStep: () => void;
  /** Torna allo step precedente (nessun effetto al primo step). */
  prevStep: () => void;
  /** Salta l'intero tour corrente, marcandolo come completato. */
  skipTour: () => void;
  /** Il componente target chiama questa per riportare la propria posizione
   * quando diventa il target attivo dello step corrente. */
  reportTargetRect: (targetId: string, rect: TargetRect | null) => void;
  /** Azzera tutti i tour completati/saltati, così ripartiranno al prossimo
   * evento utile (bottone "Azzera tutorial" in Profilo). */
  resetAllTours: () => Promise<void>;
  /** Segna tutte le guide come già viste: non ne apparirà più nessuna
   * (restano rivedibili a mano dal menù ⋯ di ogni pagina). */
  skipAllTours: () => void;
}

const TourContext = createContext<TourContextType | undefined>(undefined);

export const useTour = () => {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error("useTour must be used within TourProvider");
  return ctx;
};

export function TourProvider({ children }: { children: ReactNode }) {
  // Lettura sincrona dallo storage: lo stato dei tour è già noto al primo
  // render, quindi il tour di benvenuto non deve più aspettare una
  // "rehydration" asincrona prima di poter partire.
  const [completedTours, setCompletedTours] = useState<Set<TourId>>(
    () => new Set(kv.getJSON<TourId[]>(STORAGE_KEY) ?? [])
  );
  const rehydrated = true;
  const [activeTourId, setActiveTourId] = useState<TourId | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [activeRect, setActiveRect] = useState<TargetRect | null>(null);

  useEffect(() => {
    kv.setJSON(STORAGE_KEY, Array.from(completedTours));
  }, [completedTours]);

  const activeTargetId =
    activeTourId != null ? (TOURS[activeTourId].steps[activeStepIndex]?.targetId ?? null) : null;

  const startTour = useCallback(
    (id: TourId) => {
      if (!rehydrated) return;
      if (completedTours.has(id)) return;
      if (activeTourId != null) return; // Un tour alla volta.
      const firstStep = TOURS[id].steps[0];
      if (firstStep?.navigateTo) {
        navigate(firstStep.navigateTo.screen, firstStep.navigateTo.params as never);
      }
      setActiveTourId(id);
      setActiveStepIndex(0);
      setActiveRect(null);
    },
    [rehydrated, completedTours, activeTourId]
  );

  const restartTour = useCallback((id: TourId) => {
    setCompletedTours((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setActiveTourId(id);
    setActiveStepIndex(0);
    setActiveRect(null);
  }, []);

  const finishTour = useCallback((id: TourId) => {
    // Il tour di benvenuto copre già la guida della Home.
    setCompletedTours((prev) => (id === "welcome" ? new Set(prev).add(id).add("home") : new Set(prev).add(id)));
    setActiveTourId(null);
    setActiveStepIndex(0);
    setActiveRect(null);
  }, []);

  const nextStep = useCallback(() => {
    if (!activeTourId) return;
    const steps = TOURS[activeTourId].steps;
    const nextIndex = activeStepIndex + 1;
    if (nextIndex >= steps.length) {
      finishTour(activeTourId);
      return;
    }
    const step = steps[nextIndex];
    if (step.navigateTo) {
      navigate(step.navigateTo.screen, step.navigateTo.params as never);
    }
    setActiveStepIndex(nextIndex);
    setActiveRect(null);
  }, [activeTourId, activeStepIndex, finishTour]);

  const prevStep = useCallback(() => {
    if (!activeTourId || activeStepIndex === 0) return;
    setActiveStepIndex(activeStepIndex - 1);
    setActiveRect(null);
  }, [activeTourId, activeStepIndex]);

  const skipTour = useCallback(() => {
    if (!activeTourId) return;
    finishTour(activeTourId);
  }, [activeTourId, finishTour]);

  const reportTargetRect = useCallback(
    (targetId: string, rect: TargetRect | null) => {
      if (targetId !== activeTargetId) return;
      // Misure uguali (entro mezzo punto) non devono ridisegnare tutto.
      setActiveRect((prev) =>
        prev && rect &&
        Math.abs(prev.x - rect.x) < 0.5 &&
        Math.abs(prev.y - rect.y) < 0.5 &&
        Math.abs(prev.width - rect.width) < 0.5 &&
        Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : rect
      );
    },
    [activeTargetId]
  );

  const resetAllTours = useCallback(async () => {
    setCompletedTours(new Set());
    setActiveTourId(null);
    setActiveStepIndex(0);
    setActiveRect(null);
    kv.remove(STORAGE_KEY);
  }, []);

  const skipAllTours = useCallback(() => {
    setCompletedTours(new Set(Object.keys(TOURS) as TourId[]));
    setActiveTourId(null);
    setActiveStepIndex(0);
    setActiveRect(null);
  }, []);

  return (
    <TourContext.Provider
      value={{
        rehydrated,
        activeTourId,
        activeStepIndex,
        activeRect,
        activeTargetId,
        startTour,
        restartTour,
        nextStep,
        prevStep,
        skipTour,
        reportTargetRect,
        resetAllTours,
        skipAllTours,
      }}
    >
      {children}
    </TourContext.Provider>
  );
}
