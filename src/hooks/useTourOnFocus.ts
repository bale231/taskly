import { useIsFocused } from "@react-navigation/native";
import { useEffect, useRef } from "react";
import { useTour } from "../context/TourContext";
import { onLaunchDone } from "../services/launchGate";
import type { TourId } from "../tours/definitions";

/** Avvia la guida di una pagina la prima volta che diventa visibile (il
 * context ignora quelle già completate o se un'altra guida è in corso). */
export function useTourOnFocus(id: TourId, delay = 800) {
  const { startTour, rehydrated } = useTour();
  const focused = useIsFocused();
  const startRef = useRef(startTour);
  startRef.current = startTour;
  useEffect(() => {
    if (!focused || !rehydrated) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // All'apertura a freddo si aspetta la fine dell'animazione di avvio e
    // l'assestarsi della schermata, altrimenti si misura un layout provvisorio.
    const off = onLaunchDone(() => {
      timer = setTimeout(() => startRef.current(id), delay);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [focused, rehydrated, id, delay]);
}
