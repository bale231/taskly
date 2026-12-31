import { DarkTheme, DefaultTheme, getStateFromPath, NavigationContainer, type LinkingOptions } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import * as Linking from "expo-linking";
import FindUsersScreen from "../screens/FindUsersScreen";
import ForgotPasswordScreen from "../screens/ForgotPasswordScreen";
import FriendRequestsScreen from "../screens/FriendRequestsScreen";
import ImportScreen from "../screens/ImportScreen";
import ListDetailScreen from "../screens/ListDetailScreen";
import LoginScreen from "../screens/LoginScreen";
import RegisterScreen from "../screens/RegisterScreen";
import ResetPasswordScreen from "../screens/ResetPasswordScreen";
import { useHeaderOptions } from "./headerOptions";
import TabsNavigator from "./TabsNavigator";
import { useTheme } from "../context/ThemeContext";
import { navigationRef } from "./navigationRef";
import { getPendingImport, onPendingImport, receiveImportUrl } from "../services/importIntent";
import { isImportUrl } from "../services/importPlan";
import { markLaunchReady } from "../services/launchGate";
import { getAccessToken } from "../services/storage";
import type { RootStackParamList } from "./types";

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Il link di reset password arriva per email e nella webapp puntava a
 * /reset-password/:uid/:token. Qui lo stesso path apre l'app via
 * taskly://reset-password/:uid/:token.
 *
 * Il link di verifica email (taskly://verify-email/:uid/:token) invece non
 * ha una sua schermata: naviga a Login stesso con `verifyEmail: {uid,
 * token}`, che chiama l'API di verifica e mostra l'esito in una modale
 * sopra il login — niente schermata intermedia da attraversare.
 *
 * taskly://add?... (import della spesa) non passa da qui: vedi
 * openPendingImport, che aspetta il login prima di mostrare l'anteprima.
 */
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [Linking.createURL("/"), "taskly://"],
  // Il tipo di `config` non descrive gli schermi annidati nei navigator a
  // schede: la forma sotto è quella documentata da React Navigation.
  config: {
    screens: {
      Login: "login",
      Register: "register",
      ForgotPassword: "forgot-password",
      ResetPassword: "reset-password/:uid/:token",
      Tabs: {
        screens: {
          Liste: { screens: { Home: "home" } },
          Amici: { screens: { Friends: "friends" } },
          Archivio: { screens: { Archive: "archive" } },
          Profilo: { screens: { Profile: "profile" } },
        },
      },
      ListDetail: "lists/:listId",
      FindUsers: "find-users",
      FriendRequests: "friend-requests",
    },
  },
  getStateFromPath: (path, options) => {
    if (isImportUrl(`taskly://${path.replace(/^\//, "")}`)) return undefined;
    const match = path.match(/^\/?verify-email\/([^/]+)\/([^/]+)\/?$/);
    if (match) {
      const [, uid, token] = match;
      return {
        routes: [{ name: "Login", params: { verifyEmail: { uid, token } } }],
      };
    }
    return getStateFromPath(path, options);
  },
};

/**
 * Apre l'anteprima dell'import in attesa appena c'è una sessione dentro
 * l'app: da sloggati il link resta salvato e si riapre dopo il login.
 */
function openPendingImport() {
  if (!navigationRef.isReady() || !getAccessToken() || !getPendingImport()) return;
  const routes = navigationRef.getRootState()?.routes ?? [];
  if (!routes.some((r) => r.name === "Tabs") || routes.some((r) => r.name === "Import")) return;
  navigationRef.navigate("Import");
}

export default function RootNavigator() {
  // Rotta iniziale decisa subito, in modo sincrono, dal token salvato: chi è
  // già loggato atterra direttamente sulla Home (che parte dalla cache)
  // senza passare dal Login. Se il token si rivelasse non più valido, la
  // Home stessa rimanda al Login appena la rete lo conferma.
  const [initialRoute] = useState<keyof RootStackParamList>(() =>
    getAccessToken() ? "Tabs" : "Login"
  );

  useEffect(() => {
    const off = onPendingImport(openPendingImport);
    const sub = Linking.addEventListener("url", ({ url }) => receiveImportUrl(url));
    Linking.getInitialURL().then(receiveImportUrl).catch(() => {});
    return () => {
      off();
      sub.remove();
    };
  }, []);

  const handleReady = useCallback(() => {
    // La prima schermata è montata: l'animazione di avvio può dissolversi.
    markLaunchReady();
    openPendingImport();
  }, []);

  const { tokens } = useTheme();
  const header = useHeaderOptions();
  // Il tema di React Navigation colora sfondo e testi nativi (sfondo delle
  // schermate durante le transizioni, barre): deve coincidere con la carta.
  const navTheme = {
    ...(tokens.dark ? DarkTheme : DefaultTheme),
    colors: {
      ...(tokens.dark ? DarkTheme.colors : DefaultTheme.colors),
      background: tokens.bg,
      card: tokens.bg,
      text: tokens.ink,
      border: "transparent",
      primary: tokens.ink,
    },
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      linking={linking}
      onReady={handleReady}
      onStateChange={openPendingImport}
    >
      <Stack.Navigator
        initialRouteName={initialRoute}
        screenOptions={{ headerShown: false }}
      >
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="Tabs" component={TabsNavigator} />
        <Stack.Screen
          name="ListDetail"
          component={ListDetailScreen}
          options={{ ...header, headerShown: true, headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="FindUsers"
          component={FindUsersScreen}
          options={{ ...header, headerShown: true, title: "Trova utenti", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="FriendRequests"
          component={FriendRequestsScreen}
          options={{ ...header, headerShown: true, title: "Richieste di amicizia", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="Import"
          component={ImportScreen}
          options={{
            ...header,
            headerShown: true,
            title: "Importa spesa",
            headerBackButtonDisplayMode: "minimal",
            // Titolo piccolo: quello grande della schermata è la domanda.
            headerLargeTitleEnabled: false,
            headerTransparent: true,
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
