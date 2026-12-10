import MaskedView from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  makeMutable,
  useAnimatedStyle,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../context/ThemeContext";

// Fascia = menù + safe area: sta SOTTO la barra; la parte alta è sfumata da
// una maschera, quindi nessun bordo netto del blur.
const BAR_ZONE = 52;
// Durata dell'animazione nativa di restringimento/riallargamento del menù.
const FADE_MS = 700;

/** 1 = menù esteso (sfumatura visibile), 0 = ristretto. Unico per tutta l'app:
 * la barra è una sola. Si aggiorna dal modulo nativo TabBarObserver, che legge
 * lo stato vero della barra Liquid Glass (iOS non lo espone a JS). */
const tabBarExpanded = makeMutable(1);
let started = false;

function ensureObserver() {
  if (started) return;
  started = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("../../modules/tab-bar-observer/src/TabBarObserverModule").default;
    mod.addListener("onMinimizedChange", ({ minimized }: { minimized: boolean }) => {
      tabBarExpanded.value = withTiming(minimized ? 0 : 1, { duration: FADE_MS, easing: Easing.inOut(Easing.cubic) });
    });
    mod.start();
  } catch {
    // modulo nativo non disponibile (es. Android): la sfumatura resta sempre accesa
  }
}

/**
 * Sfumatura sfocata, chiara ma decisa, dietro il menù a scheda quando è
 * esteso: evita che liste e card si intravedano dietro il vetro. Compare e
 * scompare insieme al menù. Va messa DENTRO ogni schermata (mai sopra tutta
 * l'app, altrimenti sfocherebbe anche la barra e le toglierebbe il Liquid Glass).
 *
 * Un solo blur, sfumato in alto da una maschera (niente linee di separazione).
 * La dissolvenza anima la maschera, non il blur: un antenato con opacità
 * animata spegne l'effetto di UIVisualEffectView di colpo.
 */
export default function TabBarFade() {
  ensureObserver();
  const insets = useSafeAreaInsets();
  const { tokens: t } = useTheme();
  const height = insets.bottom + BAR_ZONE;
  const maskOpacity = useAnimatedStyle(() => ({ opacity: tabBarExpanded.value }));

  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height }}>
      <MaskedView
        style={StyleSheet.absoluteFill}
        maskElement={
          <Animated.View style={[StyleSheet.absoluteFill, maskOpacity]}>
            <LinearGradient
              colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.85)", "rgba(0,0,0,1)"]}
              locations={[0, 0.4, 0.75]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        }
      >
        <BlurView intensity={100} tint={t.dark ? "systemThinMaterialDark" : "systemThinMaterialLight"} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={[`${t.bg}00`, `${t.bg}66`]} style={StyleSheet.absoluteFill} />
      </MaskedView>
    </View>
  );
}
