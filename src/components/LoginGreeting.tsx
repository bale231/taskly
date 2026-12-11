import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from "react-native-svg";
import { FONT } from "../design/tokens";
import GlassSurface from "./GlassSurface";

/**
 * Saluto dopo il login (design approvato nell'artifact "Alba / Tramonto"):
 * di giorno il sole sorge su un cielo che passa dalla notte all'alba, di sera
 * tramonta; poi compaiono "Buongiorno/Buonasera, Nome" e il numero di attività
 * da completare. Copre il precaricamento dei dati senza dare l'idea che si
 * stia caricando. Solo opacità/transform: tutto gira sul thread nativo.
 */

const W0 = 390; // larghezza di riferimento del design
const EASE_RISE = Easing.bezier(0.3, 0.7, 0.2, 1);
const EASE_SET = Easing.bezier(0.4, 0.1, 0.5, 1);

/** Istante (ms dal mount) del bottone quando non c'è il conteggio sopra. */
const BUTTON_AT_MS = 4400;

export function greetingFor(date = new Date()) {
  const h = date.getHours();
  const dusk = h >= 17 || h < 5;
  const word = h >= 5 && h < 13 ? "Buongiorno" : h >= 13 && h < 17 ? "Buon pomeriggio" : "Buonasera";
  return { dusk, word };
}

export function tasksLabel(count: number) {
  if (count === 0) return "Nessuna attività da completare";
  if (count === 1) return "1 attività da completare";
  return `${count} attività da completare`;
}

function Rise({ delay, children, style }: { delay: number; children: React.ReactNode; style?: object }) {
  const p = useSharedValue(0);
  // Il ritardo vale solo al mount: un re-render con un `delay` ricalcolato non
  // deve far ripartire l'animazione.
  const delayRef = useRef(delay);
  useEffect(() => {
    p.value = withDelay(delayRef.current, withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }));
  }, [p]);
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 14 }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** Sempre montato; resta invisibile finché `show` è false, poi compare dopo
 * `delay` ms. Così non dipende da quando viene creato. */
function Reveal({ show, delay, children, style, pointerEvents }: { show: boolean; delay: number; children: React.ReactNode; style?: object; pointerEvents?: "auto" | "none" | "box-none" }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (show) p.value = withDelay(delay, withTiming(1, { duration: 800, easing: Easing.out(Easing.quad) }));
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 14 }] }));
  return (
    <Animated.View pointerEvents={pointerEvents} style={[style, a]}>
      {children}
    </Animated.View>
  );
}

function Cloud({ left, top, width, phase, opacity = 0.85, dusk }: { left: number; top: number; width: number; phase: number; opacity?: number; dusk: boolean }) {
  const x = useSharedValue(-18 + phase * 44);
  useEffect(() => {
    x.value = withRepeat(withTiming(phase > 0.5 ? -18 : 26, { duration: 9000 * (phase > 0.5 ? phase : 1 - phase + 0.2), easing: Easing.linear }), -1, true);
  }, [phase, x]);
  const a = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View
      style={[
        { position: "absolute", left, top, width, height: 26, borderRadius: 13, opacity, backgroundColor: dusk ? "rgba(255,236,214,0.8)" : "rgba(255,255,255,0.85)" },
        a,
      ]}
    />
  );
}

function Star({ left, top, delay }: { left: number; top: number; delay: number }) {
  const o = useSharedValue(0.3);
  useEffect(() => {
    o.value = withDelay(delay, withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [delay, o]);
  const a = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ position: "absolute", left, top, width: 3, height: 3, borderRadius: 1.5, backgroundColor: "#fff" }, a]} />;
}

/**
 * Pillola in Liquid Glass nativo. Nessun antenato del vetro anima l'opacità
 * (spegnerebbe l'effetto): il bottone entra con sollevamento + scala, il vetro
 * si accende col `visible` della libreria e solo l'etichetta (sorella del
 * vetro, non suo antenato) sfuma.
 */
