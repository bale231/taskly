import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AtSign, Check, User } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Image, Platform, Pressable, Text, View } from "react-native";
import { fetchAllLists } from "../api/todos";
import { confirmEmailVerification, getCurrentUserJWT, login } from "../api/auth";
import BubbleModal from "../components/BubbleModal";
import LoginGreeting from "../components/LoginGreeting";
import FloatingLabelInput from "../components/FloatingLabelInput";
import { AuthButton, AuthCard, AuthDialog, AuthHeader, AuthLink, AuthScreen } from "../components/AuthKit";
import { useAlert } from "../context/AlertContext";
import { useNetwork } from "../context/NetworkContext";
import { useTheme } from "../context/ThemeContext";
import { FONT, LIGHT } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";
import { prefetchAll } from "../services/prefetch";
import { setTokens } from "../services/storage";

type Props = NativeStackScreenProps<RootStackParamList, "Login">;

/**
 * Genera messaggi di errore specifici a partire dal messaggio del backend.
 * Logica identica alla webapp (src/pages/Login.tsx).
 */
export const getSpecificErrorMessage = (errorMessage: string): string => {
  if (!errorMessage) return "Credenziali non valide";

  const lowerMessage = errorMessage.toLowerCase();

  // Controlla se è un errore di email non verificata
  if (lowerMessage.includes("email") && lowerMessage.includes("verif")) {
    return "Verifica l'email prima di loggarti!";
  }

  // Errori specifici per password
  if (
    lowerMessage.includes("password") &&
    (lowerMessage.includes("wrong") ||
      lowerMessage.includes("incorrect") ||
      lowerMessage.includes("invalid") ||
      lowerMessage.includes("errata") ||
      lowerMessage.includes("sbagliata"))
  ) {
    return "Password errata, ritenta o ripristina la password.";
  }

  // Errori specifici per username
  if (
    (lowerMessage.includes("username") || lowerMessage.includes("user")) &&
    (lowerMessage.includes("not found") ||
      lowerMessage.includes("does not exist") ||
      lowerMessage.includes("invalid") ||
      lowerMessage.includes("non trovato") ||
      lowerMessage.includes("non esiste"))
  ) {
    return "Username non trovato. Controlla e riprova.";
  }

  // Errori specifici per email
  if (
    (lowerMessage.includes("email") || lowerMessage.includes("e-mail")) &&
    (lowerMessage.includes("not found") ||
      lowerMessage.includes("does not exist") ||
      lowerMessage.includes("invalid") ||
      lowerMessage.includes("non trovata") ||
      lowerMessage.includes("non esiste"))
  ) {
    return "Email non trovata. Controlla e riprova.";
  }

  // Errore generico per credenziali non valide (username/email + password)
  if (
    lowerMessage.includes("credential") ||
    lowerMessage.includes("authentication") ||
    lowerMessage.includes("credenziali")
  ) {
    return "Credenziali non valide. Controlla username/email e password.";
  }

  return errorMessage || "Credenziali non valide";
};

