import { BlurView } from "expo-blur";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, type ModalProps, type ViewStyle } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import AnimatedAlert from "./AnimatedAlert";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";

type BubbleModalProps = {
  visible: boolean;
  onRequestClose?: () => void;
  /** Chiude la modale al tap sull'overlay. Default true. */
  closeOnOverlayPress?: boolean;
  children: React.ReactNode;
  contentStyle?: ViewStyle;
  animationType?: ModalProps["animationType"];
  /**
   * "center": dialogo centrato con pop elastico (scale + opacity).
   * "bottom": sheet ancorato in basso con slide-up elastico.
   * Componente unico per ogni modale dell'app: cambia solo il contenuto.
   */
  variant?: "center" | "bottom" | "popover";
};

/**
 * Modale con overlay in blur (mai vetro, sempre BlurView) e contenuto che
 * entra con un leggero "bubble" (scale/translate + opacity, overshoot
 * elastico), equivalente RN del pattern GSAP
 * `gsap.fromTo(..., { scale: 0.9, opacity: 0 }, { scale: 1, opacity: 1, ease: "back.out(1.2)" })`
 * usato nella webapp per le modali di Home.tsx. Unico componente per tutte
 * le modali dell'app: solo `children` e `variant` cambiano.
 */
export default function BubbleModal({
  visible,
  onRequestClose,
  closeOnOverlayPress = true,
  children,
  contentStyle,
  variant = "center",
}: BubbleModalProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const { alert, hideAlert, registerModalOpen, registerModalClosed } = useAlert();
  // Il Modal nativo smonta il contenuto non appena `visible` diventa false,
  // quindi teniamolo montato (`shouldRender`) finché l'animazione di uscita
  // non è finita, altrimenti la chiusura sarebbe istantanea e non animata.
  const [shouldRender, setShouldRender] = useState(visible);
  const overlayOpacity = useSharedValue(0);
  const scale = useSharedValue(variant === "bottom" ? 1 : 0.9);
  const translateY = useSharedValue(variant === "bottom" ? 80 : 0);

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      overlayOpacity.value = withTiming(1, { duration: 200 });
      if (variant === "bottom") {
        translateY.value = withSpring(0, { damping: 16, stiffness: 200, mass: 0.7 });
      } else {
        scale.value = withSpring(1, { damping: 14, stiffness: 180, mass: 0.7 });
      }
    } else {
      overlayOpacity.value = withTiming(0, { duration: 150 }, (finished) => {
        if (finished) runOnJS(setShouldRender)(false);
      });
      if (variant === "bottom") {
        translateY.value = withTiming(80, { duration: 150 });
      } else {
        scale.value = withTiming(0.9, { duration: 150 });
      }
    }
  }, [visible, variant, overlayOpacity, scale, translateY]);

  // Segnala al context globale quanto tempo questa modale resta aperta, così
  // il toast in App.tsx sa quando tacere (evita il doppio alert: uno qui
  // dentro, sopra il blur, e uno globale sotto — invisibile ma comunque
  // montato).
  useEffect(() => {
    if (!shouldRender) return;
    registerModalOpen();
    return () => registerModalClosed();
  }, [shouldRender, registerModalOpen, registerModalClosed]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));
  // Niente opacity qui (a differenza dell'overlay sopra): il contenuto può
  // contenere un GlassSurface (vero Liquid Glass su iOS 26+), e impostare
  // l'opacità di un suo antenato a un valore diverso da 1 disabilita
  // l'effetto in modo permanente per quell'istanza, non lo rende solo
  // invisibile. L'ingresso resta comunque "smooth" grazie allo scale/slide.
  const contentAnimStyle = useAnimatedStyle(() => ({
    // Senza transformOrigin esplicito, lo scale durante il pop-in si ancora
    // all'angolo invece che al centro (visibile come contenuto "spostato a
    // sinistra" mentre l'animazione è in corso, con width in percentuale).
    transformOrigin: variant === "popover" ? "85% 0%" : "50% 50%",
    transform: variant === "bottom" ? [{ translateY: translateY.value }] : [{ scale: scale.value }],
  }));

  // Finché la modale non serve, non si costruisce NIENTE del suo contenuto:
  // `children` è un albero già valutato dal genitore, ma senza questo early
  // return React lo monterebbe comunque (il <Modal> nativo nasconde la
  // finestra, non impedisce il mount dell'albero React sottostante). In una
  // schermata con 4 modali — ognuna con BlurView, GlassSurface, input e
  // AnimatedAlert — montarle tutte a ogni apertura di lista costava oltre un
  // secondo di commit: il vero delay percepito all'ingresso (e all'uscita,
  // per lo smontaggio), indipendentemente dal numero di todo.
  if (!shouldRender) return null;

  return (
    <Modal visible={shouldRender} transparent animationType="none" onRequestClose={onRequestClose}>
      <Animated.View
        style={[
          {
            flex: 1,
            alignItems: variant === "popover" ? "flex-end" : "center",
            justifyContent: variant === "bottom" ? "flex-end" : variant === "popover" ? "flex-start" : "center",
            padding: variant === "bottom" ? 0 : variant === "popover" ? 12 : 16,
          },
          overlayStyle,
        ]}
      >
        <BlurView
          style={StyleSheet.absoluteFill}
          intensity={40}
          tint={isDark ? "dark" : "light"}
        />
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.25)" }]}
          pointerEvents="none"
        />

        <Pressable
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          onPress={closeOnOverlayPress ? onRequestClose : undefined}
        />
        {/* Gli sheet in basso salgono sopra la tastiera (campi di testo
            dentro lo sheet: Nuova lista, Cerca amici...). */}
        <KeyboardAvoidingView
          enabled={variant === "bottom"}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ width: "100%", alignItems: variant === "popover" ? "flex-end" : "center", justifyContent: "flex-end" }}
          pointerEvents="box-none"
        >
          <Animated.View style={[contentStyle, contentAnimStyle]} pointerEvents="box-none">
            {children}
          </Animated.View>
        </KeyboardAvoidingView>

        {/* Un <Modal> nativo RN è una finestra separata: un alert renderizzato
            fuori (es. in App.tsx) finiva sempre sotto il blur di questa
            modale, indipendentemente dall'ordine nell'albero React. Renderlo
            qui dentro, come ultimo figlio, lo mette sopra al contenuto di
            *questa* finestra invece che in una window separata e invisibile. */}
        <AnimatedAlert alert={alert} onClose={hideAlert} />
      </Animated.View>
    </Modal>
  );
}