function StartButton({ show, delay, onPress }: { show: boolean; delay: number; onPress: () => void }) {
  const lift = useSharedValue(0);
  const label = useSharedValue(0);
  const press = useSharedValue(1);
  const [glassOn, setGlassOn] = useState(false);

  useEffect(() => {
    if (!show) return;
    lift.value = withDelay(delay, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
    label.value = withDelay(delay + 150, withTiming(1, { duration: 600, easing: Easing.out(Easing.quad) }));
    const id = setTimeout(() => setGlassOn(true), delay);
    return () => clearTimeout(id);
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  const liftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - lift.value) * 16 }, { scale: (0.9 + lift.value * 0.1) * press.value }],
  }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: label.value }));

  return (
    <View
      pointerEvents={show ? "box-none" : "none"}
      style={{ position: "absolute", left: 0, right: 0, bottom: 96, alignItems: "center" }}
    >
      <Animated.View style={liftStyle}>
        <Pressable
          onPress={onPress}
          onPressIn={() => {
            press.value = withTiming(0.94, { duration: 90 });
          }}
          onPressOut={() => {
            press.value = withTiming(1, { duration: 160 });
          }}
          accessibilityRole="button"
          accessibilityLabel="Inizia subito"
        >
          <View style={{ height: 46, paddingHorizontal: 24, borderRadius: 23, overflow: "hidden", justifyContent: "center" }}>
            <GlassSurface
              style={StyleSheet.absoluteFill}
              visible={glassOn}
              isInteractive
              colorScheme="dark"
              tint="dark"
              intensity={70}
            />
            <Animated.View style={[{ flexDirection: "row", alignItems: "center", gap: 8 }, labelStyle]}>
              <Text style={{ fontFamily: FONT.bold, fontSize: 15, letterSpacing: 0.3, color: "#FFFFFF" }}>Inizia subito</Text>
              <SymbolView name="arrow.right" size={13} weight="semibold" tintColor="#FFFFFF" />
            </Animated.View>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

export default function LoginGreeting({
  name,
  count,
  ready,
  onStart,
}: {
  name: string;
  count: number | null;
  /** True quando i dati sono pronti: solo allora il bottone compare. */
  ready: boolean;
  onStart: () => void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const { dusk, word } = useMemo(() => greetingFor(), []);
  const s = W / W0;
  const mountedAt = useRef(Date.now());

  const skyFade = useSharedValue(0);
  const sun = useSharedValue(0);
  useEffect(() => {
    skyFade.value = withDelay(dusk ? 400 : 500, withTiming(1, { duration: 3000, easing: Easing.inOut(Easing.quad) }));
    sun.value = dusk
      ? withDelay(300, withTiming(1, { duration: 3600, easing: EASE_SET }))
      : withDelay(400, withTiming(1, { duration: 3400, easing: EASE_RISE }));
  }, [dusk, skyFade, sun]);
  const skyStyle = useAnimatedStyle(() => ({ opacity: skyFade.value }));
  const sunTop = dusk ? H * 0.44 : H * 0.51;
  const sunStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dusk ? sun.value * 230 : (1 - sun.value) * 280 }],
  }));

  // Il sottotitolo compare dopo il saluto, e solo quando il conteggio è noto.
  const subDelay = Math.max(0, (dusk ? 3000 : 3200) - (Date.now() - mountedAt.current));

  const base = dusk ? ["#4f6fd8", "#9bb4f0", "#ffe2b0"] : ["#070b25", "#1a2255", "#2c2f6b"];
  const baseLoc = dusk ? [0, 0.6, 1] : [0, 0.7, 1];
  const top = dusk ? ["#2c2466", "#8a3f86", "#ff7a59", "#ffc477"] : ["#3d4fb8", "#8a6fd0", "#ff9d7a", "#ffd27a"];
  const topLoc = dusk ? [0, 0.38, 0.72, 1] : [0, 0.4, 0.75, 1];

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: base[0], overflow: "hidden" }]}>
      <LinearGradient colors={base as never} locations={baseLoc as never} style={StyleSheet.absoluteFill} />
      {!dusk && (
        <>
          <Star left={40 * s} top={70} delay={0} />
          <Star left={120 * s} top={150} delay={400} />
          <Star left={300 * s} top={90} delay={800} />
          <Star left={350 * s} top={210} delay={100} />
          <Star left={210 * s} top={60} delay={200} />
          <Star left={70 * s} top={260} delay={600} />
        </>
      )}
      <Animated.View style={[StyleSheet.absoluteFill, skyStyle]} pointerEvents="none">
        <LinearGradient colors={top as never} locations={topLoc as never} style={StyleSheet.absoluteFill} />
      </Animated.View>

      <Animated.View style={[{ position: "absolute", left: (W - 130) / 2, top: sunTop, width: 130, height: 130 }, sunStyle]}>
        <View
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 65,
            shadowColor: dusk ? "#ffaa5a" : "#ffd27a",
            shadowOpacity: 0.7,
            shadowRadius: 40,
            shadowOffset: { width: 0, height: 0 },
            backgroundColor: dusk ? "#ffc65a" : "#ffd25e",
          }}
        />
        <Svg width={130} height={130} viewBox="0 0 130 130">
          <Defs>
            <RadialGradient id="sunfill" cx="40%" cy="35%" r="65%">
              <Stop offset="0" stopColor={dusk ? "#fff3c4" : "#fff7c2"} />
              <Stop offset="0.6" stopColor={dusk ? "#ffc65a" : "#ffd25e"} />
              <Stop offset="1" stopColor={dusk ? "#ff8a3a" : "#ff9f3a"} />
            </RadialGradient>
          </Defs>
          <Circle cx={65} cy={65} r={65} fill="url(#sunfill)" />
          {!dusk && <Path d="M38 68 L56 86 L92 44" fill="none" stroke="#5a3200" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" />}
        </Svg>
      </Animated.View>

      <Cloud left={(dusk ? 40 : 30) * s} top={dusk ? H * 0.39 : H * 0.39} width={dusk ? 100 : 96} phase={0.1} dusk={dusk} />
      <Cloud left={(dusk ? 240 : 250) * s} top={dusk ? H * 0.5 : H * 0.46} width={dusk ? 76 : 70} phase={0.6} dusk={dusk} />
      <Cloud left={(dusk ? 150 : 170) * s} top={dusk ? H * 0.355 : H * 0.34} width={dusk ? 54 : 56} phase={0.9} opacity={0.6} dusk={dusk} />

      <Svg width={W} height={300 * s} viewBox="0 0 390 300" style={{ position: "absolute", left: 0, bottom: 0 }}>
        <Path d="M0 120 Q90 60 190 100 T390 80 V300 H0Z" fill={dusk ? "#5a2f7a" : "#3a3f8f"} />
        <Path d="M0 180 Q120 120 230 160 T390 140 V300 H0Z" fill={dusk ? "#241447" : "#1b1f4d"} />
      </Svg>

      <Rise delay={dusk ? 2400 : 2600} style={{ position: "absolute", left: 0, right: 0, top: H * 0.14, paddingHorizontal: 32, alignItems: "center" }}>
        <Text style={{ textAlign: "center", color: "#fff", fontFamily: FONT.extrabold, fontSize: 30, lineHeight: 38 }}>{`${word},`}</Text>
        <Text
          style={{ textAlign: "center", color: "#fff", fontFamily: FONT.black, fontSize: 36, lineHeight: 44, maxWidth: W - 64 }}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
        >
          {name}
        </Text>
      </Rise>
      <Reveal
        show={count != null}
        delay={subDelay}
        style={{ position: "absolute", left: 0, right: 0, top: H * 0.14 + 100, paddingHorizontal: 32 }}
        pointerEvents="none"
      >
        <Text style={{ textAlign: "center", color: "rgba(255,255,255,0.95)", fontFamily: FONT.bold, fontSize: 19 }}>
          {count != null ? tasksLabel(count) : " "}
        </Text>
      </Reveal>
      <StartButton
        show={ready}
        delay={count != null ? subDelay + 800 : Math.max(0, BUTTON_AT_MS - (Date.now() - mountedAt.current))}
        onPress={onStart}
      />
    </View>
  );
}
