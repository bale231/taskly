import { SymbolView, type SFSymbol } from "expo-symbols";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BubbleModal from "./BubbleModal";
import GlassSurface from "./GlassSurface";
import { useNotifications, type Notification } from "../context/NotificationContext";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";

const COLLAPSED_COUNT = 2;
/** Distanza (dal bordo destro dello schermo) del centro della campanella
 * nell'intestazione: serve a puntare la freccia del popover. Stima da
 * verificare sul dispositivo. */
const BELL_FROM_RIGHT = 147;

function typeVisual(type: Notification["type"], t: ReturnType<typeof useTheme>["tokens"]): { icon: SFSymbol; color: string } {
  switch (type) {
    case "friend_request":
      return { icon: "person.badge.plus", color: t.accent };
    case "list_modified":
      return { icon: "person.2", color: "#8A63E8" };
    case "update_normal":
      return { icon: "arrow.triangle.2.circlepath", color: t.accent };
    case "update_important":
      return { icon: "exclamationmark.circle", color: t.danger };
    default:
      return { icon: "bell", color: t.sub };
  }
}

/**
 * Notifiche: popover di vetro ancorato alla campanella dell'intestazione
 * (con freccia), sullo sfondo sfocato scuro. Mostra le prime notifiche e
 * "Vedi tutte" per espandere l'elenco.
 */
export default function NotificationPopup() {
  const { notifications, showPopup, setShowPopup, markAsRead, markAllAsRead, deleteNotification } = useNotifications();
  const { tokens: t } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);

  const close = () => {
    setShowPopup(false);
    setTimeout(() => setExpanded(false), 250);
  };

  const popoverWidth = Math.min(330, width - 24);
  const arrowRight = Math.max(24, BELL_FROM_RIGHT - 12 - 7);
  const visible = expanded ? notifications : notifications.slice(0, COLLAPSED_COUNT);
  const hasUnread = notifications.some((n) => !n.read);

  return (
    <BubbleModal
      visible={showPopup}
      onRequestClose={close}
      variant="popover"
      contentStyle={{ width: popoverWidth, marginTop: insets.top + 50 }}
    >
      <View style={{ width: "100%" }}>
        {/* Freccia: punta alla campanella */}
        <View
          style={{
            position: "absolute",
            top: -6,
            right: arrowRight,
            width: 14,
            height: 14,
            borderRadius: 3,
            transform: [{ rotate: "45deg" }],
            backgroundColor: t.dark ? "#2A2A2F" : "#FFFFFF",
          }}
        />
        <View
          style={{
            width: "100%",
            overflow: "hidden",
            borderRadius: 26,
            padding: 10,
            backgroundColor: t.dark ? "rgba(28,28,34,0.6)" : "rgba(255,255,255,0.5)",
          }}
        >
          <GlassSurface
            style={StyleSheet.absoluteFill}
            colorScheme={t.dark ? "dark" : "light"}
            tint={t.dark ? "dark" : "light"}
            intensity={95}
          />

          <View
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 4, paddingBottom: 8 }}
          >
            <Text style={{ fontFamily: FONT.black, fontSize: 17, color: t.ink }}>Notifiche</Text>
            {hasUnread ? (
              <Pressable onPress={markAllAsRead} hitSlop={8}>
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: t.accent }}>Segna lette</Text>
              </Pressable>
            ) : null}
          </View>

          {notifications.length === 0 ? (
            <View style={{ alignItems: "center", paddingVertical: 28, gap: 8 }}>
              <SymbolView name="bell.slash" size={30} tintColor={t.sub} />
              <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: t.sub }}>Nessuna notifica</Text>
            </View>
          ) : (
            <ScrollView style={{ maxHeight: expanded ? 380 : undefined }} showsVerticalScrollIndicator={false}>
              {visible.map((notif) => {
                const { icon, color } = typeVisual(notif.type, t);
                return (
                  <Pressable
                    key={notif.id}
                    onPress={() => !notif.read && markAsRead(notif.id)}
                    style={{
                      flexDirection: "row",
                      alignItems: "flex-start",
                      gap: 10,
                      padding: 10,
                      borderRadius: 18,
                      backgroundColor: notif.read ? "transparent" : t.accent + "17",
                    }}
                  >
                    <View
                      style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: notif.read ? "transparent" : t.accent }}
                    />
                    <View
                      style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: color + "22" }}
                    >
                      <SymbolView name={icon} size={16} weight="bold" tintColor={color} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.ink }}>{notif.title}</Text>
                      <Text style={{ fontFamily: FONT.semibold, fontSize: 13, lineHeight: 18, color: t.sub, marginTop: 1 }}>
                        {notif.message}
                      </Text>
                      <Text style={{ fontFamily: FONT.bold, fontSize: 11, color: t.sub, opacity: 0.8, marginTop: 4 }}>
                        {new Date(notif.created_at).toLocaleString("it-IT", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Text>
                    </View>
                    <Pressable onPress={() => deleteNotification(notif.id)} hitSlop={8} accessibilityLabel="Elimina notifica">
                      <SymbolView name="trash" size={15} weight="semibold" tintColor={t.danger} />
                    </Pressable>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {notifications.length > COLLAPSED_COUNT ? (
            <Pressable onPress={() => setExpanded((e) => !e)} style={{ paddingTop: 10, paddingBottom: 4, alignItems: "center" }}>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: t.accent }}>
                {expanded ? "Mostra meno" : `Vedi tutte (${notifications.length})`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </BubbleModal>
  );
}
