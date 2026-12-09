import { createNativeBottomTabNavigator } from "@react-navigation/bottom-tabs/unstable";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { fetchFriendRequests } from "../api/friends";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";
import { useHeaderOptions } from "./headerOptions";
import type {
  AmiciStackParamList,
  ArchivioStackParamList,
  ListeStackParamList,
  ProfiloStackParamList,
} from "./types";
import FriendsScreen from "../screens/FriendsScreen";
import HomeScreen from "../screens/HomeScreen";
import ProfileScreen from "../screens/ProfileScreen";
import { getAppCache, getCachedUsername, setAppCache } from "../services/storage";

const Tab = createNativeBottomTabNavigator();
const ListeStack = createNativeStackNavigator<ListeStackParamList>();
const AmiciStack = createNativeStackNavigator<AmiciStackParamList>();
const ArchivioStack = createNativeStackNavigator<ArchivioStackParamList>();
const ProfiloStack = createNativeStackNavigator<ProfiloStackParamList>();

// Le schermate tipizzano la navigazione sullo stack radice (da qualunque
// scheda raggiungono ListDetail, Login ecc. per nome): il cast qui sotto
// evita di duplicare i tipi per ogni stack annidato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asScreen = (c: unknown) => c as any;

/** Richieste di amicizia in attesa: pallino rosso sulla scheda Amici. Parte
 * dalla cache (nessuna attesa) e si aggiorna in silenzio ogni minuto. */
function usePendingRequests(): number {
  const [count, setCount] = useState<number>(() => {
    const username = getCachedUsername();
    const cached = username ? getAppCache<unknown[]>("friendRequests", username) : null;
    return Array.isArray(cached) ? cached.length : 0;
  });

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const data = await fetchFriendRequests();
        if (!alive) return;
        setCount(data.length);
        const username = getCachedUsername();
        if (username) setAppCache("friendRequests", data, username);
      } catch {
        // offline o sessione scaduta: resta il conteggio in cache
      }
    };
    refresh();
    const id = setInterval(refresh, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return count;
}

function ListeTab() {
  const header = useHeaderOptions();
  return (
    <ListeStack.Navigator screenOptions={header}>
      <ListeStack.Screen name="Home" component={asScreen(HomeScreen)} options={{ title: "Le tue liste" }} />
    </ListeStack.Navigator>
  );
}

function AmiciTab() {
  const header = useHeaderOptions();
  return (
    <AmiciStack.Navigator screenOptions={header}>
      <AmiciStack.Screen name="Friends" component={asScreen(FriendsScreen)} options={{ title: "Amici" }} />
    </AmiciStack.Navigator>
  );
}

function ArchivioTab() {
  const header = useHeaderOptions();
  return (
    <ArchivioStack.Navigator screenOptions={header}>
      <ArchivioStack.Screen
        name="Archive"
        component={asScreen(HomeScreen)}
        initialParams={{ archived: true }}
        options={{ title: "Archivio" }}
      />
    </ArchivioStack.Navigator>
  );
}

function ProfiloTab() {
  const header = useHeaderOptions();
  return (
    <ProfiloStack.Navigator screenOptions={header}>
      <ProfiloStack.Screen name="Profile" component={asScreen(ProfileScreen)} options={{ title: "Profilo" }} />
    </ProfiloStack.Navigator>
  );
}

export default function TabsNavigator() {
  const { tokens } = useTheme();
  const pending = usePendingRequests();

  return (
    <Tab.Navigator
      screenOptions={{
        tabBarActiveTintColor: tokens.ink,
        tabBarInactiveTintColor: tokens.sub,
        tabBarLabelStyle: { fontFamily: FONT.extrabold, fontSize: 11 },
        tabBarMinimizeBehavior: "onScrollDown",
      }}
    >
      <Tab.Screen
        name="Liste"
        component={ListeTab}
        options={{ tabBarIcon: { type: "sfSymbol", name: "checklist" }, title: "Liste" }}
      />
      <Tab.Screen
        name="Amici"
        component={AmiciTab}
        options={{
          tabBarIcon: { type: "sfSymbol", name: "person.2" },
          title: "Amici",
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarBadgeStyle: { backgroundColor: "#E5484D" },
        }}
      />
      <Tab.Screen
        name="Archivio"
        component={ArchivioTab}
        options={{ tabBarIcon: { type: "sfSymbol", name: "archivebox" }, title: "Archivio" }}
      />
      <Tab.Screen
        name="Profilo"
        component={ProfiloTab}
        options={{ tabBarIcon: { type: "sfSymbol", name: "person.crop.circle" }, title: "Profilo" }}
      />
    </Tab.Navigator>
  );
}
