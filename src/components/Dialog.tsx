import { StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { Pressable } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";
import GlassSurface from "./GlassSurface";

/** Contenitore in vetro dei dialoghi (usato dentro BubbleModal). */
export function DialogCard({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const { tokens: t } = useTheme();
  return (
    <View
      style={[
        {
          width: "100%",
          overflow: "hidden",
          borderRadius: 28,
          padding: 22,
          borderWidth: 1,
          borderColor: t.glassBorder,
          backgroundColor: t.dark ? "rgba(30,30,34,0.55)" : "rgba(255,255,255,0.55)",
        },
        style,
      ]}
    >
      {/* La card è vetro nativo (Liquid Glass su iOS 26+); lo sfondo scuro
          dietro al dialogo è il blur di BubbleModal. */}
      <GlassSurface
        style={StyleSheet.absoluteFill}
        colorScheme={t.dark ? "dark" : "light"}
        tint={t.dark ? "dark" : "light"}
        intensity={90}
      />
      {children}
    </View>
  );
}

export function DialogTitle({ children }: { children: React.ReactNode }) {
  const { tokens: t } = useTheme();
  return (
    <Text style={{ fontFamily: FONT.black, fontSize: 22, color: t.ink, marginBottom: 14 }}>{children}</Text>
  );
}

export function DialogText({ children }: { children: React.ReactNode }) {
  const { tokens: t } = useTheme();
  return (
    <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: t.sub, marginBottom: 16, lineHeight: 21 }}>
      {children}
    </Text>
  );
}

export function DialogLabel({ children }: { children: React.ReactNode }) {
  const { tokens: t } = useTheme();
  return (
    <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: t.sub, marginBottom: 8, letterSpacing: 0.3 }}>
      {children}
    </Text>
  );
}

export function DialogInput(props: TextInputProps) {
  const { tokens: t } = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.sub}
      {...props}
      style={[
        {
          fontFamily: FONT.semibold,
          fontSize: 16,
          color: t.ink,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.line,
          backgroundColor: t.dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.7)",
          paddingHorizontal: 16,
          paddingVertical: 12,
          marginBottom: 14,
        },
        props.style,
      ]}
    />
  );
}

/** Coppia di bottoni Annulla / conferma. `danger` colora la conferma di rosso. */
export function DialogButtons({
  onCancel,
  onConfirm,
  cancelLabel = "Annulla",
  confirmLabel,
  danger,
  confirmDisabled,
}: {
  onCancel: () => void;
  onConfirm: () => void;
  cancelLabel?: string;
  confirmLabel: string;
  danger?: boolean;
  confirmDisabled?: boolean;
}) {
  const { tokens: t } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <Pressable
        onPress={onCancel}
        style={{
          flex: 1,
          height: 48,
          borderRadius: 24,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.dark ? "rgba(255,255,255,0.10)" : "rgba(23,23,26,0.07)",
        }}
      >
        <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }}>{cancelLabel}</Text>
      </Pressable>
      <Pressable
        onPress={onConfirm}
        disabled={confirmDisabled}
        style={{
          flex: 1,
          height: 48,
          borderRadius: 24,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: danger ? t.danger : t.selBg,
          opacity: confirmDisabled ? 0.4 : 1,
        }}
      >
        <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: danger ? "#FFFFFF" : t.selInk }}>
          {confirmLabel}
        </Text>
      </Pressable>
    </View>
  );
}