export default function LoginScreen({ navigation, route }: Props) {
  const { isOnline } = useNetwork();
  const { reloadTheme } = useTheme();
  const { showAlert } = useAlert();
  // Login resta sempre a tema chiaro, indipendentemente dal tema
  // globale dell'app (a differenza di Register, sempre scuro): non
  // segue useTheme() per lo sfondo/logo, solo per il refresh post-login.
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  // Niente più schermata di controllo all'avvio: App/RootNavigator mandano già
  // alla Home chi ha un token. Qui il controllo resta solo come rete di
  // sicurezza (es. deep link al Login con una sessione valida) e gira in
  // background senza coprire il form.
  const [checkingAuth, setCheckingAuth] = useState(false);
  const [preparingData, setPreparingData] = useState(false);
  // Saluto Alba/Tramonto mostrato dopo il login mentre si precaricano i dati.
  const [greeting, setGreeting] = useState<{ name: string; count: number | null; ready: boolean } | null>(null);
  const greetingResolve = useRef<(() => void) | null>(null);
  const [loginMode, setLoginMode] = useState<"username" | "email">("username");
  const rememberMeScale = useRef(new Animated.Value(1)).current;

  // Switch Username/Email: un thumb bianco trasla fisicamente da un lato
  // all'altro (segmented control), non un fade indipendente delle due pill.
  // 0 = username attivo, 1 = email attivo.
  const modeAnim = useRef(
    new Animated.Value(loginMode === "email" ? 1 : 0)
  ).current;
  const [toggleWidth, setToggleWidth] = useState(0);
  // `toggleWidth` è la larghezza di UNA delle due metà (misurata via
  // onLayout sul Pressable "Username"): il thumb deve traslare esattamente
  // di quella distanza per allinearsi sotto "Email".
  const THUMB_TRAVEL = toggleWidth;

  useEffect(() => {
    // `useNativeDriver: false`: questo stesso valore alimenta anche
    // l'interpolazione di `color` sui testi (non animabile dal driver
    // nativo), quindi non può essere mixato con l'animazione native-only
    // del transform del thumb.
    Animated.spring(modeAnim, {
      toValue: loginMode === "email" ? 1 : 0,
      friction: 8,
      tension: 80,
      useNativeDriver: false,
    }).start();
  }, [loginMode, modeAnim]);

  const usernameTextColor = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [LIGHT.selInk, LIGHT.sub],
  });
  const emailTextColor = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [LIGHT.sub, LIGHT.selInk],
  });

  // Arriva dal deep link taskly://verify-email/:uid/:token: verifica ed
  // esito mostrati qui via modale, invece che in una schermata a parte.
  const verifyEmailParams = route.params?.verifyEmail;
  const [verifyStatus, setVerifyStatus] = useState<"idle" | "loading" | "success" | "error">(
    verifyEmailParams ? "loading" : "idle"
  );
  const [verifyMessage, setVerifyMessage] = useState("");

  useEffect(() => {
    if (!verifyEmailParams) return;
    const verify = async () => {
      try {
        const { ok, data } = await confirmEmailVerification(
          verifyEmailParams.uid,
          verifyEmailParams.token
        );
        if (ok && data.verified) {
          setVerifyStatus("success");
          setVerifyMessage(data.message || "Email verificata con successo!");
        } else {
          setVerifyStatus("error");
          setVerifyMessage(data.error || "Link non valido o scaduto.");
        }
      } catch {
        setVerifyStatus("error");
        setVerifyMessage("Errore di connessione. Riprova più tardi.");
      }
    };
    verify();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifyEmailParams?.uid, verifyEmailParams?.token]);

  // Check auth FIRST before showing anything — non se si è appena arrivati
  // dal link di verifica email: l'utente deve vedere l'esito prima di
  // essere eventualmente rimandato a Home.
  useEffect(() => {
    if (verifyEmailParams) {
      setCheckingAuth(false);
      return;
    }
    const checkAlreadyLoggedIn = async () => {
      try {
        const user = await getCurrentUserJWT();
        if (user) {
          // reset, non replace: replace sostituisce solo la route in cima
          // allo stack, lasciando intatto tutto ciò che sta sotto — se lo
          // stack aveva già una Home precedente (es. da una sessione senza
          // "Rimani loggato" chiusa e riaperta), lo swipe-back nativo la
          // riesumava ancora con i dati vecchi. reset azzera l'intero stack.
          navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
        } else {
          setCheckingAuth(false);
        }
      } catch {
        setCheckingAuth(false);
      }
    };
    checkAlreadyLoggedIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  const handleLogin = async () => {
    if (!username.trim() || !password) {
      showAlert("warning", "Inserisci username/email e password.");
      return;
    }
    if (!isOnline) {
      showAlert("error", "Sei offline. Il login richiede una connessione internet.");
      return;
    }
    setIsLoading(true);

    const result = await login(username, password, rememberMe);

    if (result.success) {
      // La webapp sceglieva localStorage o sessionStorage in base a rememberMe;
      // qui il flag viene persistito e valutato all'avvio (services/storage.ts).
      await setTokens(result.accessToken, result.refreshToken, rememberMe);

      const user = await getCurrentUserJWT();
      if (user) {
        // Sostituisce il MutationObserver su data-access-token della webapp.
        await reloadTheme();
        // Prefetch di tutto (liste+todo, categorie, amici, richieste,
        // notifiche) prima di entrare in Home: così la prima schermata
        // vista dopo il login è già piena di dati, senza skeleton né fetch
        // on-demand durante la navigazione successiva. Se fallisce (rete
        // instabile subito dopo il login), si entra comunque: le singole
        // schermate ricadranno sulla propria fetch normale.
        const rawName = String(user.first_name ?? "").trim() || String(user.username ?? "").trim();
        const niceName = rawName ? rawName.charAt(0).toUpperCase() + rawName.slice(1) : "";
        setGreeting({ name: niceName, count: null, ready: false });
        setPreparingData(true);
        await prefetchAll().catch(() => {});
        // Attività da completare: tutte le ToDo non fatte delle liste non
        // archiviate (fetchAllLists è già in cache dopo il prefetch).
        let count: number | null = null;
        try {
          const lists = await fetchAllLists();
          if (Array.isArray(lists)) {
            count = lists
              .filter((l: { is_archived?: boolean }) => !l.is_archived)
              .reduce(
                (n: number, l: { todos?: { completed: boolean }[] }) =>
                  n + (l.todos ?? []).filter((t) => !t.completed).length,
                0
              );
          }
        } catch {
          // senza conteggio il saluto resta senza sottotitolo
        }
        setGreeting({ name: niceName, count, ready: true });
        // Il saluto resta finché non si tocca "Inizia subito".
        await new Promise<void>((resolve) => {
          greetingResolve.current = resolve;
        });
        setPreparingData(false);
        // reset, non replace: vedi commento sopra in checkAlreadyLoggedIn.
        navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
      } else {
        showAlert("error", "Errore nel recupero dati utente");
      }
    } else {
      const message = getSpecificErrorMessage(result.message);
      showAlert(message === "Verifica l'email prima di loggarti!" ? "warning" : "error", message);
    }

    setIsLoading(false);
  };

  const T = LIGHT;
  const logo = Platform.OS === "android" ? require("../../assets/android-logo-theme-light.png") : require("../../assets/logo-theme-light.png");

  if (greeting && preparingData) {
    return (
      <LoginGreeting
        name={greeting.name}
        count={greeting.count}
        ready={greeting.ready}
        onStart={() => greetingResolve.current?.()}
      />
    );
  }

  // Schermata di attesa: controllo sessione o precaricamento dati post-login.
  if (checkingAuth || preparingData) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 24, backgroundColor: T.bg }}>
        <Image source={logo} style={{ width: 200, height: 62, resizeMode: "contain" }} />
        <ActivityIndicator size="large" color={T.ink} />
      </View>
    );
  }

  return (
    <AuthScreen T={T}>
      <AuthHeader T={T} logo={logo} title="Bentornato" subtitle="Accedi per ritrovare le tue liste" />

      <AuthCard T={T}>
        {/* Segmented control: il thumb scuro scorre da un lato all'altro. */}
        <View style={{ marginBottom: 12, height: 44, flexDirection: "row", padding: 4, borderRadius: 22, backgroundColor: "rgba(23,23,26,0.06)" }}>
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 4,
              bottom: 4,
              left: 4,
              width: "50%",
              borderRadius: 18,
              backgroundColor: T.selBg,
              transform: [{ translateX: modeAnim.interpolate({ inputRange: [0, 1], outputRange: [0, THUMB_TRAVEL] }) }],
            }}
          />
          {(
            [
              { mode: "username" as const, label: "Username", Icon: User, color: usernameTextColor },
              { mode: "email" as const, label: "Email", Icon: AtSign, color: emailTextColor },
            ] as const
          ).map(({ mode, label, Icon, color }) => (
            <Pressable
              key={mode}
              onPress={() => setLoginMode(mode)}
              onLayout={mode === "username" ? (e) => setToggleWidth(e.nativeEvent.layout.width) : undefined}
              style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 18 }}
            >
              <Icon size={16} color={loginMode === mode ? T.selInk : T.sub} />
              <Animated.Text style={{ fontFamily: FONT.extrabold, fontSize: 15, color }}>{label}</Animated.Text>
            </Pressable>
          ))}
        </View>

        <FloatingLabelInput
          label={loginMode === "email" ? "Email" : "Username"}
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={loginMode === "email" ? "email-address" : "default"}
          textContentType={loginMode === "email" ? "emailAddress" : "username"}
          forceLight
        />

        <FloatingLabelInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          isPassword
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          forceLight
        />

        <Pressable
          onPress={() => {
            setRememberMe((prev) => !prev);
            rememberMeScale.setValue(0.7);
            Animated.spring(rememberMeScale, { toValue: 1, friction: 4, tension: 200, useNativeDriver: true }).start();
          }}
          style={{ height: 44, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4 }}
          hitSlop={6}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: rememberMe }}
        >
          <Animated.View
            style={{
              transform: [{ scale: rememberMeScale }],
              width: 24,
              height: 24,
              borderRadius: 8,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: rememberMe ? 0 : 2,
              borderColor: T.sub,
              backgroundColor: rememberMe ? T.selBg : "transparent",
            }}
          >
            {rememberMe ? <Check size={15} color={T.selInk} strokeWidth={3.2} /> : null}
          </Animated.View>
          <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: T.ink }}>Rimani loggato</Text>
        </Pressable>
      </AuthCard>

      <AuthButton T={T} label={isLoading ? "Attendi..." : "Accedi"} onPress={handleLogin} disabled={isLoading} />
      <AuthLink T={T} label="Password dimenticata?" onPress={() => navigation.navigate("ForgotPassword")} accent />
      <AuthLink T={T} prefix="Non hai un account?" label="Registrati" onPress={() => navigation.navigate("Register")} />

      <BubbleModal
        visible={verifyStatus === "success" || verifyStatus === "error"}
        onRequestClose={() => setVerifyStatus("idle")}
        contentStyle={{ width: "100%", maxWidth: 320 }}
      >
        <AuthDialog
          T={T}
          kind={verifyStatus === "success" ? "success" : "error"}
          title={verifyStatus === "success" ? "Email confermata con successo" : "Verifica non riuscita"}
          message={verifyMessage}
          buttonLabel={verifyStatus === "success" ? "Accedi" : "Ok"}
          onPress={() => setVerifyStatus("idle")}
        />
      </BubbleModal>
    </AuthScreen>
  );
}
