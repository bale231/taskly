import { Eye, EyeOff } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useTheme } from "../context/ThemeContext";
import { DARK, FONT, LIGHT } from "../design/tokens";

interface Props extends Omit<TextInputProps, "placeholder"> {
  label: string;
  /** Mostra l'occhio per rivelare/nascondere il testo. */
  isPassword?: boolean;
  /** Messaggio di validazione mostrato sotto il campo. */
  error?: string | null;
  /**
   * Forza lo stile chiaro (sfondo bianco, testo scuro) ignorando il tema
   * globale dell'app: usato in Login, che resta sempre a tema chiaro anche
   * se altrove nell'app è attivo il tema scuro — senza questo, la classe
   * `dark:` di questo componente seguiva il tema globale e rendeva l'input
   * scuro su uno sfondo chiaro fisso.
   */
  forceLight?: boolean;
  /**
   * Forza lo stile scuro (sfondo grigio scuro, testo bianco) ignorando il
   * tema globale: usato in Register, che resta sempre a tema scuro. Come
   * `forceLight`, ma nella direzione opposta — senza questo la classe
   * `dark:` seguiva il tema globale invece dello sfondo scuro fisso della
   * schermata, rendendo il testo scritto illeggibile (scuro su scuro).
   */
  forceDark?: boolean;
}

/**
 * Floating label: al tap sale in alto (come al solito), ma mentre si scrive
 * sfuma via con l'opacità invece di restare visibile sopra il testo; se il
 * campo si svuota di nuovo (restando a fuoco) l'etichetta risale in
 * opacità. Non è un semplice placeholder nativo perché deve poter avere
 * questi tre stati indipendenti (posizione via focus, opacità via contenuto).
 */
export default function FloatingLabelInput({
  label,
  isPassword = false,
  error,
  value,
  onFocus,
  onBlur,
  forceLight = false,
  forceDark = false,
  ...rest
}: Props) {
  const { tokens } = useTheme();
  // Login/Register hanno un tema fisso: i campi non seguono il tema dell'app.
  const T = forceLight ? LIGHT : forceDark ? DARK : tokens;
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const eyeScale = useRef(new Animated.Value(1)).current;

  const toggleRevealed = () => {
    eyeScale.setValue(0.7);
    Animated.spring(eyeScale, {
      toValue: 1,
      friction: 4,
      tension: 200,
      useNativeDriver: true,
    }).start();
    setRevealed((prev) => !prev);
  };

  // La posizione (in alto/al centro) segue solo il focus: sale al tap,
  // torna al centro quando il campo perde il focus (se vuoto).
  const floating = focused || Boolean(value);
  const positionAnim = useRef(new Animated.Value(floating ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(positionAnim, {
      toValue: floating ? 1 : 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [positionAnim, floating]);

  // L'opacità segue solo il contenuto: sparisce mentre c'è testo scritto,
  // indipendentemente dal fatto che l'etichetta sia salita o no.
  const hasValue = Boolean(value);
  const opacityAnim = useRef(new Animated.Value(hasValue ? 0 : 1)).current;

  useEffect(() => {
    Animated.timing(opacityAnim, {
      toValue: hasValue ? 0 : 1,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [opacityAnim, hasValue]);

  const borderColor = error ? T.danger : focused ? T.accent : T.line;
  const accentColor = error ? T.danger : focused ? T.accent : T.sub;

  return (
    <View style={{ marginBottom: 10, width: "100%" }}>
      <View
        style={{
          position: "relative",
          width: "100%",
          justifyContent: "center",
          borderRadius: 18,
          borderWidth: focused || error ? 2 : 1,
          borderColor,
          height: 60,
          backgroundColor: T.dark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.7)",
        }}
      >
        <Animated.Text
          // pointerEvents none: la label non deve rubare il tap all'input
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 16,
            top: 21,
            fontSize: 16,
            fontFamily: FONT.bold,
            color: accentColor,
            opacity: opacityAnim,
            // L'etichetta rimpicciolisce restando ancorata a sinistra (allineata al testo).
            transformOrigin: "left center",
            // Il rimpicciolimento/spostamento è transform (translateY + scale)
            // invece di top/fontSize animati: quelli non sono supportati dal
            // native animated module, e mischiare driver JS e nativo sullo
            // stesso nodo fa crashare Reanimated ("moved to native earlier").
            transform: [
              {
                translateY: positionAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -11] }),
              },
              {
                scale: positionAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.75] }),
              },
            ],
          }}
        >
          {label}
        </Animated.Text>

        <Animated.View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 21,
            height: 22,
            transform: [
              {
                translateY: positionAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 10] }),
              },
            ],
          }}
        >
          <TextInput
            value={value}
            secureTextEntry={isPassword && !revealed}
            selectionColor={T.accent}
            style={{
              fontSize: 17,
              fontFamily: FONT.bold,
              height: 22,
              paddingVertical: 0,
              paddingHorizontal: 16,
              color: T.ink,
            }}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            {...rest}
          />
        </Animated.View>

        {isPassword && (
          <Pressable
            onPress={toggleRevealed}
            hitSlop={8}
            style={{ position: "absolute", right: 14, top: 18 }}
          >
            <Animated.View style={{ transform: [{ scale: eyeScale }] }}>
              {revealed ? (
                <EyeOff size={20} color={T.sub} />
              ) : (
                <Eye size={20} color={T.sub} />
              )}
            </Animated.View>
          </Pressable>
        )}
      </View>

      {/* Riga di errore, come i <p className="text-red-500"> della webapp */}
      {error ? (
        <Text style={{ marginTop: 4, marginLeft: 4, fontFamily: FONT.bold, fontSize: 13, color: T.danger }}>{error}</Text>
      ) : null}
    </View>
  );
}
