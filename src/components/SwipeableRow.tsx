import * as Haptics from "expo-haptics";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { useTheme } from "../context/ThemeContext";
import GlassSurface from "./GlassSurface";

/**
 * Swipe sulle righe: la riga scorre e dietro compaiono bottoni tondi di
 * Liquid Glass (come Mail/Promemoria, ma flottanti invece che a tutta altezza).
 * Il bottone si tocca per eseguire l'azione; un tap altrove richiude la riga.
 *
 * I bottoni sono sempre montati ma a scala 0 finché la riga è chiusa: la riga
 * è di vetro (traslucida) e non deve lasciarli intravedere. Si anima solo la
 * scala (mai l'opacità: un antenato con opacità animata spegne il vetro).
 */
const BUTTON = 48;
const GAP = 8;
const PAD = 8;
const OVERSCROLL = 1.18;

export interface SwipeAction {
  key: string;
  symbol: SFSymbol;
  tint: string;
  label: string;
  /** Chiamata col tap sul bottone (l'evento serve per le particelle). */
  onTrigger: (event: GestureResponderEvent) => void;
}

interface SwipeableRowProps {
  children: ReactNode;
  /** Azioni rivelate scorrendo verso destra (stanno a sinistra). */
  leftActions?: SwipeAction[];
  /** Azioni rivelate scorrendo verso sinistra (stanno a destra). */
  rightActions?: SwipeAction[];
  disabled?: boolean;
}

const widthFor = (n: number) => (n === 0 ? 0 : n * BUTTON + (n - 1) * GAP + PAD * 2);

function ActionButton({
  action,
  translateX,
  reveal,
  sign,
  dark,
  onPress,
}: {
  action: SwipeAction;
  translateX: SharedValue<number>;
  reveal: number;
  sign: 1 | -1;
  dark: boolean;
  onPress: (a: SwipeAction, e: GestureResponderEvent) => void;
}) {
  const style = useAnimatedStyle(() => {
    const progress = translateX.value * sign;
    return {
      transform: [
        { scale: interpolate(progress, [0, 18, reveal], [0, 0.55, 1], Extrapolation.CLAMP) },
      ],
    };
  });
  return (
    <Animated.View style={style}>
      <Pressable
        onPress={(e) => onPress(action, e)}
        accessibilityRole="button"
        accessibilityLabel={action.label}
        style={{ width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
      >
        <GlassSurface
          style={StyleSheet.absoluteFill}
          colorScheme={dark ? "dark" : "light"}
          tint={dark ? "dark" : "light"}
          tintColor={action.tint + "40"}
          intensity={80}
          isInteractive
        />
        <SymbolView name={action.symbol} size={20} weight="bold" tintColor={action.tint} />
      </Pressable>
    </Animated.View>
  );
}

export default function SwipeableRow({ children, leftActions = [], rightActions = [], disabled = false }: SwipeableRowProps) {
  const { tokens: t } = useTheme();
  const translateX = useSharedValue(0);
  // 0 chiusa, 1 aperta a sinistra (azioni a sinistra), -1 aperta a destra.
  const anchored = useSharedValue(0);
  const [isOpen, setIsOpen] = useState(false);

  const leftReveal = widthFor(leftActions.length);
  const rightReveal = widthFor(rightActions.length);

  const spring = { damping: 22, stiffness: 260 };
  const close = () => {
    translateX.value = withSpring(0, { damping: 20, stiffness: 220, overshootClamping: true });
    anchored.value = 0;
    setIsOpen(false);
  };

  const onAnchor = () => {
    setIsOpen(true);
    Haptics.selectionAsync();
  };

  const pan = Gesture.Pan()
    .enabled(!disabled)
    // Il pan parte solo su un movimento orizzontale deciso e cede lo scroll
    // della lista a quello verticale.
    .activeOffsetX([-10, 10])
    .failOffsetY([-10, 10])
    // Esclude il bordo sinistro: lì parte lo swipe-back nativo di iOS.
    .hitSlop({ left: -25 })
    .onUpdate((e) => {
      const base = anchored.value === 1 ? leftReveal : anchored.value === -1 ? -rightReveal : 0;
      const next = base + e.translationX;
      const max = leftReveal * OVERSCROLL;
      const min = -rightReveal * OVERSCROLL;
      translateX.value = Math.max(min, Math.min(max, next));
    })
    .onEnd(() => {
      const v = translateX.value;
      if (leftReveal > 0 && v > leftReveal / 2) {
        translateX.value = withSpring(leftReveal, spring);
        if (anchored.value !== 1) runOnJS(onAnchor)();
        anchored.value = 1;
      } else if (rightReveal > 0 && v < -rightReveal / 2) {
        translateX.value = withSpring(-rightReveal, spring);
        if (anchored.value !== -1) runOnJS(onAnchor)();
        anchored.value = -1;
      } else {
        translateX.value = withSpring(0, { damping: 20, stiffness: 220, overshootClamping: true });
        anchored.value = 0;
        runOnJS(setIsOpen)(false);
      }
    });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));

  const run = (action: SwipeAction, event: GestureResponderEvent) => {
    close();
    action.onTrigger(event);
  };

  return (
    <View style={{ position: "relative" }}>
      {leftActions.length > 0 && (
        <View style={{ position: "absolute", left: PAD, top: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: GAP }}>
          {leftActions.map((a) => (
            <ActionButton key={a.key} action={a} translateX={translateX} reveal={leftReveal} sign={1} dark={t.dark} onPress={run} />
          ))}
        </View>
      )}
      {rightActions.length > 0 && (
        <View style={{ position: "absolute", right: PAD, top: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: GAP }}>
          {rightActions.map((a) => (
            <ActionButton key={a.key} action={a} translateX={translateX} reveal={rightReveal} sign={-1} dark={t.dark} onPress={run} />
          ))}
        </View>
      )}

      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>
          {/* Con la riga aperta il primo tap la richiude invece di passare al
              contenuto sotto (checkbox, modifica…). Assente a riga chiusa. */}
          {isOpen && <Pressable onPress={close} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 10 }} />}
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
