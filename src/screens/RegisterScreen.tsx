import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronLeft } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { register } from "../api/auth";
import BubbleModal from "../components/BubbleModal";
import FloatingLabelInput from "../components/FloatingLabelInput";
import { AuthButton, AuthCard, AuthDialog, AuthHeader, AuthLink, AuthScreen } from "../components/AuthKit";
import GlassSurface from "../components/GlassSurface";
import { useAlert } from "../context/AlertContext";
import { useNetwork } from "../context/NetworkContext";
import { DARK } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";

type Props = NativeStackScreenProps<RootStackParamList, "Register">;

export default function RegisterScreen({ navigation }: Props) {
  const { isOnline } = useNetwork();
  const { showAlert } = useAlert();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showModal, setShowModal] = useState(false);

  const [passwordValid, setPasswordValid] = useState(true);
  const [passwordMatch, setPasswordMatch] = useState(true);
  const [emailValid, setEmailValid] = useState(true);
  const [emailTouched, setEmailTouched] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);

  useEffect(() => {
    setPasswordValid(
      password.length >= 8 && /[A-Z]/.test(password) && /\d/.test(password)
    );
    setPasswordMatch(password === confirmPassword);
    // Prima bastava un "@" per essere "valida": "a@" o "a@b" passavano.
    // Formato standard nome@dominio.tld, senza spazi.
    setEmailValid(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  }, [password, confirmPassword, email]);

  const handleRegister = async () => {
    setEmailTouched(true);
    setConfirmTouched(true);

    if (!username.trim() || !email.trim() || !password || !confirmPassword) {
      showAlert("warning", "Compila tutti i campi per registrarti.");
      return;
    }
    if (!isOnline) {
      showAlert("error", "Sei offline. La registrazione richiede una connessione internet.");
      return;
    }
    if (!emailValid) {
      showAlert("warning", "Inserisci un'email valida.");
      return;
    }
    if (!passwordValid) {
      showAlert("warning", "La password deve avere almeno 8 caratteri, una maiuscola e un numero.");
      return;
    }
    if (!passwordMatch) {
      showAlert("warning", "Le password non corrispondono.");
      return;
    }

    try {
      const res = await register(username, email, password);

      // Il backend ritorna: "Registrazione completata! Controlla la tua email..."
      if (res.message && res.message.includes("Registrazione completata")) {
        setShowModal(true);
      } else if (/username/i.test(res.error ?? "")) {
        showAlert("error", "Username già esistente.");
      } else if (/email/i.test(res.error ?? "")) {
        // Copre sia "Email già registrata" sia errori lato server come
        // "Errore invio email di verifica" (SMTP giù, non un problema dei
        // dati inseriti): mostriamo il messaggio del backend così com'è
        // invece del generico "Errore nella registrazione", che nascondeva
        // completamente la causa reale.
        showAlert("error", res.error);
      } else {
        showAlert("error", res.error || "Errore nella registrazione.");
      }
    } catch {
      showAlert("error", "Errore imprevisto, riprova.");
    }
  };

  const T = DARK;
  const logo = Platform.OS === "android" ? require("../../assets/android-logo-theme-dark.png") : require("../../assets/logo-theme-dark.png");
  const goLogin = () => navigation.replace("Login");

  return (
    <AuthScreen T={T}>
      <Pressable
        onPress={() => (navigation.canGoBack() ? navigation.goBack() : goLogin())}
        accessibilityRole="button"
        accessibilityLabel="Indietro"
        style={{ width: 44, height: 44, borderRadius: 22, overflow: "hidden", alignItems: "center", justifyContent: "center", marginBottom: 12 }}
      >
        <GlassSurface style={StyleSheet.absoluteFill} colorScheme="dark" tint="dark" intensity={70} isInteractive />
        <ChevronLeft size={22} color={T.ink} />
      </Pressable>

      <AuthHeader T={T} logo={logo} title="Crea il tuo account" subtitle="Bastano pochi secondi" logoWidth={190} />

      <AuthCard T={T}>
        <FloatingLabelInput
          label="Username"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="username"
          forceDark
        />

        <FloatingLabelInput
          label="Email"
          value={email}
          onChangeText={setEmail}
          onFocus={() => setEmailTouched(true)}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          error={!emailValid && emailTouched ? "Inserisci una email valida" : null}
          forceDark
        />

        <FloatingLabelInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          error={!passwordValid && password.length > 0 ? "Almeno 8 caratteri, una maiuscola e un numero" : null}
          forceDark
        />

        <FloatingLabelInput
          label="Conferma Password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          onFocus={() => setConfirmTouched(true)}
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          error={!passwordMatch && confirmTouched ? "Le password non corrispondono" : null}
          forceDark
        />
      </AuthCard>

      <AuthButton T={T} label="Registrati" onPress={handleRegister} />
      <AuthLink T={T} prefix="Hai già un account?" label="Accedi" onPress={goLogin} />

      <BubbleModal visible={showModal} onRequestClose={() => setShowModal(false)} contentStyle={{ width: "100%", maxWidth: 320 }}>
        <AuthDialog
          T={T}
          kind="success"
          title="Registrazione completata!"
          message="Conferma la mail per effettuare il login."
          buttonLabel="Ok"
          onPress={() => {
            setShowModal(false);
            goLogin();
          }}
        />
      </BubbleModal>
    </AuthScreen>
  );
}
