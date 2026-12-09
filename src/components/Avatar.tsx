import { SymbolView } from "expo-symbols";
import { Image, View } from "react-native";
import { useTheme } from "../context/ThemeContext";

export const AVATAR_BASE_URL = "https://bale231.pythonanywhere.com";

/** Foto profilo tonda (URL relativi prefissati col dominio del backend). */
export default function Avatar({ picture, size = 44 }: { picture?: string | null; size?: number }) {
  const { tokens: t } = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: t.dark ? "rgba(255,255,255,0.10)" : "rgba(23,23,26,0.07)",
      }}
    >
      {picture ? (
        <Image
          source={{ uri: picture.startsWith("http") ? picture : `${AVATAR_BASE_URL}${picture}` }}
          style={{ width: size, height: size }}
        />
      ) : (
        <SymbolView name="person.fill" size={size * 0.5} tintColor={t.sub} />
      )}
    </View>
  );
}
