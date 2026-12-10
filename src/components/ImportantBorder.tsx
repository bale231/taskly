import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Rect } from "react-native-svg";
import { justToggledImportant } from "../services/importantOverrides";

const AnimatedRect = Animated.createAnimatedComponent(Rect);

export const IMPORTANT_COLOR = "#F2603A";

const LAYERS = 9; // strati sovrapposti: la luce è più forte al centro e sfuma ai lati
const TURN_MS = 3600;

/** Un arco di luce: LAYERS tratti traslucidi concentrici (lunghezze crescenti,
 * stesso centro). Sommandosi danno un riflesso morbido, senza estremità nette. */
function Arc({
  turn,
  x,
  y,
  w,
  h,
  r,
  perimeter,
  arc,
  strokeWidth,
  color,
  layerOpacity,
}: {
  turn: SharedValue<number>;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  perimeter: number;
  arc: number;
  strokeWidth: number;
  color: string;
  layerOpacity: number;
}) {
  return (
    <>
      {Array.from({ length: LAYERS }, (_, k) => {
        const len = arc * ((k + 1) / LAYERS);
        return (
          <ArcLayer
            key={k}
            turn={turn}
            x={x}
            y={y}
            w={w}
            h={h}
            r={r}
            perimeter={perimeter}
            len={len}
            arc={arc}
            strokeWidth={strokeWidth}
            color={color}
            opacity={layerOpacity}
          />
        );
      })}
    </>
  );
}

function ArcLayer({
  turn,
  x,
  y,
  w,
  h,
  r,
  perimeter,
  len,
  arc,
  strokeWidth,
  color,
  opacity,
}: {
  turn: SharedValue<number>;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  perimeter: number;
  len: number;
  arc: number;
  strokeWidth: number;
  color: string;
  opacity: number;
}) {
  const props = useAnimatedProps(() => ({
    // tutti gli strati condividono il centro: inizio = centro - len/2
    strokeDashoffset: -(turn.value * perimeter + arc / 2 - len / 2),
  }));
  return (
    <AnimatedRect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={r}
      ry={r}
      fill="none"
      stroke={color}
      strokeOpacity={opacity}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeDasharray={[len, perimeter - len]}
      animatedProps={props}
    />
  );
}

/**
 * Bordo "importante": un riflesso lucido e morbido che gira di continuo lungo
 * il perimetro, un filo corallo che respira e un velo di luce sulla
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
  const turn = useSharedValue(0);
  const breath = useSharedValue(0);

  // Le animazioni infinite girano solo mentre il bordo è davvero montato:
  // nelle liste da 100+ ToDo quasi tutte le righe non sono importanti e non
  // devono tenere due animazioni attive sul thread UI ciascuna.
  useEffect(() => {
    if (!mounted) return;
    turn.value = withRepeat(withTiming(1, { duration: TURN_MS, easing: Easing.linear }), -1, false);
    breath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
    );
    return () => {
      cancelAnimation(turn);
      cancelAnimation(breath);
    };
  }, [mounted, turn, breath]);

  const w = size?.w ?? 0;
  const h = size?.h ?? 0;
  const inset = 2;
  const rw = Math.max(0, w - inset * 2);
  const rh = Math.max(0, h - inset * 2);
  const r = Math.max(0, radius - inset);
  const perimeter = 2 * (rw + rh - 4 * r) + 2 * Math.PI * r || 1;
  const arc = perimeter * 0.3;

  const ringProps = useAnimatedProps(() => ({ strokeOpacity: 0.45 + breath.value * 0.45 }));

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (s && Math.abs(s.w - width) < 0.5 && Math.abs(s.h - height) < 0.5 ? s : { w: width, h: height }));
  };

  if (!mounted) return null;

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, fadeStyle]} onLayout={onLayout}>
      {/* tinta corallo: sfuma insieme al bordo */}
      <View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius, backgroundColor: IMPORTANT_COLOR + (dark ? "36" : "26") },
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
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
          {/* filo corallo che respira */}
          <AnimatedRect
            x={inset}
            y={inset}
            width={rw}
            height={rh}
            rx={r}
            ry={r}
            fill="none"
            stroke={IMPORTANT_COLOR}
            strokeWidth={2.4}
            animatedProps={ringProps}
          />
          {/* bagliore ampio */}
          <Arc
            turn={turn}
            x={inset}
            y={inset}
            w={rw}
            h={rh}
            r={r}
            perimeter={perimeter}
            arc={arc}
            strokeWidth={8}
            color={dark ? "#FF9A7A" : "#FF8A66"}
            layerOpacity={0.05}
          />
          {/* riflesso lucido */}
          <Arc
            turn={turn}
            x={inset}
            y={inset}
            w={rw}
            h={rh}
            r={r}
            perimeter={perimeter}
            arc={arc * 0.8}
            strokeWidth={2.8}
            color="#FFFFFF"
            layerOpacity={0.2}
          />
        </Svg>
      ) : null}
    </Animated.View>
  );
}
