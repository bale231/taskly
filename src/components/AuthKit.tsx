import { CheckCircle, XCircle } from "lucide-react-native";
import type { ReactNode } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, withTiming } from "react-native-reanimated";
import { FONT, type Tokens } from "../design/tokens";
import GlassSurface from "./GlassSurface";
import PaperBackdrop from "./PaperBackdrop";

/**
 * Pezzi comuni delle schermate di accesso (Login, Registrazione, Password
 * dimenticata/reimpostata). Ricevono sempre i token del tema FISSO della
 * schermata: Login e le password sono chiare, Registrazione è scura,
 * qualunque sia il tema dell'app.
 */

/** Ingresso della card di vetro: solo traslazione, mai opacità (un antenato con
 * opacità animata spegnerebbe il Liquid Glass). */
const cardEntering = () => {
  "worklet";
  return {
    initialValues: { transform: [{ translateY: 32 }] },
    animations: { transform: [{ translateY: withTiming(0, { duration: 520 }) }] },
  };
};

export function AuthScreen({ T, children }: { T: Tokens; children: ReactNode }) {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: T.bg }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, paddingVertical: 56 }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <PaperBackdrop tokens={T} />
      <View style={{ width: "100%", maxWidth: 420, alignSelf: "center" }}>{children}</View>
    </ScrollView>
  );
}

export function AuthHeader({
  T,
  logo,
  title,
  subtitle,
  logoWidth = 220,
}: {
  T: Tokens;
  logo: number;
  title: string;
  subtitle?: string;
  logoWidth?: number;
}) {
  return (
    <Animated.View entering={FadeInDown.duration(420)} style={{ alignItems: "center", marginBottom: 24 }}>
      <Image source={logo} style={{ width: logoWidth, height: logoWidth / 3.2, resizeMode: "contain" }} />
      <Text style={{ marginTop: 22, fontFamily: FONT.black, fontSize: 31, letterSpacing: -0.5, color: T.ink, textAlign: "center" }}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={{ marginTop: 6, fontFamily: FONT.semibold, fontSize: 15, color: T.sub, textAlign: "center" }}>
          {subtitle}
        </Text>
      ) : null}
    </Animated.View>
  );
}

/** Card di Liquid Glass che racchiude i campi. */
export function AuthCard({ T, children }: { T: Tokens; children: ReactNode }) {
  return (
    <Animated.View entering={cardEntering} style={{ borderRadius: 28, overflow: "hidden", padding: 16 }}>
      <GlassSurface
        style={StyleSheet.absoluteFill}
        colorScheme={T.dark ? "dark" : "light"}
        tint={T.dark ? "dark" : "light"}
        intensity={80}
      />
      {children}
    </Animated.View>
  );
}

/** Bottone principale: pillola "inchiostro su carta". */
export function AuthButton({
  T,
  label,
  onPress,
  disabled,
}: {
  T: Tokens;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Animated.View entering={FadeInDown.delay(180).duration(420)}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        style={{
          marginTop: 16,
          height: 56,
          borderRadius: 28,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: T.selBg,
          opacity: disabled ? 0.55 : 1,
          shadowColor: "#000",
          shadowOpacity: T.dark ? 0 : 0.22,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 8 },
        }}
      >
        <Text style={{ fontFamily: FONT.black, fontSize: 17, color: T.selInk }}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Riga di testo cliccabile ("Password dimenticata?", "Registrati"…). */
export function AuthLink({
  T,
  prefix,
  label,
  onPress,
  accent,
}: {
  T: Tokens;
  prefix?: string;
  label: string;
  onPress: () => void;
  accent?: boolean;
}) {
  return (
    <Animated.View entering={FadeInDown.delay(260).duration(420)} style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", minHeight: 44 }}>
      {prefix ? <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: T.sub }}>{prefix} </Text> : null}
      <Pressable onPress={onPress} hitSlop={8} accessibilityRole="link">
        <Text style={{ fontFamily: FONT.black, fontSize: 15, color: accent ? T.accent : T.ink }}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Dialogo di esito (verifica email riuscita/fallita, registrazione completata). */
export function AuthDialog({
  T,
  kind,
  title,
  message,
  buttonLabel,
  onPress,
}: {
  T: Tokens;
  kind: "success" | "error";
  title: string;
  message: string;
  buttonLabel: string;
  onPress: () => void;
}) {
  const color = kind === "success" ? T.success : T.danger;
  return (
    <View style={{ width: "100%", borderRadius: 28, overflow: "hidden", padding: 24, alignItems: "center" }}>
      <GlassSurface
        style={StyleSheet.absoluteFill}
        colorScheme={T.dark ? "dark" : "light"}
        tint={T.dark ? "dark" : "light"}
        intensity={90}
      />
      <View style={{ marginBottom: 14, width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", backgroundColor: color + "26" }}>
        {kind === "success" ? <CheckCircle size={40} color={color} /> : <XCircle size={40} color={color} />}
      </View>
      <Text style={{ marginBottom: 6, fontFamily: FONT.black, fontSize: 21, textAlign: "center", color: T.ink }}>{title}</Text>
      <Text style={{ marginBottom: 20, fontFamily: FONT.semibold, fontSize: 15, lineHeight: 21, textAlign: "center", color: T.sub }}>{message}</Text>
      <Pressable
        onPress={onPress}
        style={{ width: "100%", height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: T.selBg }}
      >
        <Text style={{ fontFamily: FONT.black, fontSize: 16, color: T.selInk }}>{buttonLabel}</Text>
      </Pressable>
    </View>
  );
}
