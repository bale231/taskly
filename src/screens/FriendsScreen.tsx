import { confirmThen } from "../services/confirm";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { getCurrentUserJWT } from "../api/auth";
import { fetchFriendRequests, fetchFriends, removeFriend, type Friend } from "../api/friends";
import BubbleModal from "../components/BubbleModal";
import { DialogButtons, DialogCard, DialogTitle } from "../components/Dialog";
import PaperBackdrop from "../components/PaperBackdrop";
import TabBarFade from "../components/TabBarFade";
import PersonRow, { EmptyNote } from "../components/PersonRow";
import RoundAction from "../components/RoundAction";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";
import { useTour } from "../context/TourContext";
import TourTargetView from "../components/TourTargetView";
import { useTourOnFocus } from "../hooks/useTourOnFocus";
import { FONT } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";
import { getAppCache, setAppCache } from "../services/storage";

type Props = NativeStackScreenProps<RootStackParamList, "Friends">;

/** Scheda Amici: elenco con rimozione (con conferma), accesso a "Trova
 * utenti" e alle richieste in sospeso. */
export default function FriendsScreen({ navigation }: Props) {
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();
  const { restartTour, resetAllTours, skipAllTours } = useTour();
  useTourOnFocus("friends");

  const [friends, setFriends] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState(0);
  const [removeConfirmId, setRemoveConfirmId] = useState<number | null>(null);

  const loadFriends = useCallback(
    async (hadCache: boolean) => {
      if (!hadCache) setLoading(true);
      try {
        const [data, requests] = await Promise.all([
          fetchFriends(),
          fetchFriendRequests().catch(() => null),
        ]);
        setFriends(data);
        if (requests) setPending(requests.length);
        const user = await getCurrentUserJWT();
        if (user) {
          const key = user.username ?? user.email ?? "unknown";
          setAppCache("friends", data, key);
          if (requests) setAppCache("friendRequests", requests, key);
        }
      } catch (err) {
        console.error("Errore caricamento amici:", err);
        if (!hadCache) showAlert("error", "Errore nel caricamento degli amici");
      } finally {
        setLoading(false);
      }
    },
    [showAlert]
  );

  useEffect(() => {
    const init = async () => {
      // Amici già scaricati dal prefetch: mostrati subito, poi un fetch
      // silenzioso in background li aggiorna se serve.
      const user = await getCurrentUserJWT();
      const key = user ? (user.username ?? user.email ?? "unknown") : null;
      const cached = key ? getAppCache<Friend[]>("friends", key) : null;
      const cachedRequests = key ? getAppCache<unknown[]>("friendRequests", key) : null;
      if (cachedRequests) setPending(cachedRequests.length);
      if (cached) {
        setFriends(cached);
        setLoading(false);
      }
      loadFriends(!!cached);
    };
    init();
  }, [loadFriends]);

  // Tornando da "Richieste" o "Trova utenti" il conteggio può essere cambiato.
  useFocusEffect(
    useCallback(() => {
      fetchFriendRequests()
        .then((r) => setPending(r.length))
        .catch(() => {});
    }, [])
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      unstable_headerRightItems: () => [
        {
          type: "button",
          label: "Richieste",
          icon: { type: "sfSymbol", name: "person.crop.circle.badge.plus" },
          accessibilityLabel: "Richieste di amicizia",
          badge: pending > 0 ? { value: pending, style: { backgroundColor: "#E5484D" } } : undefined,
          onPress: () => navigation.navigate("FriendRequests"),
        },
        {
          type: "button",
          label: "Trova utenti",
          icon: { type: "sfSymbol", name: "person.badge.plus" },
          accessibilityLabel: "Trova utenti",
          onPress: () => navigation.navigate("FindUsers"),
        },
        {
          type: "menu",
          label: "Altro",
          icon: { type: "sfSymbol", name: "ellipsis" },
          menu: {
            items: [
              {
                type: "action",
                label: "Rivedi la guida di questa pagina",
                icon: { type: "sfSymbol", name: "questionmark.circle" },
                onPress: () => setTimeout(() => restartTour("friends"), 250),
              },
              {
                type: "action",
                label: "Azzera tutte le guide",
                icon: { type: "sfSymbol", name: "arrow.counterclockwise" },
                onPress: () =>
                  confirmThen(
                    { message: "Vuoi azzerare tutte le guide? Riappariranno una per pagina.", confirmLabel: "Azzera guide", dark: t.dark },
                    () => {
                      resetAllTours();
                      showAlert("success", "Guide azzerate: riappariranno una per pagina alla prossima apertura.");
                    }
                  ),
              },
              {
                type: "action",
                label: "Salta tutte le guide",
                icon: { type: "sfSymbol", name: "forward.end" },
                onPress: () =>
                  confirmThen(
                    { message: "Vuoi saltare tutte le guide? Non ne apparirà più nessuna.", confirmLabel: "Salta guide", dark: t.dark },
                    () => {
                      skipAllTours();
                      showAlert("success", "Guide saltate: non ne apparirà più nessuna. Le rivedi dal menù ⋯ di ogni pagina.");
                    }
                  ),
              },
            ],
          },
        },
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, pending]);

  const handleRemove = async (id: number) => {
    setFriends((prev) => prev.filter((f) => f.id !== id));
    showAlert("success", "Amico rimosso");
    try {
      await removeFriend(id);
    } catch (err) {
      console.error("Errore rimozione amico:", err);
      showAlert("error", "Errore nella rimozione dell'amico");
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadFriends(true);
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.sub} />}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
      >
        <PaperBackdrop />
        {pending > 0 && (
          <Pressable
            onPress={() => navigation.navigate("FriendRequests")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              borderRadius: 22,
              padding: 14,
              marginBottom: 14,
              backgroundColor: t.selBg,
            }}
          >
            <SymbolView name="person.crop.circle.badge.plus" size={22} tintColor={t.selInk} />
            <Text style={{ flex: 1, fontFamily: FONT.extrabold, fontSize: 16, color: t.selInk }}>
              {pending === 1 ? "1 richiesta in sospeso" : `${pending} richieste in sospeso`}
            </Text>
            <SymbolView name="chevron.right" size={14} weight="bold" tintColor={t.selInk} />
          </Pressable>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={t.ink} style={{ marginTop: 24 }} />
        ) : friends.length === 0 ? (
          <EmptyNote>Non hai ancora nessun amico</EmptyNote>
        ) : (
          <View style={{ gap: 10 }}>
            {friends.map((friend, idx) => {
              const person = friend.user ?? friend.friend;
              const displayName =
                person?.full_name || friend.full_name || person?.username || friend.username || "Utente";
              return (
                <TourTargetView key={friend.id} targetId="friends-first-row" enabled={idx === 0}>
                <PersonRow
                  name={displayName}
                  username={person?.username || friend.username}
                  picture={person?.profile_picture ?? friend.profile_picture}
                >
                  <RoundAction
                    icon="person.badge.minus"
                    tone="danger"
                    label="Rimuovi amico"
                    onPress={() => setRemoveConfirmId(friend.id)}
                  />
                </PersonRow>
                </TourTargetView>
              );
            })}
          </View>
        )}
      </ScrollView>
      <TabBarFade />


      <BubbleModal
        visible={removeConfirmId !== null}
        onRequestClose={() => setRemoveConfirmId(null)}
        contentStyle={{ width: "100%", maxWidth: 340 }}
      >
        <DialogCard>
          <DialogTitle>Rimuovere questo amico?</DialogTitle>
          <DialogButtons
            confirmLabel="Rimuovi"
            danger
            onCancel={() => setRemoveConfirmId(null)}
            onConfirm={() => {
              if (removeConfirmId !== null) handleRemove(removeConfirmId);
              setRemoveConfirmId(null);
            }}
          />
        </DialogCard>
      </BubbleModal>
    </View>
  );
}
