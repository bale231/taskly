import { SymbolView, type SFSymbol } from "expo-symbols";
import { Pressable } from "react-native";
import { useTheme } from "../context/ThemeContext";

/** Bottone tondo con icona (accetta, rifiuta, rimuovi, aggiungi...). */
export default function RoundAction({
  icon,
  tone,
  onPress,
  label,
}: {
  icon: SFSymbol;
  tone: "success" | "danger" | "neutral";
  onPress: () => void;
  label: string;
}) {
  const { tokens: t } = useTheme();
  const color = tone === "success" ? t.success : tone === "danger" ? t.danger : t.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={6}
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color + "1F",
        borderWidth: 1,
        borderColor: color + "40",
      }}
    >
      <SymbolView name={icon} size={17} weight="bold" tintColor={color} />
    </Pressable>
  );
}
