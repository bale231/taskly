import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { searchUsers, sendFriendRequest, type FriendUser } from "../api/friends";
import PaperBackdrop from "../components/PaperBackdrop";
import PersonRow, { EmptyNote } from "../components/PersonRow";
import RoundAction from "../components/RoundAction";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";

/** Attesa dopo l'ultimo carattere digitato prima di lanciare la ricerca:
 * abbastanza breve da sembrare "live", ma evita una richiesta per ogni
 * singolo tasto mentre l'utente sta ancora scrivendo. */
const SEARCH_DEBOUNCE_MS = 250;

type Props = NativeStackScreenProps<RootStackParamList, "FindUsers">;

/** Ricerca utenti (barra di ricerca nativa) e invio richiesta di amicizia. */
export default function FindUsersScreen({ navigation }: Props) {
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FriendUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [sentIds, setSentIds] = useState<number[]>([]);

  // Tiene traccia della query più recente per cui è partita una richiesta:
  // se una ricerca precedente (più lenta a rispondere) torna dopo una più
  // recente, il suo risultato va scartato invece di sovrascrivere quello
  // giusto.
  const latestQueryRef = useRef("");

  useLayoutEffect(() => {
    navigation.setOptions({
      headerSearchBarOptions: {
        placeholder: "Cerca per username o email",
        placement: "stacked",
        hideWhenScrolling: false,
        autoCapitalize: "none",
        autoFocus: true,
        onChangeText: (e: { nativeEvent: { text: string } }) => setQuery(e.nativeEvent.text),
        onCancelButtonPress: () => setQuery(""),
      },
    });
  }, [navigation]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      // Cancellando l'ultima lettera si torna subito allo stato vuoto,
      // senza aspettare il debounce.
      latestQueryRef.current = "";
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(async () => {
      latestQueryRef.current = trimmed;
      try {
        const data = await searchUsers(trimmed);
        if (latestQueryRef.current === trimmed) setResults(data);
      } catch (err) {
        console.error("Errore ricerca utenti:", err);
        if (latestQueryRef.current === trimmed) showAlert("error", "Errore durante la ricerca");
      } finally {
        if (latestQueryRef.current === trimmed) setLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query, showAlert]);

  const handleSend = async (user: FriendUser) => {
    try {
      await sendFriendRequest(user.id);
      setSentIds((prev) => [...prev, user.id]);
      showAlert("success", `Richiesta inviata a ${user.username}`);
    } catch (err) {
      console.error("Errore invio richiesta:", err);
      showAlert("error", "Errore durante l'invio della richiesta");
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
      >
        <PaperBackdrop />
        {loading ? (
          <ActivityIndicator size="large" color={t.ink} style={{ marginTop: 24 }} />
        ) : results.length === 0 ? (
          <EmptyNote>
            {query.trim() ? "Nessun utente trovato" : "Cerca un utente per aggiungerlo agli amici"}
          </EmptyNote>
        ) : (
          <View style={{ gap: 10 }}>
            {results.map((user) => {
              const alreadySent = sentIds.includes(user.id);
              return (
                <PersonRow
                  key={user.id}
                  name={user.full_name || user.username}
                  username={user.username}
                  picture={user.profile_picture}
                  highlight={query}
                >
                  {alreadySent ? (
                    <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.success }}>Inviata</Text>
                  ) : (
                    <RoundAction icon="plus" tone="success" label="Aggiungi" onPress={() => handleSend(user)} />
                  )}
                </PersonRow>
              );
            })}
          </View>
        )}
      </ScrollView>

    </View>
  );
}
