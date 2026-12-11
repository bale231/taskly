import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { FONT } from "../design/tokens";
import AssistantActionCard, { type ActionCardState } from "./AssistantActionCard";

export type VoicePhase = "listening" | "thinking" | "speaking";

const LABEL: Record<VoicePhase, string> = {
  listening: "Ti ascolto",
  thinking: "Ci penso…",
  speaking: "Rispondo",
};
const PHASE_CODE: Record<VoicePhase, number> = { listening: 0, thinking: 1, speaking: 2 };
const ORB = 184;

const BLOBS = [
  { id: "v", color: "#7C5CFF", speed: 1.0, phase: 0.0, orbit: 1.0, scale: 1.05 },
  { id: "b", color: "#2F7BFF", speed: -0.8, phase: 2.1, orbit: 1.15, scale: 1.0 },
  { id: "p", color: "#FF5CC8", speed: 1.3, phase: 4.0, orbit: 0.9, scale: 0.9 },
  { id: "c", color: "#3FE0FF", speed: -1.1, phase: 5.3, orbit: 1.05, scale: 0.8 },
];

/** Macchia di colore morbida (gradiente radiale che sfuma a zero). */
function Soft({ id, color, size, opacity = 1 }: { id: string; color: string; size: number; opacity?: number }) {
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={`url(#${id})`} />
    </Svg>
  );
}

/** Una macchia della nebulosa: orbita e si gonfia con l'energia della voce. */
function Blob({
  cfg,
  drive,
  energy,
  clock,
}: {
  cfg: (typeof BLOBS)[number];
  drive: SharedValue<number>;
  energy: SharedValue<number>;
  clock: SharedValue<number>;
}) {
  const size = ORB * 0.95;
  const style = useAnimatedStyle(() => {
    const a = drive.value * cfg.speed + cfg.phase;
    const r = ORB * (0.09 + 0.24 * energy.value) * cfg.orbit;
    const s = cfg.scale * (0.78 + 0.6 * energy.value) * (1 + 0.07 * Math.sin(clock.value / 900 + cfg.phase));
    return { transform: [{ translateX: Math.cos(a) * r }, { translateY: Math.sin(a * 1.3) * r }, { scale: s }] };
  });
  return (
    <Animated.View style={[{ position: "absolute", left: (ORB - size) / 2, top: (ORB - size) / 2, width: size, height: size }, style]}>
      <Soft id={`blob-${cfg.id}`} color={cfg.color} size={size} />
    </Animated.View>
  );
}

/**
 * Nebulosa dell'assistente (stile Siri): colori fluidi dentro una sfera di
 * vetro. `energy` (0..1) la fa muovere: mentre parli segue la tua voce,
 * mentre l'assistente risponde pulsa a ritmo di parlato.
 */
function Nebula({ drive, energy, clock }: { drive: SharedValue<number>; energy: SharedValue<number>; clock: SharedValue<number> }) {
  const glow = useAnimatedStyle(() => ({
    opacity: 0.45 + 0.55 * energy.value,
    transform: [{ scale: 0.95 + 0.3 * energy.value }],
  }));
  const body = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.03 * Math.sin(clock.value / 650) + 0.09 * energy.value }],
  }));
  const glowSize = ORB * 2.1;
  return (
    <View style={{ width: ORB, height: ORB, alignItems: "center", justifyContent: "center" }}>
      <Animated.View pointerEvents="none" style={[{ position: "absolute", width: glowSize, height: glowSize }, glow]}>
        <Soft id="glow" color="#7C5CFF" size={glowSize} opacity={0.55} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", top: ORB + 14, width: ORB * 0.66, height: 18 }, glow]}
      >
        <Svg width={ORB * 0.66} height={18}>
          <Defs>
            <RadialGradient id="floor" cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#7C5CFF" stopOpacity={0.5} />
              <Stop offset="1" stopColor="#7C5CFF" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={ORB * 0.66} height={18} fill="url(#floor)" />
        </Svg>
      </Animated.View>
      <Animated.View style={[{ width: ORB, height: ORB, borderRadius: ORB / 2, overflow: "hidden", backgroundColor: "#150F33" }, body]}>
        {BLOBS.map((cfg) => (
          <Blob key={cfg.id} cfg={cfg} drive={drive} energy={energy} clock={clock} />
        ))}
        {/* Volume della sfera: bordo che scurisce, luce di rimbalzo in basso e
            riflesso morbido in alto a sinistra. Niente linee di contorno. */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width={ORB} height={ORB}>
            <Defs>
              <RadialGradient id="edge" gradientUnits="userSpaceOnUse" cx={ORB / 2} cy={ORB / 2} r={ORB * 0.707}>
                <Stop offset="0.52" stopColor="#080519" stopOpacity={0} />
                <Stop offset="1" stopColor="#080519" stopOpacity={0.6} />
              </RadialGradient>
              <RadialGradient id="bounce" gradientUnits="userSpaceOnUse" cx={ORB * 0.62} cy={ORB * 1.05} r={ORB * 0.58}>
                <Stop offset="0" stopColor="#6EBEFF" stopOpacity={0.38} />
                <Stop offset="1" stopColor="#6EBEFF" stopOpacity={0} />
              </RadialGradient>
              <RadialGradient id="spec" gradientUnits="userSpaceOnUse" cx={ORB * 0.32} cy={ORB * 0.24} r={ORB * 0.33}>
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.5} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width={ORB} height={ORB} fill="url(#edge)" />
            <Rect width={ORB} height={ORB} fill="url(#bounce)" />
            <Rect width={ORB} height={ORB} fill="url(#spec)" />
          </Svg>
        </View>
      </Animated.View>
    </View>
  );
}

