import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { Platform } from "react-native";
import { requestPasswordReset } from "../api/auth";
import { AuthButton, AuthCard, AuthDialog, AuthHeader, AuthLink, AuthScreen } from "../components/AuthKit";
import FloatingLabelInput from "../components/FloatingLabelInput";
import { useAlert } from "../context/AlertContext";
import { useNetwork } from "../context/NetworkContext";
import { LIGHT } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "ForgotPassword">;

export default function ForgotPasswordScreen({ navigation }: Props) {
  const { isOnline } = useNetwork();
  const { showAlert } = useAlert();
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const handleSubmit = async () => {
    if (!email.trim()) {
      showAlert("warning", "Inserisci la tua email.");
      return;
    }
    if (!emailValid) {
      showAlert("warning", "Inserisci un'email valida.");
      return;
    }
    if (!isOnline) {
      showAlert("error", "Sei offline. Questa operazione richiede una connessione internet.");
      return;
    }

    setIsLoading(true);

    try {
      const { ok, data } = await requestPasswordReset(email);

      if (ok) {
        setSuccess(true);
      } else {
        // Gestione errori specifici, come nella webapp
        const lowerMessage = (data.message || "").toLowerCase();

        if (
          lowerMessage.includes("email") &&
          (lowerMessage.includes("not found") ||
            lowerMessage.includes("non trovata") ||
            lowerMessage.includes("not exist") ||
            lowerMessage.includes("non esiste") ||
            lowerMessage.includes("invalid"))
        ) {
          showAlert("error", "Email non registrata, ritenta con un email corretta.");
        } else {
          showAlert("error", data.message || "Errore nell'invio dell'email");
        }
      }
    } catch {
      showAlert("error", "Errore di connessione. Riprova più tardi.");
    } finally {
      setIsLoading(false);
    }
  };

  const T = LIGHT;
  const logo = Platform.OS === "android" ? require("../../assets/android-logo-theme-light.png") : require("../../assets/logo-theme-light.png");

  if (success) {
    return (
      <AuthScreen T={T}>
        <AuthHeader T={T} logo={logo} title="Email inviata!" subtitle="Controlla la tua casella di posta" />
        <AuthDialog
          T={T}
          kind="success"
          title="Controlla la posta"
          message="Ti abbiamo inviato un link per reimpostare la tua password."
          buttonLabel="Torna al login"
          onPress={() => navigation.replace("Login")}
        />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen T={T}>
      <AuthHeader
        T={T}
        logo={logo}
        title="Password dimenticata?"
        subtitle="Inserisci la tua email: ti invieremo un link per reimpostarla."
      />
      <AuthCard T={T}>
        <FloatingLabelInput
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          forceLight
        />
      </AuthCard>
      <AuthButton T={T} label={isLoading ? "Invio in corso..." : "Invia email di reset"} onPress={handleSubmit} disabled={isLoading} />
      <AuthLink T={T} label="Torna al login" onPress={() => navigation.replace("Login")} />
    </AuthScreen>
  );
}
