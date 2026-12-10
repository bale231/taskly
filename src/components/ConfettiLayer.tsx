import * as Haptics from "expo-haptics";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { onConfetti } from "../services/confettiBus";

const COLORS = ["#7FA2FF", "#B497FF", "#5FD08B", "#F0C45A", "#FF8A96", "#F2603A", "#FFFFFF"];
const PIECES = 90;
const DURATION = 2600;

type Piece = {
  fromLeft: boolean;
  vx: number; // px/s
  vy: number;
  spin: number; // giri totali
  flip: number; // velocità del "volteggio"
  w: number;
  h: number;
  color: string;
  delay: number;
  round: boolean;
};

function makePieces(): Piece[] {
  return Array.from({ length: PIECES }, (_, i) => {
    const fromLeft = i % 2 === 0;
    const angle = (Math.random() * 40 + 50) * (Math.PI / 180); // 50°–90° dal suolo
    const speed = 650 + Math.random() * 700;
    return {
      fromLeft,
      vx: Math.cos(angle) * speed * (fromLeft ? 1 : -1),
      vy: -Math.sin(angle) * speed,
      spin: (Math.random() - 0.5) * 6,
      flip: 2 + Math.random() * 5,
      w: 7 + Math.random() * 6,
      h: 10 + Math.random() * 8,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      delay: Math.random() * 160,
      round: Math.random() < 0.2,
    };
  });
}

function PieceView({ p, x0, y0 }: { p: Piece; x0: number; y0: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(p.delay, withTiming(1, { duration: DURATION, easing: Easing.linear }));
  }, [t, p.delay]);
  const style = useAnimatedStyle(() => {
    const s = (t.value * DURATION) / 1000; // secondi
    const g = 900; // gravità px/s²
    const drag = Math.exp(-1.1 * s); // la spinta orizzontale si smorza
    const x = x0 + (p.vx * (1 - drag)) / 1.1;
    const y = y0 + p.vy * s + 0.5 * g * s * s;
    return {
      opacity: t.value > 0 ? (t.value < 0.78 ? 1 : (1 - t.value) / 0.22) : 0,
      transform: [
        { translateX: x },
        { translateY: y },
        { rotateZ: `${p.spin * t.value * 360}deg` },
        { scaleY: Math.cos(s * p.flip * Math.PI) },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: 0,
          top: 0,
          width: p.w,
          height: p.h,
          borderRadius: p.round ? p.w / 2 : 2,
          backgroundColor: p.color,
        },
        style,
      ]}
    />
  );
}

function Burst({ id }: { id: number }) {
  const { width, height } = useWindowDimensions();
  const pieces = useMemo(makePieces, [id]);
  return (
    <>
      {pieces.map((p, i) => (
        <PieceView key={i} p={p} x0={p.fromLeft ? -10 : width + 10} y0={height * 0.9} />
      ))}
    </>
  );
}

/** Coriandoli a schermo intero: due cannoni dagli angoli in basso. Montato
 * una volta sola nella radice, sopra tutto; si innesca con emitConfetti(). */
export default function ConfettiLayer() {
  const [bursts, setBursts] = useState<number[]>([]);
  useEffect(
    () =>
      onConfetti(() => {
        const id = Date.now();
        setBursts((b) => [...b, id]);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setTimeout(() => setBursts((b) => b.filter((x) => x !== id)), DURATION + 400);
      }),
    []
  );
  if (bursts.length === 0) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 1001, elevation: 1001 }]}>
      {bursts.map((id) => (
        <Burst key={id} id={id} />
      ))}
    </View>
  );
}
