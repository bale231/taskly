import { useEffect } from "react";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path, Rect } from "react-native-svg";
import { IMPORTANT_COLOR } from "./ImportantBorder";

const AnimatedPath = Animated.createAnimatedComponent(Path);

const SEGMENTS = 14;
const CYCLE_MS = 2600;

/**
 * Bandiera "importante": l'asta resta ferma, solo il telo ondeggia come mosso
 * dal vento (onde lunghe, più movimento verso il lembo libero). Con "Riduci
 * movimento" attivo resta ferma.
 */
export default function WavingFlag({ size = 16, color = IMPORTANT_COLOR }: { size?: number; color?: string }) {
  const reduce = useReducedMotion();
  const t = useSharedValue(reduce ? 0.1 : 0);
  useEffect(() => {
    if (reduce) return;
    t.value = withRepeat(withTiming(1, { duration: CYCLE_MS, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(t);
  }, [t, reduce]);

  const props = useAnimatedProps(() => {
    let top = "";
    let bottom = "";
    for (let i = 0; i <= SEGMENTS; i++) {
      const u = i / SEGMENTS;
      const x = 6 + 15 * u;
      const w = 1.5 * u * Math.sin(u * 5.2 - t.value * Math.PI * 2);
      top += (i === 0 ? "M" : " L") + x.toFixed(2) + "," + (3 + w).toFixed(2);
      bottom = " L" + x.toFixed(2) + "," + (12 + w).toFixed(2) + bottom;
    }
    return { d: top + bottom + "Z" };
  });

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={4} y={2} width={2} height={21} rx={1} fill={color} />
      <AnimatedPath animatedProps={props} fill={color} />
    </Svg>
  );
}
