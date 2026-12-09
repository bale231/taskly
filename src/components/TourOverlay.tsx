import { BlurView } from "expo-blur";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Mask, Rect, Svg } from "react-native-svg";
import { useTheme } from "../context/ThemeContext";
import { useTour, type TargetRect } from "../context/TourContext";
import { FONT, LIGHT } from "../design/tokens";
import { emitUi } from "../services/uiBus";
import { TOURS, type FixedRect } from "../tours/definitions";
import GlassSurface from "./GlassSurface";

// ───────────────────────────────────────────────────────────────────────────
// STIME DA VERIFICARE SUL DISPOSITIVO.
// I pulsanti dell'intestazione nativa e la tab bar sono elementi di sistema:
// non si possono misurare con un ref, quindi la loro posizione è calcolata da
// queste costanti (iOS 26: pulsanti 44pt a destra, barra schede flottante).
// Se il buco non combacia con il pulsante, si aggiustano solo qui.
// ───────────────────────────────────────────────────────────────────────────
const HEADER_ITEM = 44;
const HEADER_GAP = 10.7;
const HEADER_MARGIN_RIGHT = 16;
/** Centro verticale dei pulsanti = insets.top + questo valore. */
const HEADER_CENTER_Y = 22;
const TAB_CENTER_FROM_BOTTOM = 14;
const TAB_SIDE_MARGIN = 32;
const TAB_W = 76;
const TAB_H = 56;

/** Respiro attorno al bersaglio: più stretto per i pulsanti stimati. */
const PAD_MEASURED = 8;
const PAD_FIXED = 4;
/** Dopo quanto un bersaglio senza rettangolo si rassegna alla card centrata. */
const TARGET_TIMEOUT_MS = 900;

const VEIL = "rgba(23,23,26,0.62)";
const VEIL_FULL = "rgba(23,23,26,0.88)";

/** Ingresso della card: solo traslazione, mai opacità (un antenato con
 * opacità animata spegnerebbe il Liquid Glass della card). */
const cardEntering = () => {
  "worklet";
  return {
    initialValues: { transform: [{ translateY: 18 }] },
    animations: { transform: [{ translateY: withTiming(0, { duration: 300 }) }] },
  };
};

function resolveFixed(
  f: FixedRect,
  width: number,
  height: number,
  insets: { top: number; bottom: number }
): TargetRect {
  if ("headerRight" in f) {
    const cx = width - HEADER_MARGIN_RIGHT - HEADER_ITEM / 2 - f.headerRight * (HEADER_ITEM + HEADER_GAP);
    const cy = insets.top + HEADER_CENTER_Y;
    return { x: cx - HEADER_ITEM / 2, y: cy - HEADER_ITEM / 2, width: HEADER_ITEM, height: HEADER_ITEM };
  }
  const cx = TAB_SIDE_MARGIN + ((width - TAB_SIDE_MARGIN * 2) * (f.tab + 0.5)) / f.of;
  const cy = height - insets.bottom - TAB_CENTER_FROM_BOTTOM;
  return { x: cx - TAB_W / 2, y: cy - TAB_H / 2, width: TAB_W, height: TAB_H };
}

/**
 * Overlay globale del tour attivo, montato una volta sola vicino alla radice.
 *  - Passo "welcome"/"finish": schermata intera con velo scuro e blur.
 *  - Passo con bersaglio (misurato o stimato): velo con buco + anello bianco e
 *    card di vetro con barra di avanzamento, Salta / Indietro / Avanti.
 *  - Bersaglio non disponibile entro ~900 ms: card centrata, senza buco.
 */
