import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { getCurrentUserJWT } from "../api/auth";
import {
  acceptFriendRequest,
  fetchFriendRequests,
  rejectFriendRequest,
  type FriendRequest,
} from "../api/friends";
import PaperBackdrop from "../components/PaperBackdrop";
import PersonRow, { EmptyNote } from "../components/PersonRow";
import RoundAction from "../components/RoundAction";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";
import type { RootStackParamList } from "../navigation/types";
import { getAppCache, setAppCache } from "../services/storage";

type Props = NativeStackScreenProps<RootStackParamList, "FriendRequests">;

/** Richieste di amicizia in arrivo: Accetta / Rifiuta (ottimistico). */
export default function FriendRequestsScreen(_props: Props) {
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const loadRequests = useCallback(
    async (hadCache: boolean) => {
      if (!hadCache) setLoading(true);
      try {
        const data = await fetchFriendRequests();
        setRequests(data);
        const user = await getCurrentUserJWT();
        if (user) setAppCache("friendRequests", data, user.username ?? user.email ?? "unknown");
      } catch (err) {
        console.error("Errore caricamento richieste:", err);
        if (!hadCache) showAlert("error", "Errore nel caricamento delle richieste");
      } finally {
        setLoading(false);
      }
    },
    [showAlert]
  );

  useEffect(() => {
    const init = async () => {
      // Richieste già scaricate dal prefetch: mostrate subito, poi un fetch
      // silenzioso in background le aggiorna.
      const user = await getCurrentUserJWT();
      const cached = user
        ? getAppCache<FriendRequest[]>("friendRequests", user.username ?? user.email ?? "unknown")
        : null;
      if (cached) {
        setRequests(cached);
        setLoading(false);
      }
      loadRequests(!!cached);
    };
    init();
  }, [loadRequests]);

  const handleAccept = async (request: FriendRequest) => {
    setRequests((prev) => prev.filter((r) => r.id !== request.id));
    showAlert("success", "Richiesta accettata");
    try {
      await acceptFriendRequest(request.id);
    } catch (err) {
      console.error("Errore accettazione richiesta:", err);
      showAlert("error", "Errore nell'accettare la richiesta");
    }
  };

  const handleReject = async (request: FriendRequest) => {
    setRequests((prev) => prev.filter((r) => r.id !== request.id));
    showAlert("success", "Richiesta rifiutata");
    try {
      await rejectFriendRequest(request.id);
    } catch (err) {
      console.error("Errore rifiuto richiesta:", err);
      showAlert("error", "Errore nel rifiutare la richiesta");
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
      >
        <PaperBackdrop />
        {loading ? (
          <ActivityIndicator size="large" color={t.ink} style={{ marginTop: 24 }} />
        ) : requests.length === 0 ? (
          <EmptyNote>Nessuna richiesta di amicizia in sospeso</EmptyNote>
        ) : (
          <View style={{ gap: 10 }}>
            {requests.map((request) => {
              const sender = request.from_user ?? request.sender;
              return (
                <PersonRow
                  key={request.id}
                  name={sender?.full_name || sender?.username || "Utente sconosciuto"}
                  username={sender?.username}
                  picture={sender?.profile_picture}
                >
                  <RoundAction icon="checkmark" tone="success" label="Accetta" onPress={() => handleAccept(request)} />
                  <RoundAction icon="xmark" tone="danger" label="Rifiuta" onPress={() => handleReject(request)} />
                </PersonRow>
              );
            })}
          </View>
        )}
      </ScrollView>

    </View>
  );
}
