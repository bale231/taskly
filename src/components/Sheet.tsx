import { SymbolView, type SFSymbol } from "expo-symbols";
import { useContext, useMemo, useRef } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { withSpring } from "react-native-reanimated";
import { SheetDragContext } from "./BubbleModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";
import GlassSurface from "./GlassSurface";

/**
 * Sheet dal basso in vetro nativo, da usare dentro <BubbleModal variant="bottom">
 * (dietro c'è lo sfondo sfocato scuro; il vetro è solo la card). Angoli
 * superiori 34, maniglia, padding inferiore che rispetta la safe area.
 */
export function SheetCard({
  children,
  style,
  maxHeight,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
  maxHeight?: number;
}) {
  const { tokens: t } = useTheme();
  const insets = useSafeAreaInsets();
  // La maniglia in cima serve davvero: trascinandola verso il basso lo
  // sheet segue il dito e, oltre una soglia o con uno scatto, si chiude.
  const drag = useContext(SheetDragContext);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_, g) => {
          const d = dragRef.current;
          if (d) d.dragY.value = g.dy > 0 ? g.dy : g.dy * 0.1;
        },
        onPanResponderRelease: (_, g) => {
          const d = dragRef.current;
          if (!d) return;
          if (g.dy > 90 || g.vy > 0.8) d.close();
          else d.dragY.value = withSpring(0, { damping: 18, stiffness: 220 });
        },
        onPanResponderTerminate: () => {
          const d = dragRef.current;
          if (d) d.dragY.value = withSpring(0, { damping: 18, stiffness: 220 });
        },
      }),
    []
  );
  return (
    <View
      style={[
        {
          width: "100%",
          overflow: "hidden",
          borderTopLeftRadius: 34,
          borderTopRightRadius: 34,
          paddingTop: 8,
          paddingHorizontal: 20,
          paddingBottom: Math.max(insets.bottom, 16) + 6,
          maxHeight,
          backgroundColor: t.dark ? "rgba(28,28,34,0.6)" : "rgba(255,255,255,0.5)",
        },
        style,
      ]}
    >
      <GlassSurface
        style={StyleSheet.absoluteFill}
        colorScheme={t.dark ? "dark" : "light"}
        tint={t.dark ? "dark" : "light"}
        intensity={95}
      />
      {/* Zona di presa ampia (tutta la larghezza, 34pt) attorno alla pillola. */}
      <View
        {...pan.panHandlers}
        accessibilityLabel="Trascina in basso per chiudere"
        style={{ marginTop: -8, paddingTop: 8, paddingBottom: 14, marginHorizontal: -20, alignItems: "center" }}
      >
        <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: t.bar }} />
      </View>
      {children}
    </View>
  );
}

export function SheetTitle({ children, size = 26 }: { children: React.ReactNode; size?: number }) {
  const { tokens: t } = useTheme();
  return (
    <Text style={{ fontFamily: FONT.black, fontSize: size, color: t.ink, letterSpacing: -0.5 }} numberOfLines={1}>
      {children}
    </Text>
  );
}

export function SheetSub({ children }: { children: React.ReactNode }) {
  const { tokens: t } = useTheme();
  return <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: t.sub, marginTop: 2 }}>{children}</Text>;
}

export function SheetCaption({ children }: { children: React.ReactNode }) {
  const { tokens: t } = useTheme();
  return (
    <Text
      style={{
        fontFamily: FONT.extrabold,
        fontSize: 11,
        letterSpacing: 0.8,
        textTransform: "uppercase",
        color: t.sub,
        marginTop: 16,
        marginBottom: 8,
      }}
    >
      {children}
    </Text>
  );
}

/** Bottone tondo di vetro con un simbolo SF (chiudi, azioni...). */
export function GlassCircle({
  icon,
  onPress,
  size = 38,
  color,
  label,
}: {
  icon: SFSymbol;
  onPress: () => void;
  size?: number;
  color?: string;
  label: string;
}) {
  const { tokens: t } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={6}
      style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
    >
      <GlassSurface
        style={StyleSheet.absoluteFill}
        colorScheme={t.dark ? "dark" : "light"}
        tint={t.dark ? "dark" : "light"}
        intensity={80}
        isInteractive
      />
      <SymbolView name={icon} size={size * 0.44} weight="bold" tintColor={color ?? t.ink} />
    </Pressable>
  );
}

/** Pillola piena (inchiostro o colore) per i bottoni principali degli sheet. */
export function SheetButton({
  label,
  onPress,
  color,
  textColor,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  color?: string;
  textColor?: string;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const { tokens: t } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        {
          height: 52,
          borderRadius: 26,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: color ?? t.selBg,
          opacity: disabled ? 0.4 : 1,
        },
        style,
      ]}
    >
      <Text style={{ fontFamily: FONT.black, fontSize: 16, color: textColor ?? (color ? "#FFFFFF" : t.selInk) }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