export default function TourOverlay() {
  const { activeTourId, activeStepIndex, activeRect, nextStep, prevStep, skipTour } = useTour();
  const { tokens: t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const stepKey = activeTourId ? `${activeTourId}:${activeStepIndex}` : null;
  const [waitedKey, setWaitedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!stepKey) return;
    const timer = setTimeout(() => setWaitedKey(stepKey), TARGET_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [stepKey]);

  if (!activeTourId || !stepKey) return null;

  const tour = TOURS[activeTourId];
  const step = tour.steps[activeStepIndex];
  const total = tour.steps.length;

  if (step.screen) {
    return (
      <FullScreenStep
        key={stepKey}
        kind={step.screen}
        title={step.title}
        description={step.description}
        onPrimary={() => {
          if (step.screen === "welcome") {
            nextStep();
          } else {
            skipTour();
            emitUi("newList");
          }
        }}
        onSkip={skipTour}
      />
    );
  }

  const fixed = step.fixedRect ? resolveFixed(step.fixedRect, width, height, insets) : null;
  const rect = fixed ?? activeRect;
  const pad = fixed ? PAD_FIXED : PAD_MEASURED;
  const waitingForTarget = !!(step.targetId || step.fixedRect) && !rect && waitedKey !== stepKey;
  // Ancora in attesa del rettangolo: nessun flash di card nel posto sbagliato.
  if (waitingForTarget) return <View pointerEvents="auto" style={StyleSheet.absoluteFill} />;

  const hole = rect
    ? { x: rect.x - pad, y: rect.y - pad, w: rect.width + pad * 2, h: rect.height + pad * 2 }
    : null;
  const holeRadius = hole ? Math.min(26, Math.min(hole.w, hole.h) / 2) : 0;

  // Card sopra il bersaglio se questo sta nella metà bassa dello schermo,
  // sotto altrimenti; senza bersaglio, al centro.
  let cardPos: { top?: number; bottom?: number } | null = null;
  if (hole) {
    const below = hole.y + hole.h / 2 < height / 2;
    cardPos = below
      ? { top: Math.max(hole.y + hole.h + 16, insets.top + 16) }
      : { bottom: Math.max(height - hole.y + 16, insets.bottom + 16) };
  }

  const isLast = activeStepIndex === total - 1;
  const ghostBg = t.dark ? "rgba(255,255,255,0.12)" : "rgba(23,23,26,0.07)";

  return (
    <View pointerEvents="auto" style={StyleSheet.absoluteFill}>
      <Animated.View key={`veil-${stepKey}`} entering={FadeIn.duration(220)} style={StyleSheet.absoluteFill} pointerEvents="none">
        {hole ? (
          <Svg width={width} height={height}>
            <Mask id="tourMask">
              <Rect x={0} y={0} width={width} height={height} fill="white" />
              <Rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx={holeRadius} fill="black" />
            </Mask>
            <Rect x={0} y={0} width={width} height={height} fill={VEIL} mask="url(#tourMask)" />
          </Svg>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: VEIL }]} />
        )}
        {hole ? (
          <View
            style={{
              position: "absolute",
              left: hole.x,
              top: hole.y,
              width: hole.w,
              height: hole.h,
              borderRadius: holeRadius,
              borderWidth: 3,
              borderColor: "rgba(255,255,255,0.95)",
            }}
          />
        ) : null}
      </Animated.View>

      <View
        pointerEvents="box-none"
        style={[
          { position: "absolute", left: 14, right: 14 },
          cardPos ?? { top: 0, bottom: 0, justifyContent: "center" },
        ]}
      >
        <Animated.View
          key={`card-${stepKey}`}
          entering={cardEntering}
          style={{ borderRadius: 28, overflow: "hidden", padding: 16 }}
        >
          <GlassSurface
            style={StyleSheet.absoluteFill}
            colorScheme={t.dark ? "dark" : "light"}
            tint={t.dark ? "dark" : "light"}
            intensity={90}
          />
          <View style={{ flexDirection: "row", gap: 4, marginBottom: 12 }}>
            {Array.from({ length: total }).map((_, i) => (
              <View
                key={i}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: i <= activeStepIndex ? t.ink : t.bar,
                }}
              />
            ))}
          </View>
          <Text
            style={{
              fontFamily: FONT.extrabold,
              fontSize: 11,
              letterSpacing: 0.8,
              textTransform: "uppercase",
              color: t.sub,
            }}
          >
            {`Passo ${activeStepIndex + 1} di ${total}`}
          </Text>
          <Text style={{ fontFamily: FONT.black, fontSize: 19, letterSpacing: -0.3, color: t.ink, marginTop: 2 }}>
            {step.title}
          </Text>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, lineHeight: 20, color: t.sub, marginTop: 4 }}>
            {step.description}
          </Text>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 }}>
            <Pressable onPress={skipTour} hitSlop={8} style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontFamily: FONT.extrabold, fontSize: 13, color: t.sub }}>
                Salta
              </Text>
            </Pressable>
            {activeStepIndex > 0 ? (
              <Pressable onPress={prevStep} style={[buttonBase, { backgroundColor: ghostBg }]}>
                <Text numberOfLines={1} style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.ink }}>
                  Indietro
                </Text>
              </Pressable>
            ) : null}
            <Pressable onPress={nextStep} style={[buttonBase, { backgroundColor: t.selBg }]}>
              <Text numberOfLines={1} style={{ fontFamily: FONT.black, fontSize: 14, color: t.selInk }}>
                {isLast ? "Fine" : "Avanti"}
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const buttonBase = {
  width: 92,
  height: 38,
  borderRadius: 19,
  alignItems: "center" as const,
  justifyContent: "center" as const,
};

