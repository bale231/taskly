import { SymbolView } from "expo-symbols";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import Avatar from "./Avatar";
import BubbleModal from "./BubbleModal";
import GlassSurface from "./GlassSurface";
import { SheetCard, SheetCaption, SheetTitle } from "./Sheet";
import { fetchFriends, type Friend } from "../api/friends";
import { getListShares, shareList, unshareList } from "../api/sharing";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";

interface ShareListModalProps {
  isOpen: boolean;
  onClose: () => void;
  listId: number;
  listName: string;
  /** Colore della lista, per il chip col nome (default blu). */
  listColor?: string;
}

function friendUser(friend: Friend) {
  return friend.user ?? friend.friend;
}
function friendLabel(friend: Friend): string {
  const user = friendUser(friend);
  return user?.full_name || user?.username || friend.full_name || friend.username || "Utente";
}
function friendUsername(friend: Friend): string | undefined {
  return friendUser(friend)?.username ?? friend.username;
}
function friendPicture(friend: Friend): string | null | undefined {
  return friendUser(friend)?.profile_picture ?? friend.profile_picture;
}
function friendUserId(friend: Friend): number {
  return friendUser(friend)?.id ?? friend.id;
}

/** Condivisione lista: sheet di vetro con ricerca amici e permesso
 * Modifica/Lettura per ogni persona con cui la lista è condivisa. */
