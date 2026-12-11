import * as ImagePicker from "expo-image-picker";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useEffect, useLayoutEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  deactivateAccount,
  getCurrentUserJWT,
  logout,
  requestPasswordReset,
  sendVerificationEmail,
  updateNotificationPreferences,
  updateProfile,
} from "../api/auth";
import Avatar from "../components/Avatar";
import BubbleModal from "../components/BubbleModal";
import GlassSurface from "../components/GlassSurface";
import NativeSwitch from "../components/NativeSwitch";
import PaperBackdrop from "../components/PaperBackdrop";
import TabBarFade from "../components/TabBarFade";
import { GlassCircle, SheetButton, SheetCard, SheetSub, SheetTitle } from "../components/Sheet";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";
import { useTour } from "../context/TourContext";
import TourTargetView from "../components/TourTargetView";
import { useTourOnFocus } from "../hooks/useTourOnFocus";
import { FONT } from "../design/tokens";
import { navigationRef } from "../navigation/navigationRef";
import type { RootStackParamList } from "../navigation/types";
import { confirmDestructive, confirmThen } from "../services/confirm";
import { getAnyAppCache, setAppCache } from "../services/storage";

type Props = NativeStackScreenProps<RootStackParamList, "Profile">;

interface ProfileUser {
  username: string;
  email: string;
  profile_picture: string | null;
  push_notifications_enabled?: boolean;
}

function Row({
  icon,
  color,
  text,
  onPress,
  danger,
  trailing,
  disabled,
  chevron,
}: {
  icon: SFSymbol;
  /** Colore del quadratino dell'icona. */
  color: string;
  text: string;
  onPress?: () => void;
  danger?: boolean;
  trailing?: React.ReactNode;
  disabled?: boolean;
  chevron?: boolean;
}) {
  const { tokens: t } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, height: 56, opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: color }}>
        <SymbolView name={icon} size={17} weight="semibold" tintColor="#FFFFFF" />
      </View>
      <Text style={{ flex: 1, fontFamily: FONT.bold, fontSize: 16, color: danger ? t.danger : t.ink }} numberOfLines={1}>
        {text}
      </Text>
      {trailing}
      {chevron ? <SymbolView name="chevron.right" size={13} weight="bold" tintColor={t.sub} /> : null}
    </Pressable>
  );
}

function Sep() {
  const { tokens: t } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, marginLeft: 58, backgroundColor: t.line }} />;
}

/**
 * Il polyfill `fetch`/FormData di Expo SDK 57 ha sostituito quello di React
 * Native: il vecchio pattern `formData.append("x", { uri, name, type })` non
 * viene più convertito in un part valido (lancia "Unsupported FormDataPart
 * implementation", perché il loro convertFormData accetta solo `string` o
 * `Blob` reali, non l'oggetto proprietario `{uri}` di RN). Bisogna quindi
 * leggere il file locale e ottenere un vero Blob prima di allegarlo.
 */
async function uriToBlob(uri: string, fallbackName: string, fallbackType: string): Promise<Blob> {
  const res = await fetch(uri);
  const rawBlob = await res.blob();
  // `Blob.type` è un getter nativo, non scrivibile: per garantire il MIME
  // type corretto (spesso assente/generico sui file locali) va ricostruito
  // un nuovo Blob invece di mutare quello esistente.
  const blob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: fallbackType });
  // @ts-expect-error: `name` non è nell'interfaccia Blob standard, ma il
  // convertFormData di Expo lo legge per l'header Content-Disposition.
  blob.name = fallbackName;
  return blob;
}

/**
 * Port di src/pages/Profile.tsx della webapp: avatar, modifica
 * username/email, notifiche push, reset password, disattivazione account,
 * logout.
 *
 * Non portato: la vera attivazione delle notifiche push (richiede
 * @react-native-firebase e configurazione FCM nativa, fuori scope). Il
 * toggle qui aggiorna solo la preferenza sul backend, senza registrare un
 * token push reale — nessuna notifica arriverà finché quella parte non
 * viene implementata.
 */
