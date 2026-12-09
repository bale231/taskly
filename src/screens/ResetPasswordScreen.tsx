import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { XCircle } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";
import { confirmPasswordReset } from "../api/auth";
import { AuthButton, AuthCard, AuthDialog, AuthHeader, AuthScreen } from "../components/AuthKit";
import FloatingLabelInput from "../components/FloatingLabelInput";
import { useNetwork } from "../context/NetworkContext";
import { FONT, LIGHT } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";
import { clearTokens } from "../services/storage";

type Props = NativeStackScreenProps<RootStackParamList, "ResetPassword">;

const STRENGTH_WIDTHS = ["0%", "25%", "50%", "75%", "100%"] as const;
const STRENGTH_COLORS = [
  LIGHT.danger,
  "#E08A00",
  "#C9A100",
  "#3AA865",
  LIGHT.success,
] as const;

export default function ResetPasswordScreen({ route, navigation }: Props) {
  // Arrivano dal deep link taskly://reset-password/:uid/:token
  const { uid, token } = route.params;
  const { isOnline } = useNetwork();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [passwordStrength, setPasswordStrength] = useState(0);

  useEffect(() => {
    let strength = 0;
    if (newPassword) {
      if (newPassword.length >= 8) strength += 1;
      if (/[A-Z]/.test(newPassword)) strength += 1;
      if (/[0-9]/.test(newPassword)) strength += 1;
      if (/[^A-Za-z0-9]/.test(newPassword)) strength += 1;
    }
    setPasswordStrength(strength);
  }, [newPassword]);

  // Auto-dismiss error after 4 seconds
  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(""), 4000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  const handleSubmit = async () => {
    setError("");

    if (!isOnline) {
      setError(
        "Sei offline. Questa operazione richiede una connessione internet."
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Le password non coincidono");
      return;
    }

    if (passwordStrength < 2) {
      setError(
        "La password deve essere più forte (minimo 8 caratteri, con maiuscole e numeri)"
      );
      return;
    }

    setIsLoading(true);

    try {
      const { ok, data } = await confirmPasswordReset(uid, token, newPassword);

      if (ok) {
        setSuccess(true);

        // ✅ Logout automatico: rimuovi tutti i token
        await clearTokens();

        // ✅ Redirect al login dopo 3 secondi
        setTimeout(() => {
          navigation.reset({ index: 0, routes: [{ name: "Login" }] });
        }, 3000);
      } else {
        setError(data.message || "Errore durante il reset della password");
      }
    } catch {
      setError("Errore di connessione");
    } finally {
      setIsLoading(false);
    }
  };

  const T = LIGHT;
  const logo = Platform.OS === "android" ? require("../../assets/android-logo-theme-light.png") : require("../../assets/logo-theme-light.png");

  if (success) {
    return (
      <AuthScreen T={T}>
        <AuthHeader T={T} logo={logo} title="Password resettata!" subtitle="Ti riportiamo al login tra pochi secondi" />
        <AuthDialog
          T={T}
          kind="success"
          title="Fatto"
          message="La tua password è stata modificata con successo."
          buttonLabel="Vai al login"
          onPress={() => navigation.reset({ index: 0, routes: [{ name: "Login" }] })}
        />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen T={T}>
      <AuthHeader T={T} logo={logo} title="Nuova password" subtitle="Scegline una forte: almeno 8 caratteri, con maiuscole e numeri" />

      <AuthCard T={T}>
        {error ? (
          <View style={{ marginBottom: 10, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, padding: 12, backgroundColor: T.danger + "1F" }}>
            <XCircle size={18} color={T.danger} />
            <Text style={{ flex: 1, fontFamily: FONT.bold, fontSize: 14, color: T.danger }}>{error}</Text>
          </View>
        ) : null}

        <FloatingLabelInput
          label="Nuova Password"
          value={newPassword}
          onChangeText={setNewPassword}
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          forceLight
        />

        {/* Forza della password */}
        <View style={{ marginBottom: 14, marginHorizontal: 4, height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: T.bar }}>
          <View style={{ width: STRENGTH_WIDTHS[passwordStrength], backgroundColor: STRENGTH_COLORS[passwordStrength], height: "100%", borderRadius: 4 }} />
        </View>

        <FloatingLabelInput
          label="Conferma Password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          forceLight
        />
      </AuthCard>

      <AuthButton T={T} label={isLoading ? "Attendi..." : "Resetta Password"} onPress={handleSubmit} disabled={isLoading} />
    </AuthScreen>
  );
}
