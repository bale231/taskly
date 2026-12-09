import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";
import Avatar from "./Avatar";
import GlassSurface from "./GlassSurface";
import HighlightText from "./HighlightText";

/** Riga persona: avatar, nome, @username e azioni a destra (children). */
export default function PersonRow({
  name,
  username,
  picture,
  highlight = "",
  children,
}: {
  name: string;
  username?: string;
  picture?: string | null;
  highlight?: string;
  children?: React.ReactNode;
}) {
  const { tokens: t } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        borderRadius: 24,
        padding: 12,
        overflow: "hidden",
      }}
    >
      <GlassSurface style={StyleSheet.absoluteFill} colorScheme={t.dark ? "dark" : "light"} tint={t.dark ? "dark" : "light"} intensity={70} />
      <Avatar picture={picture} />
      <View style={{ flex: 1 }}>
        <HighlightText
          text={name}
          highlight={highlight}
          numberOfLines={1}
          style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }}
        />
        {username ? (
          <HighlightText
            text={`@${username}`}
            highlight={highlight}
            numberOfLines={1}
            style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub }}
          />
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Messaggio centrato per gli stati vuoti. */
export function EmptyNote({ children }: { children: React.ReactNode }) {
  const { tokens: t } = useTheme();
  return (
    <View
      style={{
        marginTop: 24,
        borderRadius: 24,
        padding: 24,
        overflow: "hidden",
      }}
    >
      <GlassSurface style={StyleSheet.absoluteFill} colorScheme={t.dark ? "dark" : "light"} tint={t.dark ? "dark" : "light"} intensity={70} />
      <Text style={{ fontFamily: FONT.bold, fontSize: 16, textAlign: "center", color: t.sub }}>{children}</Text>
    </View>
  );
}