/**
 * Conversazione a voce, a tutto schermo: la sfera ascolta (si gonfia con la
 * tua voce), pensa (gira) e parla (pulsa). Mani libere: finita la risposta
 * riprende ad ascoltare da sola.
 */
export default function AssistantVoiceMode({
  phase,
  caption,
  level,
  outLevel,
  card,
  onClose,
  onOrbPress,
  onConfirm,
  onCancelCard,
  onUndo,
}: {
  phase: VoicePhase;
  caption: string;
  level: SharedValue<number>;
  /** Volume reale della voce dell'assistente (Gemini Live); se manca, il ritmo del parlato è simulato. */
  outLevel?: SharedValue<number>;
  card?: ActionCardState;
  onClose: () => void;
  onOrbPress: () => void;
  onConfirm: () => void;
  onCancelCard: () => void;
  onUndo: () => void;
}) {
  const insets = useSafeAreaInsets();
  const clock = useSharedValue(0);
  const drive = useSharedValue(0);
  const energy = useSharedValue(0.2);
  const phaseCode = useSharedValue(PHASE_CODE[phase]);
  useEffect(() => {
    phaseCode.value = PHASE_CODE[phase];
  }, [phase, phaseCode]);

  useFrameCallback((info) => {
    "worklet";
    const t = info.timeSinceFirstFrame ?? 0;
    const dt = Math.min(64, info.timeSincePreviousFrame ?? 16);
    clock.value = t;
    let target: number;
    if (phaseCode.value === 0) target = Math.min(1, level.value * 1.05);
    else if (phaseCode.value === 1) target = 0.3 + 0.08 * Math.sin(t / 300);
    else if (outLevel) target = Math.min(1, outLevel.value * 1.1);
    else target = 0.15 + 0.7 * Math.abs(Math.sin(t / 135)) * (0.5 + 0.5 * Math.sin(t / 700));
    // sale in fretta, scende piano: segue la voce senza scattare
    energy.value += (target - energy.value) * (target > energy.value ? 0.35 : 0.1);
    // la fase del moto si accumula: cambiare velocità non fa mai scattare le macchie
    drive.value += dt * (0.0007 + energy.value * 0.0045 + (phaseCode.value === 1 ? 0.0022 : 0));
  });

  return (
    <Animated.View
      entering={FadeIn.duration(260)}
      exiting={FadeOut.duration(220)}
      style={[StyleSheet.absoluteFill, { zIndex: 20, backgroundColor: "#0E0E10" }]}
    >
      <LinearGradient colors={["#33275f", "#17132c", "#0E0E10"]} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />

      <View style={{ flex: 1, alignItems: "center", paddingTop: insets.top + 56, paddingBottom: insets.bottom + 20 }}>
        <Animated.Text
          key={phase}
          entering={FadeInDown.duration(220)}
          style={{ fontFamily: FONT.black, fontSize: 12, letterSpacing: 1.4, textTransform: "uppercase", color: "rgba(255,255,255,0.6)" }}
        >
          {LABEL[phase]}
        </Animated.Text>

        <Animated.View entering={ZoomIn.duration(380)} style={{ marginTop: 40, marginBottom: 44, width: ORB, height: ORB, alignItems: "center", justifyContent: "center" }}>
          <Pressable onPress={onOrbPress} accessibilityLabel={phase === "speaking" ? "Interrompi" : "Sfera dell'assistente"}>
            <Nebula drive={drive} energy={energy} clock={clock} />
          </Pressable>
        </Animated.View>

        <View style={{ flex: 1, width: "100%", paddingHorizontal: 28, alignItems: "center" }}>
          <Animated.Text
            key={`${phase}-${phase === "speaking" ? "r" : "q"}`}
            entering={FadeIn.duration(240)}
            numberOfLines={phase === "speaking" ? 7 : 4}
            style={{
              fontFamily: phase === "speaking" ? FONT.semibold : FONT.extrabold,
              fontSize: phase === "speaking" ? 17 : 21,
              lineHeight: phase === "speaking" ? 24 : 28,
              letterSpacing: -0.2,
              textAlign: "center",
              color: phase === "speaking" ? "rgba(255,255,255,0.92)" : "#FFFFFF",
              opacity: caption ? 1 : 0.4,
            }}
          >
            {caption || (phase === "listening" ? "Dimmi cosa vuoi fare…" : "")}
          </Animated.Text>

          {card ? (
            <View style={{ width: "100%", maxWidth: 360, marginTop: 14 }}>
              <AssistantActionCard card={card} onConfirm={onConfirm} onCancel={onCancelCard} onUndo={onUndo} />
            </View>
          ) : null}
        </View>

        <Text style={{ fontFamily: FONT.bold, fontSize: 12, color: "rgba(255,255,255,0.45)", marginBottom: 14, height: 16 }}>
          {phase === "speaking" ? "Tocca la sfera per interromperlo" : ""}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 26 }}>
          <Pressable
            onPress={onClose}
            accessibilityLabel="Torna alla chat"
            style={{ width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" }}
          >
            <SymbolView name="keyboard" size={22} weight="semibold" tintColor="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={onClose}
            accessibilityLabel="Termina"
            style={{ width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center", backgroundColor: "#E5484D" }}
          >
            <SymbolView name="xmark" size={26} weight="bold" tintColor="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}
