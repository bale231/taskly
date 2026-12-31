import type { NavigatorScreenParams } from "@react-navigation/native";

/**
 * Rotte dello stack. Rispecchiano quelle di react-router-dom nella webapp:
 *   "/"                              -> Login
 *   "/register"                      -> Register
 *   "/forgot-password"               -> ForgotPassword
 *   "/reset-password/:uid/:token"    -> ResetPassword
 *   "/home"                          -> Home
 *   "/lists/:id"                     -> ListDetail
 *   "/profile"                       -> Profile
 */
export type RootStackParamList = {
  /** Contenitore della barra schede nativa (Liste, Amici, Archivio, Profilo). */
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  /**
   * `verifyEmail` è opzionale: presente solo quando si arriva dal deep link
   * dell'email di verifica (taskly://verify-email/:uid/:token) — Login lo
   * usa per chiamare l'API di verifica e mostrare l'esito in una modale,
   * senza una schermata intermedia dedicata.
   */
  Login: { verifyEmail?: { uid: string; token: string } } | undefined;
  Register: undefined;
  ForgotPassword: undefined;
  ResetPassword: { uid: string; token: string };
  /** Schede della barra nativa: ognuna è uno stack con la propria schermata
   * radice. Le tipizzo qui (e non in tipi separati) perché le schermate le
   * raggiungono sempre per nome da qualunque punto dell'app. */
  Home: undefined;
  Archive: { archived: true } | undefined;
  /**
   * `todosCount` è opzionale: la Home lo passa (già conosce `list.todos.length`
   * dalla lista appena caricata) per dimensionare correttamente lo skeleton
   * di caricamento; senza (es. deep link diretto) si usa un default.
   */
  ListDetail: { listId: number; todosCount?: number; initialSearch?: string };
  Profile: undefined;
  FindUsers: undefined;
  FriendRequests: undefined;
  /** Anteprima dell'import da taskly://add: i dati stanno in services/importIntent. */
  Import: undefined;
  Friends: undefined;
};

/** Stack interni alle schede: contengono solo la propria schermata radice. */
export type ListeStackParamList = { Home: undefined };
export type AmiciStackParamList = { Friends: undefined };
export type ArchivioStackParamList = { Archive: { archived: true } | undefined };
export type ProfiloStackParamList = { Profile: undefined };

/** Schede della barra nativa. */
export type TabParamList = {
  Liste: NavigatorScreenParams<ListeStackParamList> | undefined;
  Amici: NavigatorScreenParams<AmiciStackParamList> | undefined;
  Archivio: NavigatorScreenParams<ArchivioStackParamList> | undefined;
  Profilo: NavigatorScreenParams<ProfiloStackParamList> | undefined;
};
