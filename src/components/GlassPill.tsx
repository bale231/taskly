import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";
import GlassSurface from "./GlassSurface";

/**
 * Chip a pillola: di Liquid Glass a riposo, piena (inchiostro su carta) quando
 * è attiva, così lo stato selezionato si legge a colpo d'occhio.
 */
export default function GlassPill({
  label,
  active,
  onPress,
  onLongPress,
  height = 44,
  fontSize = 15,
  style,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  height?: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens: t } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[
        {
          height,
          paddingHorizontal: 18,
          borderRadius: height / 2,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: active ? t.selBg : undefined,
        },
        style,
      ]}
    >
      {!active && (
        <GlassSurface
          style={StyleSheet.absoluteFill}
          colorScheme={t.dark ? "dark" : "light"}
          tint={t.dark ? "dark" : "light"}
          intensity={70}
          isInteractive
        />
      )}
      <Text style={{ fontFamily: FONT.extrabold, fontSize, color: active ? t.selInk : t.ink }}>{label}</Text>
    </Pressable>
  );
}
