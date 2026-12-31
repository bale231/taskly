import { useEffect } from "react";
import { Image, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";

const BODY = require("../../assets/assistant/body.png");
const EYE_L = require("../../assets/assistant/eye-l.png");
const EYE_R = require("../../assets/assistant/eye-r.png");

// Posizione degli occhi sulla tela quadrata del disegno originale.
const CANVAS = 1254;
const EYES = [
  { source: EYE_L, x: 418, y: 383, w: 100, h: 158 },
  { source: EYE_R, x: 749, y: 383, w: 101, h: 158 },
];

/** Un battito di palpebre: chiude in fretta, resta chiuso un attimo, riapre. */
const blink = () => withSequence(withTiming(0.07, { duration: 75 }), withDelay(40, withTiming(1, { duration: 115 })));

/**
 * L'omino dell'assistente, senza sfondo. Sbatte gli occhi ogni qualche secondo,
 * a volte due volte di fila; resta fermo se è attivo "Riduci movimento".
 */
export default function AssistantMascot({ size }: { size: number }) {
  const reduceMotion = useReducedMotion();
  const open = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) return;
    let id: ReturnType<typeof setTimeout>;
    const next = (wait: number) => {
      id = setTimeout(() => {
        open.value = Math.random() < 0.22 ? withSequence(blink(), withDelay(110, blink())) : blink();
        next(1800 + Math.random() * 2400);
      }, wait);
    };
    next(900 + Math.random() * 600);
    return () => clearTimeout(id);
  }, [reduceMotion, open]);

  const eyeStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: open.value }] }));
  const k = size / CANVAS;

  return (
    <View style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel="Assistente di Taskly">
      {/* L'ombra segue il contorno: senza, sul tema chiaro il bianco si perde. */}
      <View style={{ shadowColor: "#1E1E3C", shadowOpacity: 0.2, shadowRadius: size * 0.05, shadowOffset: { width: 0, height: size * 0.03 } }}>
        <Image source={BODY} style={{ width: size, height: size }} fadeDuration={0} />
      </View>
      {EYES.map((e) => (
        <Animated.Image
          key={e.x}
          source={e.source}
          style={[{ position: "absolute", left: e.x * k, top: e.y * k, width: e.w * k, height: e.h * k, transformOrigin: "50% 58%" }, eyeStyle]}
        />
      ))}
    </View>
  );
}
