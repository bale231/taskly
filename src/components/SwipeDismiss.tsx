import { useMemo, useRef, type ReactNode } from "react";
import { PanResponder, type StyleProp, type ViewStyle } from "react-native";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";

/**
 * Trascinando il popup nella direzione indicata (su per quelli in alto, giù
 * per quelli in basso) lo si manda via, come le notifiche di iOS. Se il
 * gesto è breve e lento torna al suo posto. Nessuna pillola: il popup si
 * sposta e basta. Solo `transform`, mai opacità (dentro c'è del vetro).
 */
export default function SwipeDismiss({
  direction,
  onDismiss,
  style,
  children,
}: {
  direction: "up" | "down";
  onDismiss: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const sign = direction === "up" ? -1 : 1;
  const drag = useSharedValue(0);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5 && g.dy * sign > 0,
        onPanResponderMove: (_, g) => {
          drag.value = g.dy * sign > 0 ? g.dy : g.dy * 0.15;
        },
        onPanResponderRelease: (_, g) => {
          if (g.dy * sign > 44 || g.vy * sign > 0.7) {
            drag.value = withTiming(sign * 520, { duration: 200 }, (done) => {
              if (done) runOnJS(dismissRef.current)();
            });
          } else {
            drag.value = withSpring(0, { damping: 16, stiffness: 220 });
          }
        },
        onPanResponderTerminate: () => {
          drag.value = withSpring(0, { damping: 16, stiffness: 220 });
        },
      }),
    [sign, drag]
  );

  const animStyle = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }));
  return (
    <Animated.View {...pan.panHandlers} style={[style, animStyle]}>
      {children}
    </Animated.View>
  );
}