export default function ProfileScreen({ navigation }: Props) {
  const { theme, setTheme, tokens: t } = useTheme();
  const isDark = theme === "dark";
  const { showAlert } = useAlert();
  const { resetAllTours, skipAllTours, restartTour } = useTour();
  useTourOnFocus("profile");
  const [user, setUser] = useState<ProfileUser | null>(null);
  const [loading, setLoading] = useState(true);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [showEdit, setShowEdit] = useState(false);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [avatarAsset, setAvatarAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [clearPicture, setClearPicture] = useState(false);

  const [pushEnabled, setPushEnabled] = useState(true);
  const [togglingPush, setTogglingPush] = useState(false);

  const [showResetModal, setShowResetModal] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);

  const applyUser = (data: ProfileUser) => {
    setUser(data);
    setUsername(data.username);
    setEmail(data.email);
    setAvatarUri(data.profile_picture);
    setPushEnabled(data.push_notifications_enabled ?? true);
  };

  const loadUser = async (hadCache: boolean) => {
    const data = await getCurrentUserJWT();
    if (data) {
      applyUser(data);
      await setAppCache("profile", data, data.username ?? data.email ?? "unknown");
    }
    if (!hadCache) setLoading(false);
  };

  useEffect(() => {
    const init = async () => {
      // Profilo già scaricato dal prefetch globale (login/avvio app):
      // mostrato subito, poi un fetch silenzioso in background lo aggiorna.
      const cached = await getAnyAppCache<ProfileUser>("profile");
      if (cached) {
        applyUser(cached);
        setLoading(false);
      }
      loadUser(!!cached);
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showAlert("error", "Serve il permesso per accedere alle foto");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
      allowsEditing: true,
      aspect: [1, 1],
    });

    if (result.canceled || !result.assets[0]) return;

    const asset = result.assets[0];
    setAvatarAsset(asset);
    setAvatarUri(asset.uri);
    setClearPicture(false);

    try {
      // Sincronizza subito col backend, come nella webapp (optimistic + background sync).
      const blob = await uriToBlob(
        asset.uri,
        asset.fileName ?? "avatar.jpg",
        asset.mimeType ?? "image/jpeg"
      );
      const formData = new FormData();
      formData.append("username", username);
      formData.append("email", email);
      formData.append("profile_picture", blob, asset.fileName ?? "avatar.jpg");

      const res = await updateProfile(formData);
      if (res.ok) {
        showAlert("success", "Immagine aggiornata con successo");
      } else {
        console.error("Upload immagine profilo fallito:", res.status, res);
        showAlert("error", res.error || res.message || "Errore durante l'upload dell'immagine");
      }
    } catch (err: any) {
      console.error("Upload immagine profilo, errore:", err);
      showAlert("error", `Errore upload: ${err?.message || String(err)}`);
    }
  };

  const handleRemoveImage = () => {
    setAvatarUri(null);
    setAvatarAsset(null);
    setClearPicture(true);
    showAlert("success", "Immagine rimossa con successo");

    const formData = new FormData();
    formData.append("username", username);
    formData.append("email", email);
    formData.append("clear_picture", "true");
    updateProfile(formData).catch((err) => {
      console.error("Rimozione immagine profilo fallita:", err);
      showAlert("error", "Errore durante la rimozione dell'immagine");
    });
  };

  const handleSave = async () => {
    setShowEdit(false);

    try {
      const formData = new FormData();
      formData.append("username", username);
      formData.append("email", email);
      if (avatarAsset) {
        const blob = await uriToBlob(
          avatarAsset.uri,
          avatarAsset.fileName ?? "avatar.jpg",
          avatarAsset.mimeType ?? "image/jpeg"
        );
        formData.append("profile_picture", blob, avatarAsset.fileName ?? "avatar.jpg");
      }
      if (clearPicture) formData.append("clear_picture", "true");

      const res = await updateProfile(formData);
      if (res.ok) {
        showAlert("success", "Profilo aggiornato con successo");
      } else {
        console.error("Aggiornamento profilo fallito:", res.status, res);
        showAlert("error", res.error || res.message || "Errore nell'aggiornamento del profilo");
      }
    } catch (err: any) {
      console.error("Aggiornamento profilo, errore:", err);
      showAlert("error", `Errore: ${err?.message || String(err)}`);
    }

    setAvatarAsset(null);
    setClearPicture(false);
  };

  const handleTogglePush = async () => {
    const newValue = !pushEnabled;
    setTogglingPush(true);
    try {
      const res = await updateNotificationPreferences(newValue);
      if (res.error) {
        showAlert("error", res.message || "Errore nell'aggiornamento preferenze");
      } else {
        setPushEnabled(newValue);
        showAlert(
          "success",
          newValue
            ? "Preferenza salvata. Nota: le notifiche push native non sono ancora attive in questa app."
            : "Notifiche push disattivate"
        );
      }
    } catch {
      showAlert("error", "Errore durante l'operazione");
    } finally {
      setTogglingPush(false);
    }
  };

  const handleRequestPasswordReset = async () => {
    setShowResetModal(false);
    try {
      const { ok, data } = await requestPasswordReset(email);
      if (ok) {
        showAlert("success", "Email di reset password inviata! Controlla la tua casella di posta.");
      } else {
        showAlert("error", data.message || "Errore nell'invio dell'email");
      }
    } catch {
      showAlert("error", "Errore di connessione");
    }
  };

  const handleDeactivate = async () => {
    const ok = await confirmDestructive({
      message: "Sei sicuro di voler disattivare il tuo account?",
      confirmLabel: "Disattiva account",
      dark: t.dark,
    });
    if (!ok) return;
    const res = await deactivateAccount();
    if (res.message === "Account disattivato") {
      showAlert("success", "Account disattivato correttamente.");
      setTimeout(async () => {
        await logout();
        navigationRef.reset({ index: 0, routes: [{ name: "Login" }] });
      }, 2000);
    } else {
      showAlert("error", "Errore nella disattivazione dell'account");
    }
  };

  const handleLogout = async () => {
    const ok = await confirmDestructive({
      message: "Vuoi uscire dall'account?",
      confirmLabel: "Esci",
      dark: t.dark,
    });
    if (!ok) return;
    await logout();
    navigationRef.reset({ index: 0, routes: [{ name: "Login" }] });
  };

  const handleResendVerification = async () => {
    setSendingVerification(true);
    try {
      const res = await sendVerificationEmail();
      if (res?.error) showAlert("error", res.error);
      else showAlert("success", res?.message || "Email di verifica inviata! Controlla la tua casella di posta.");
    } catch {
      showAlert("error", "Errore di connessione");
    } finally {
      setSendingVerification(false);
    }
  };

  // Menù ⋯ dell'intestazione: rivedere la guida di questa pagina o azzerarle tutte.
  useLayoutEffect(() => {
    navigation.setOptions({
      unstable_headerRightItems: () => [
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
                onPress: () => setTimeout(() => restartTour("profile"), 250),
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
  }, [navigation]);

  const cancelEdit = () => {
    setShowEdit(false);
    if (user) {
      setUsername(user.username);
      setEmail(user.email);
    }
  };

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
        <ActivityIndicator size="large" color={t.ink} />
      </View>
    );
  }

  const card = {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: t.glassBorder,
    backgroundColor: t.glass,
    overflow: "hidden" as const,
  };
  const inputStyle = {
    fontFamily: FONT.bold,
    fontSize: 16,
    color: t.ink,
    borderRadius: 16,
    backgroundColor: t.dark ? "rgba(255,255,255,0.08)" : "rgba(23,23,26,0.05)",
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 14,
  };
  const label = { fontFamily: FONT.extrabold, fontSize: 12, color: t.sub, marginBottom: 6, marginLeft: 4 };
  const glassTint = t.dark ? "rgba(28,28,34,0.6)" : "rgba(255,255,255,0.5)";

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 18 }}
      >
        <PaperBackdrop />

        {/* Scheda del profilo: foto, nome, email, due azioni. */}
        <TourTargetView targetId="profile-card">
        <View style={{ borderRadius: 30, overflow: "hidden", padding: 18, alignItems: "center", backgroundColor: glassTint }}>
          <GlassSurface
            style={StyleSheet.absoluteFill}
            colorScheme={t.dark ? "dark" : "light"}
            tint={t.dark ? "dark" : "light"}
            intensity={90}
          />
          <Pressable onPress={handlePickImage} accessibilityLabel="Cambia foto profilo">
            <Avatar picture={avatarUri} size={96} />
            <View
              style={{
                position: "absolute",
                right: -2,
                bottom: -2,
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: t.selBg,
                borderWidth: 3,
                borderColor: t.dark ? "#2A2A2F" : "#FFFFFF",
              }}
            >
              <SymbolView name="camera.fill" size={14} tintColor={t.selInk} />
            </View>
          </Pressable>
          <Text style={{ fontFamily: FONT.black, fontSize: 24, letterSpacing: -0.4, color: t.ink, marginTop: 12 }} numberOfLines={1}>
            {user?.username ?? username}
          </Text>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: t.sub, marginTop: 2, marginBottom: 16 }} numberOfLines={1}>
            {user?.email ?? email}
          </Text>
          <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
            <Pressable
              onPress={() => setShowEdit(true)}
              style={{ flex: 1, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: t.selBg }}
            >
              <Text style={{ fontFamily: FONT.black, fontSize: 15, color: t.selInk }}>Modifica</Text>
            </Pressable>
            <Pressable
              onPress={() => setShowResetModal(true)}
              style={{ flex: 1, height: 44, borderRadius: 22, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
            >
              <GlassSurface
                style={StyleSheet.absoluteFill}
                colorScheme={t.dark ? "dark" : "light"}
                tint={t.dark ? "dark" : "light"}
                intensity={80}
                isInteractive
              />
              <Text style={{ fontFamily: FONT.black, fontSize: 15, color: t.ink }}>Password</Text>
            </Pressable>
          </View>
        </View>

        </TourTargetView>

        {/* Preferenze e aiuto */}
        <TourTargetView targetId="profile-settings">
        <View style={card}>
          <Row
            icon={isDark ? "moon.fill" : "sun.max.fill"}
            color="#6A43D4"
            text="Tema scuro"
            trailing={<NativeSwitch value={isDark} onValueChange={(v) => setTheme(v ? "dark" : "light")} />}
          />
          <Sep />
          <Row
            icon={pushEnabled ? "bell.fill" : "bell.slash"}
            color="#C93A4B"
            text="Notifiche push"
            trailing={<NativeSwitch value={pushEnabled} onValueChange={handleTogglePush} disabled={togglingPush} />}
          />
          <Sep />
          <Row
            icon="envelope.badge"
            color={t.accent}
            text="Invia di nuovo la verifica email"
            onPress={handleResendVerification}
            disabled={sendingVerification}
            trailing={sendingVerification ? <ActivityIndicator size="small" color={t.sub} /> : undefined}
            chevron={!sendingVerification}
          />
          <Sep />
          <Row
            icon="forward.end"
            color="#A86A00"
            text="Salta tutte le guide"
            chevron
            onPress={() =>
              confirmThen(
                { message: "Vuoi saltare tutte le guide? Non ne apparirà più nessuna.", confirmLabel: "Salta guide", dark: t.dark },
                () => {
                  skipAllTours();
                  showAlert("success", "Guide saltate: non ne apparirà più nessuna. Le rivedi dal menù ⋯ di ogni pagina.");
                }
              )
            }
          />
          <Sep />
          <TourTargetView targetId="profile-guides">
          <Row
            icon="questionmark.circle"
            color="#A86A00"
            text="Azzera tutte le guide"
            chevron
            onPress={() =>
              confirmThen(
                { message: "Vuoi azzerare tutte le guide? Riappariranno una per pagina.", confirmLabel: "Azzera guide", dark: t.dark },
                () => {
                  resetAllTours();
                  showAlert("success", "Guide azzerate: riappariranno una per pagina alla prossima apertura.");
                }
              )
            }
          />
          </TourTargetView>
        </View>
        </TourTargetView>

        {/* Sito e account */}
        <View style={card}>
          <Row
            icon="globe"
            color={t.accent}
            text="Visita il nostro sito web"
            chevron
            onPress={() => Linking.openURL("https://todowebapp-websites.vercel.app/").catch(() => {})}
          />
          <Sep />
          <Row icon="rectangle.portrait.and.arrow.right" color={t.dark ? "#4A4A52" : "#17171A"} text="Esci dall'account" chevron onPress={handleLogout} />
          <Sep />
          <Row icon="person.crop.circle.badge.xmark" color={t.danger} text="Disattiva il mio account" danger onPress={handleDeactivate} />
        </View>
      </ScrollView>
      <TabBarFade />

      {/* Modifica profilo */}
      <BubbleModal visible={showEdit} variant="bottom" onRequestClose={cancelEdit} contentStyle={{ width: "100%" }}>
        <SheetCard>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 16 }}>
            <View style={{ flex: 1 }}>
              <SheetTitle>Modifica profilo</SheetTitle>
            </View>
            <GlassCircle icon="xmark" label="Chiudi" onPress={cancelEdit} />
          </View>
          <Text style={label}>Username</Text>
          <TextInput
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={t.sub}
            style={inputStyle}
          />
          <Text style={label}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={t.sub}
            style={inputStyle}
          />
          {avatarUri ? (
            <Pressable onPress={handleRemoveImage} style={{ alignSelf: "flex-start", marginBottom: 14, marginLeft: 4 }}>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.danger }}>Rimuovi la foto profilo</Text>
            </Pressable>
          ) : null}
          <SheetButton label="Salva" onPress={handleSave} disabled={!username.trim() || !email.trim()} />
        </SheetCard>
      </BubbleModal>

      {/* Cambio password: arriva per email. */}
      <BubbleModal visible={showResetModal} variant="bottom" onRequestClose={() => setShowResetModal(false)} contentStyle={{ width: "100%" }}>
        <SheetCard>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
            <View style={{ flex: 1 }}>
              <SheetTitle>Cambia password</SheetTitle>
              <SheetSub>Ti invieremo un'email con un link per scegliere una nuova password.</SheetSub>
            </View>
            <GlassCircle icon="xmark" label="Chiudi" onPress={() => setShowResetModal(false)} />
          </View>
          <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: t.ink, marginVertical: 14 }} numberOfLines={1}>
            {user?.email ?? email}
          </Text>
          <SheetButton label="Invia email" onPress={handleRequestPasswordReset} />
        </SheetCard>
      </BubbleModal>
    </View>
  );
}