export default function ShareListModal({ isOpen, onClose, listId, listName, listColor }: ShareListModalProps) {
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();
  const [friends, setFriends] = useState<Friend[]>([]);
  // user_id -> can_edit per chi ha già accesso.
  const [shared, setShared] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [busyIds, setBusyIds] = useState<number[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setLoading(true);
    Promise.all([fetchFriends(), getListShares(listId)])
      .then(([friendsData, shares]) => {
        setFriends(friendsData);
        setShared(Object.fromEntries(shares.map((s) => [s.user_id, s.can_edit !== false])));
      })
      .catch((err) => console.error("Errore caricamento condivisione:", err))
      .finally(() => setLoading(false));
  }, [isOpen, listId]);

  const withBusy = async (userId: number, fn: () => Promise<void>) => {
    setBusyIds((prev) => [...prev, userId]);
    try {
      await fn();
    } finally {
      setBusyIds((prev) => prev.filter((id) => id !== userId));
    }
  };

  /** Invita o cambia permesso: stessa chiamata, il backend la tratta come
   * "imposta l'accesso"; se rifiuta l'aggiornamento si rifà da zero. */
  const handleSetAccess = (userId: number, canEdit: boolean) =>
    withBusy(userId, async () => {
      try {
        try {
          await shareList(listId, userId, canEdit);
        } catch (err) {
          if (userId in shared) {
            await unshareList(listId, userId);
            await shareList(listId, userId, canEdit);
          } else {
            throw err;
          }
        }
        setShared((prev) => ({ ...prev, [userId]: canEdit }));
      } catch (err) {
        console.error("Errore condivisione lista:", err);
        showAlert("error", "Impossibile aggiornare la condivisione");
      }
    });

  const handleUnshare = (userId: number) =>
    withBusy(userId, async () => {
      try {
        await unshareList(listId, userId);
        setShared((prev) => {
          const next = { ...prev };
          delete next[userId];
          return next;
        });
      } catch (err) {
        console.error("Errore rimozione condivisione:", err);
        showAlert("error", "Impossibile rimuovere la condivisione");
      }
    });

  const visibleFriends = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter((f) => `${friendLabel(f)} ${friendUsername(f) ?? ""}`.toLowerCase().includes(q));
  }, [friends, query]);

  const dot = listPalette(t, listColor).dot;
  const tint = listPalette(t, listColor).tint;

  return (
    <BubbleModal visible={isOpen} onRequestClose={onClose} variant="bottom" contentStyle={{ width: "100%" }}>
      <SheetCard maxHeight={640}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <SheetTitle size={28}>Condividi</SheetTitle>
            <View
              style={{
                alignSelf: "flex-start",
                marginTop: 6,
                maxWidth: "100%",
                height: 26,
                borderRadius: 13,
                paddingHorizontal: 11,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                backgroundColor: tint,
              }}
            >
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: dot }} />
              <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONT.extrabold, fontSize: 13, color: t.ink }}>
                {listName}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={onClose}
            style={{
              minWidth: 76,
              height: 38,
              paddingHorizontal: 18,
              borderRadius: 19,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: t.selBg,
            }}
          >
            <Text style={{ fontFamily: FONT.black, fontSize: 15, color: t.selInk }}>Fine</Text>
          </Pressable>
        </View>

        <View
          style={{
            marginTop: 16,
            height: 44,
            borderRadius: 22,
            overflow: "hidden",
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
          }}
        >
          <GlassSurface
            style={StyleSheet.absoluteFill}
            colorScheme={t.dark ? "dark" : "light"}
            tint={t.dark ? "dark" : "light"}
            intensity={70}
          />
          <SymbolView name="magnifyingglass" size={16} weight="bold" tintColor={t.sub} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Cerca amici"
            placeholderTextColor={t.sub}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, fontFamily: FONT.semibold, fontSize: 15, color: t.ink, paddingVertical: 0 }}
          />
        </View>

        <SheetCaption>Amici</SheetCaption>

        {loading ? (
          <ActivityIndicator size="small" color={t.ink} style={{ marginVertical: 28 }} />
        ) : (
          <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {visibleFriends.length === 0 ? (
              <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: t.sub, textAlign: "center", paddingVertical: 24 }}>
                {friends.length === 0 ? "Nessun amico da invitare" : "Nessun risultato"}
              </Text>
            ) : (
              visibleFriends.map((friend) => {
                const userId = friendUserId(friend);
                const busy = busyIds.includes(userId);
                const isShared = userId in shared;
                const canEdit = shared[userId];
                const username = friendUsername(friend);
                return (
                  <View
                    key={friend.id}
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}
                  >
                    <Avatar picture={friendPicture(friend)} size={40} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontFamily: FONT.extrabold, fontSize: 15, color: t.ink }}>
                        {friendLabel(friend)}
                      </Text>
                      {username ? (
                        <Text numberOfLines={1} style={{ fontFamily: FONT.semibold, fontSize: 12, color: t.sub }}>
                          @{username}
                        </Text>
                      ) : null}
                    </View>

                    {busy ? (
                      <ActivityIndicator size="small" color={t.ink} />
                    ) : isShared ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <Segmented
                          value={canEdit ? "edit" : "read"}
                          onChange={(v) => handleSetAccess(userId, v === "edit")}
                        />
                        <Pressable
                          onPress={() => handleUnshare(userId)}
                          hitSlop={8}
                          accessibilityLabel="Rimuovi accesso"
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 14,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: t.danger + "1F",
                          }}
                        >
                          <SymbolView name="xmark" size={12} weight="heavy" tintColor={t.danger} />
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => handleSetAccess(userId, true)}
                        style={{
                          height: 32,
                          paddingHorizontal: 14,
                          borderRadius: 16,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          backgroundColor: t.accent,
                        }}
                      >
                        <SymbolView name="person.badge.plus" size={14} weight="bold" tintColor="#FFFFFF" />
                        <Text style={{ fontFamily: FONT.black, fontSize: 13, color: "#FFFFFF" }}>Invita</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })
            )}
          </ScrollView>
        )}
      </SheetCard>
    </BubbleModal>
  );
}

/** Controllo a due voci Modifica / Lettura. */
function Segmented({ value, onChange }: { value: "edit" | "read"; onChange: (v: "edit" | "read") => void }) {
  const { tokens: t } = useTheme();
  const opt = (v: "edit" | "read", label: string) => {
    const active = value === v;
    return (
      <Pressable
        key={v}
        onPress={() => !active && onChange(v)}
        style={{
          height: 26,
          paddingHorizontal: 9,
          borderRadius: 13,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: active ? t.selBg : "transparent",
        }}
      >
        <Text style={{ fontFamily: FONT.extrabold, fontSize: 11, color: active ? t.selInk : t.sub }} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  };
  return (
    <View
      style={{
        flexDirection: "row",
        padding: 2,
        borderRadius: 15,
        backgroundColor: t.dark ? "rgba(255,255,255,0.10)" : "rgba(23,23,26,0.07)",
      }}
    >
      {opt("edit", "Modifica")}
      {opt("read", "Lettura")}
    </View>
  );
}