const FEATURES: { symbol: SFSymbol; bg: string; color: string; text: string }[] = [
  { symbol: "folder", bg: "#E2EAFD", color: "#2F5FE3", text: "Liste colorate e categorie" },
  { symbol: "person.2", bg: "#DDF1E4", color: "#1E8449", text: "Condividi con gli amici" },
  { symbol: "sparkles", bg: "#ECE5FA", color: "#6A43D4", text: "Assistente con intelligenza artificiale" },
];

/** Schermata intera del tour: benvenuto (con i punti forti) o finale. Il
 * velo si dissolve; il contenuto entra solo traslando (ha vetro dentro). */
function FullScreenStep({
  kind,
  title,
  description,
  onPrimary,
  onSkip,
}: {
  kind: "welcome" | "finish";
  title: string;
  description: string;
  onPrimary: () => void;
  onSkip: () => void;
}) {
  const welcome = kind === "welcome";
  return (
    <View pointerEvents="auto" style={StyleSheet.absoluteFill}>
      <Animated.View entering={FadeIn.duration(250)} style={StyleSheet.absoluteFill} pointerEvents="none">
        {Platform.OS === "ios" ? <BlurView style={StyleSheet.absoluteFill} intensity={40} tint="dark" /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: VEIL_FULL }]} />
      </Animated.View>

      <Animated.View
        entering={cardEntering}
        style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 }}
      >
        <View style={{ width: 72, height: 72, borderRadius: 36, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
          <GlassSurface style={StyleSheet.absoluteFill} colorScheme="light" tint="light" intensity={90} />
          <SymbolView name="checkmark" size={32} weight="bold" tintColor={LIGHT.ink} />
        </View>
        <Text
          style={{ fontFamily: FONT.black, fontSize: 30, letterSpacing: -0.6, color: "#FFFFFF", textAlign: "center", marginTop: 18 }}
        >
          {title}
        </Text>
        <Text
          style={{ fontFamily: FONT.semibold, fontSize: 15, lineHeight: 21, color: "rgba(255,255,255,0.85)", textAlign: "center", marginTop: 8 }}
        >
          {description}
        </Text>

        {welcome ? (
          <View style={{ width: "100%", marginTop: 24, borderRadius: 26, overflow: "hidden", padding: 16, gap: 12 }}>
            <GlassSurface style={StyleSheet.absoluteFill} colorScheme="light" tint="light" intensity={90} />
            {FEATURES.map((f) => (
              <View key={f.symbol} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View
                  style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: f.bg, alignItems: "center", justifyContent: "center" }}
                >
                  <SymbolView name={f.symbol} size={19} weight="semibold" tintColor={f.color} />
                </View>
                <Text style={{ flex: 1, fontFamily: FONT.extrabold, fontSize: 14, lineHeight: 18, color: LIGHT.ink }}>{f.text}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <Pressable
          onPress={onPrimary}
          style={{
            width: "100%",
            height: 50,
            borderRadius: 25,
            backgroundColor: "#FFFFFF",
            alignItems: "center",
            justifyContent: "center",
            marginTop: welcome ? 22 : 28,
          }}
        >
          <Text numberOfLines={1} style={{ fontFamily: FONT.black, fontSize: 15, color: LIGHT.ink }}>
            {welcome ? "Inizia il tour" : "Crea la prima lista"}
          </Text>
        </Pressable>
        {welcome ? (
          <Pressable onPress={onSkip} hitSlop={10} style={{ marginTop: 14 }}>
            <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: "rgba(255,255,255,0.8)" }}>Salta il tutorial</Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}
