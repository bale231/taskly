import "./global.css";

import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { proactiveTokenRefresh } from "./src/api/auth";
import AnimatedAlert from "./src/components/AnimatedAlert";
import NotificationPopup from "./src/components/NotificationPopup";
import SupportWidget from "./src/components/SupportWidget";
import TourOverlay from "./src/components/TourOverlay";
import { AlertProvider, useAlert } from "./src/context/AlertContext";
import { NetworkProvider } from "./src/context/NetworkContext";
import { NotificationProvider } from "./src/context/NotificationContext";
import { ThemeProvider } from "./src/context/ThemeContext";
import { TourProvider } from "./src/context/TourContext";
import RootNavigator from "./src/navigation/RootNavigator";
import { prefetchAll } from "./src/services/prefetch";
import { isMigrated, migrateFromAsyncStorage } from "./src/services/kv";
import { clearSessionTokensIfNeeded } from "./src/services/storage";

// Lo splash NATIVO resta visibile finché la prima schermata vera non è
// montata (lo nasconde RootNavigator in onReady): niente schermata
// intermedia, niente animazione da attendere.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 180 });

export default function App() {
  // Avvio senza attese: i token, il tema e le cache si leggono in modo
  // sincrono, quindi si può decidere subito quale schermata mostrare e
  // renderizzarla già piena. L'unica eccezione è il PRIMO avvio dopo
  // l'aggiornamento, che copia una volta sola i dati della versione
  // precedente (vedi kv.ts) — dal secondo in poi `isMigrated()` è già true.
  const [ready, setReady] = useState(() => {
    if (!isMigrated()) return false;
    // Scarta i token di una sessione non persistente ("Rimani loggato"
    // spento) PRIMA che qualcuno li legga per scegliere la rotta iniziale.
    clearSessionTokensIfNeeded();
    return true;
  });

  useEffect(() => {
    if (ready) return;
    migrateFromAsyncStorage().then(() => {
      clearSessionTokensIfNeeded();
      setReady(true);
    });
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    // Tutto ciò che richiede la rete parte DOPO, in background, senza che
    // l'utente aspetti: refresh proattivo del token e poi prefetch di liste,
    // categorie, amici e notifiche per tenere le cache aggiornate.
    proactiveTokenRefresh()
      .catch(() => {})
      .finally(() => {
        prefetchAll().catch(() => {});
      });
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <NetworkProvider>
          <ThemeProvider>
            <NotificationProvider>
              <AlertProvider>
                <TourProvider>
                  <BottomSheetModalProvider>
                    <StatusBar style="auto" />
                    <RootNavigator />
                    <NotificationPopup />
                    <SupportWidget />
                    <GlobalAlert />
                    <TourOverlay />
                  </BottomSheetModalProvider>
                </TourProvider>
              </AlertProvider>
            </NotificationProvider>
          </ThemeProvider>
        </NetworkProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function GlobalAlert() {
  const { alert, hideAlert, hasOpenModal } = useAlert();
  // Mentre una BubbleModal è aperta, è lei stessa a renderizzare l'alert al
  // suo interno (sopra il proprio blur): questo toast globale deve restare
  // muto, altrimenti l'alert comparirebbe anche qui, sotto quella finestra
  // nativa e quindi invisibile ma comunque montato/animato in parallelo.
  if (hasOpenModal()) return null;
  return <AnimatedAlert alert={alert} onClose={hideAlert} />;
}
