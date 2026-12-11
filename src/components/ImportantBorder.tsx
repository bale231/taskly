import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";
import { justToggledImportant } from "../services/importantOverrides";

export const IMPORTANT_COLOR = "#F2603A";

/** Durata di un battito completo (sale e scende). */
const PULSE_MS = 2200;

/** Fase del battito dall'orologio assoluto: tutti i bordi battono insieme e un
 * bordo appena montato (rientro in schermata, lista ricaricata) parte già a
 * metà del battito invece di ripartire da spento come se fosse appena applicato. */
function breathNow(): number {
  "worklet";
  return 0.5 - 0.5 * Math.cos(((Date.now() % PULSE_MS) / PULSE_MS) * 2 * Math.PI);
}

/**
 * Bordo "importante": un battito leggero e continuo — il filo corallo e un
 * alone morbido si accendono e si spengono piano, con un velo di luce sulla
 * superficie. Disegnato sopra la card (pointerEvents none).
 */
export default function ImportantBorder({
  radius = 22,
  dark,
  active = true,
}: {
  radius?: number;
  dark: boolean;
  /** false → sfuma e poi si smonta; true → compare sfumando. */
  active?: boolean;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [mounted, setMounted] = useState(active);
  const fade = useSharedValue(active ? 1 : 0);
  const first = useRef(true);
  useEffect(() => {
    // Primo render: nessuna animazione (il bordo è già "lì", come se non se
    // ne fosse mai andato). Poi: sfuma solo se è stato l'utente a premire;
    // un dato che arriva in ritardo dalla rete non deve far lampeggiare nulla.
    const isFirst = first.current;
    first.current = false;
    if (isFirst) return;
    const byUser = justToggledImportant();
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (active) {
      setMounted(true);
      fade.value = withTiming(1, { duration: byUser ? 520 : 240, easing: Easing.out(Easing.cubic) });
    } else {
      const start = () => {
        fade.value = withTiming(0, { duration: 420, easing: Easing.inOut(Easing.quad) }, (done) => {
          if (done) runOnJS(setMounted)(false);
        });
      };
      // Se non l'ha deciso l'utente, aspetta un attimo: se il dato torna
      // "importante" subito dopo (risposta vecchia, poi quella giusta)
      // l'opacità non è mai scesa e non si vede alcun battito.
      if (byUser) start();
      else timer = setTimeout(start, 900);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [active, fade]);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
  const breath = useSharedValue(breathNow());

  // Orologio a fotogrammi: il battito è calcolato dal tempo, quindi non
  // finisce mai (niente ripetizioni che si possono fermare o saltare). Gira
  // solo mentre il bordo è davvero montato: nelle liste da 100+ ToDo quasi
  // tutte le righe non sono importanti.
  const clock = useFrameCallback(() => {
    "worklet";
    breath.value = breathNow();
  }, false);
  useEffect(() => {
    clock.setActive(mounted);
    return () => clock.setActive(false);
  }, [mounted, clock]);

  const w = size?.w ?? 0;
  const h = size?.h ?? 0;
  const inset = 2;
  const rw = Math.max(0, w - inset * 2);
  const rh = Math.max(0, h - inset * 2);
  const r = Math.max(0, radius - inset);

  // Solo opacità di View: si aggiorna sul thread nativo senza ricostruire nulla
  // (le animatedProps dell'SVG a ogni fotogramma rallentavano tutta l'app).
  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.4 + breath.value * 0.55 }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: breath.value * 0.28 }));
  const tintStyle = useAnimatedStyle(() => ({ opacity: 0.55 + breath.value * 0.45 }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s && Math.abs(s.w - width) < 0.5 && Math.abs(s.h - height) < 0.5 ? s : { w: width, h: height }));
  };

  if (!mounted) return null;

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, fadeStyle]} onLayout={onLayout}>
      {/* tinta corallo: sfuma insieme al bordo */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius, backgroundColor: IMPORTANT_COLOR + (dark ? "36" : "26") },
          tintStyle,
        ]}
      />
      {/* velo lucido sulla superficie */}
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden" }]}>
        <LinearGradient
          colors={[dark ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.45)", "rgba(255,255,255,0)"]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.6, y: 0.75 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
      {size ? (
        <>
          {/* alone che pulsa */}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, glowStyle]}>
            <Svg width={w} height={h}>
              <Rect x={inset} y={inset} width={rw} height={rh} rx={r} ry={r} fill="none" stroke={dark ? "#FF9A7A" : "#FF8A66"} strokeWidth={9} />
            </Svg>
          </Animated.View>
          {/* filo corallo che pulsa */}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, ringStyle]}>
            <Svg width={w} height={h}>
              <Rect x={inset} y={inset} width={rw} height={rh} rx={r} ry={r} fill="none" stroke={IMPORTANT_COLOR} strokeWidth={2.4} />
            </Svg>
          </Animated.View>
        </>
      ) : null}
    </Animated.View>
  );
}
