import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Image, StyleSheet, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { markLaunchDone, onLaunchReady } from "../services/launchGate";

// Animazione "Scorrimento" all'avvio da zero: l'icona vera di Taskly, tagliata
// in 5 pezzi dal suo PNG, si compone con uno scorrimento morbido, poi respira
// appena in attesa; quando la prima schermata è pronta si dissolve (zoom +
// blur + fade) sulla Home. Sfondo sempre crema, come lo splash nativo.
const PAPER = "#F6F4F0";
const SRC = 1024; // lato del PNG originale da cui sono ritagliati i pezzi
const ICON_RATIO = 310 / 390; // larghezza icona rispetto allo schermo

// In ordine di comparsa: barra lunga, barra corta, spunta, pallino, freccia.
// [file, x, y, w, h nel PNG da 1024, scostamento iniziale dx, dy in pt su 310]
const PIECES = [
  { img: require("../../assets/launch/icon-1.png"), x: 180, y: 323, w: 230, h: 65, dx: -70, dy: 0 },
  { img: require("../../assets/launch/icon-2.png"), x: 183, y: 403, w: 141, h: 63, dx: -60, dy: 0 },
  { img: require("../../assets/launch/icon-3.png"), x: 322, y: 388, w: 232, h: 210, dx: 0, dy: 40 },
  { img: require("../../assets/launch/icon-4.png"), x: 450, y: 238, w: 130, h: 142, dx: 0, dy: -60 },
  { img: require("../../assets/launch/icon-0.png"), x: 180, y: 243, w: 662, h: 543, dx: -60, dy: 60 },
] as const;

const ENTER_EASE = Easing.bezier(0.16, 1, 0.3, 1);
const EXIT_EASE = Easing.bezier(0.4, 0, 0.2, 1);
const ENTRANCE_MS = 1300;
const STAGGER_MS = 130;
export const LAUNCH_ENTRANCE_MS = 150 + 4 * STAGGER_MS + ENTRANCE_MS + 80; // entrata completa (+ margine)
const MIN_SHOW_MS = LAUNCH_ENTRANCE_MS; // l'uscita non parte prima che l'entrata sia finita
const EXIT_MS = 1150;

function Piece({ index, size }: { index: number; size: number }) {
  const p = PIECES[index];
  const enter = useSharedValue(0);
  const float = useSharedValue(0);

  useEffect(() => {
    enter.value = withDelay(150 + index * STAGGER_MS, withTiming(1, { duration: ENTRANCE_MS, easing: ENTER_EASE }));
    float.value = withDelay(
      1900 + index * 250,
      withRepeat(
        withSequence(
          withTiming(-3, { duration: 2250, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 2250, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
      ),
    );
  }, [enter, float, index]);

  const style = useAnimatedStyle(() => ({
    opacity: enter.value,
    filter: [{ blur: (1 - enter.value) * 8 }],
    transform: [
      { translateX: (1 - enter.value) * p.dx * (size / 310) },
      { translateY: (1 - enter.value) * p.dy * (size / 310) + float.value },
    ],
  }));

  const s = size / SRC;
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: p.x * s, top: p.y * s, width: p.w * s, height: p.h * s }, style]}
    >
      <Image source={p.img} style={{ width: "100%", height: "100%" }} />
    </Animated.View>
  );
}

export default function LaunchAnimation() {
  const { width, height } = useWindowDimensions();
  const [visible, setVisible] = useState(true);
  const exiting = useRef(false);
  const exit = useSharedValue(0);
  const shownAt = useRef(Date.now());

  const hide = () => {
    setVisible(false);
    markLaunchDone();
  };

  const startExit = () => {
    if (exiting.current) return;
    exiting.current = true;
    exit.value = withTiming(1, { duration: EXIT_MS, easing: EXIT_EASE }, (done) => {
      if (done) runOnJS(hide)();
    });
  };

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Lo splash nativo (stessa icona, ferma) sfuma subito: l'animazione
    // ricompone l'icona partendo dal crema.
    SplashScreen.hideAsync().catch(() => {});

    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || !reduce) return;
      // Riduci movimento: niente animazione, solo una breve dissolvenza.
      exiting.current = true;
      exit.value = withTiming(1, { duration: 250 }, (done) => {
        if (done) runOnJS(hide)();
      });
    });

    const off = onLaunchReady(() => {
      const wait = Math.max(0, MIN_SHOW_MS - (Date.now() - shownAt.current));
      timer = setTimeout(startExit, wait);
    });
    return () => {
      cancelled = true;
      off();
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Uscita: l'icona si ingrandisce e sfuma in una versione già sfocata
  // (PNG pre-sfocato: niente blur in tempo reale, quindi identica su ogni
  // dispositivo), che poi si dissolve scoprendo la Home.
  const container = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.max(0, (exit.value - 0.3) / 0.7)),
  }));
  const box = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + exit.value * 0.22 }],
  }));
  const sharp = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, exit.value / 0.4),
  }));
  const blurred = useAnimatedStyle(() => ({
    opacity: Math.min(1, exit.value / 0.4),
  }));

  if (!visible) return null;

  const size = width * ICON_RATIO;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: PAPER, zIndex: 9999 }, container]}>
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", left: (width - size) / 2, top: height / 2 - size / 2, width: size, height: size }, box]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, sharp]}>
          {PIECES.map((_, i) => (
            <Piece key={i} index={i} size={size} />
          ))}
        </Animated.View>
        <Animated.Image
          source={require("../../assets/launch/icon-blur.png")}
          style={[StyleSheet.absoluteFill, { width: size, height: size }, blurred]}
        />
      </Animated.View>
    </Animated.View>
  );
}
