import type { SearchBarCommands } from "react-native-screens";
import { noteTodoImportant } from "../services/importantOverrides";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { Easing, FadeIn, LinearTransition } from "react-native-reanimated";
import {
  deleteCategory,
  fetchAllCategories,
  fetchAllLists,
  fetchCategorySortAlpha,
  fetchListsSortOrder,
  getSelectedCategory,
  saveSelectedCategory,
  setListImportant,
  updateCategorySortAlpha,
  updateListsSortOrder,
} from "../api/todos";
import { getCurrentUserJWT } from "../api/auth";
import { CategoryFormSheet, ListFormSheet } from "../components/FormSheets";
import ListPreview from "../components/ListPreview";
import ListTile from "../components/ListTile";
import GlassPill from "../components/GlassPill";
import { EmptyNote } from "../components/PersonRow";
import PaperBackdrop from "../components/PaperBackdrop";
import TabBarFade from "../components/TabBarFade";
import ParticleBurst, { type ParticleBurstRef } from "../components/ParticleBurst";
import ShareListModal from "../components/ShareListModal";
import Skeleton from "../components/Skeleton";
import { useAlert } from "../context/AlertContext";
import { useNotifications } from "../context/NotificationContext";
import { useTheme } from "../context/ThemeContext";
import { useTour } from "../context/TourContext";
import { FONT, LOGO, listPalette } from "../design/tokens";
import { useTourOnFocus } from "../hooks/useTourOnFocus";
import { onLaunchDone } from "../services/launchGate";
import { useTourTarget } from "../hooks/useTourTarget";
import TourTargetView from "../components/TourTargetView";
import { onUi } from "../services/uiBus";
import { onListImportanceChange, releaseImportantIfDone } from "../services/listImportance";
import { navigationRef } from "../navigation/navigationRef";
import type { RootStackParamList } from "../navigation/types";
import { Button as NativeButton, ContextMenu, Host, RNHostView } from "@expo/ui/swift-ui";
import { confirmDestructive, confirmThen } from "../services/confirm";
import { playCreateFeedback, playDeleteFeedback } from "../services/feedback";
import { syncSiriLists } from "../services/siriSync";
import { openSupport } from "../services/supportBus";
import {
  getAnyAppCache,
  getCachedUsername,
  getHomeCache,
  getHomePrefs,
  getListTodosCache,
  getLastListsCount,
  setHomeCache,
  onListTodosChanged,
  setHomePrefs,
  setLastListsCount,
  setListTodosCache,
  updateListTodosCacheTodos,
} from "../services/storage";
import { applyListImportant, noteListImportant } from "../services/importantOverrides";
import {
  applyPendingToHome,
  enqueueArchiveList,
  enqueueCreateCategory,
  enqueueCreateList,
  enqueueDeleteList,
  enqueueEditCategory,
  enqueueEditList,
  enqueueToggleTodo,
  fetchSettled,
  nextTempId,
  onTempIdResolved,
  processQueue,
} from "../services/syncQueue";
import { withNetworkPriority } from "../services/prefetch";
import type { Category, ListSortOption, TodoList } from "../types/todo";

type Props = NativeStackScreenProps<RootStackParamList, "Home">;

/** Scorrimento delle card quando cambiano posto (variante A dell'anteprima). */
const LIST_SLIDE = LinearTransition.duration(650).easing(Easing.bezier(0.22, 1, 0.36, 1).factory());

export default function HomeScreen({ navigation, route }: Props) {
  // La stessa schermata serve le schede Liste (attive) e Archivio.
  const showArchived = (route.params as { archived?: boolean } | undefined)?.archived === true;
  const { theme } = useTheme();
  const { tokens: t } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const particleBurstRef = useRef<ParticleBurstRef>(null);
  const { unreadCount, showPopup, setShowPopup } = useNotifications();

  // Snapshot dell'ultimo stato salvato, letto UNA volta in modo sincrono
  // prima del primo render: liste, categorie, categoria selezionata,
  // ordinamenti e profilo sono già al loro posto al primo frame. La rete
  // non serve a mostrare la Home, solo ad aggiornarla in silenzio.
  const [snapshot] = useState(() => {
    const username = getCachedUsername();
    const cachedLists = username ? getHomeCache<TodoList[]>("lists", username) : null;
    const cachedCategories = username ? getHomeCache<Category[]>("categories", username) : null;
    const prefs = getHomePrefs();
    return {
      username,
      lists: cachedLists,
      categories: cachedCategories ?? [],
      prefs,
      profile: username ? getAnyAppCache<{ id: number }>("profile") : null,
    };
  });

  const [user, setUser] = useState<{ id: number } | null>(snapshot.profile);
  const [lists, setLists] = useState<TodoList[]>(snapshot.lists ?? []);
  const [categories, setCategories] = useState<Category[]>(snapshot.categories);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(() => {
    const id = snapshot.prefs?.selectedCategoryId;
    if (id === null || id === undefined) return null;
    return snapshot.categories.find((c) => c.id === id) ?? null;
  });
  const [sortOption, setSortOption] = useState<ListSortOption>(snapshot.prefs?.listSort ?? "created");
  const [categorySortAlpha, setCategorySortAlpha] = useState(snapshot.prefs?.categorySortAlpha ?? false);

  // Copie sempre aggiornate dello stato, leggibili dalle callback memoizzate
  // (fetchLists/fetchCategories) senza doverle rigenerare a ogni modifica.
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const listsRef = useRef(lists);
  listsRef.current = lists;

  // Modalità selezione (ex "modifica"): tocchi sulle card = spunte, le azioni
  // (modifica, archivia, condividi, elimina) agiscono sulle card scelte.
  const [editMode, setEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  // Comandi della barra di ricerca nativa: serve a chiuderne la tastiera/stato attivo
  // prima di aprire una lista e al ritorno, altrimenti la Home restava bloccata.
  const searchBarRef = useRef<SearchBarCommands>(null);
  const savedSearchRef = useRef<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Lo scheletro serve solo al primissimo avvio dopo il login, quando non c'è
  // ancora nessuna cache: da lì in poi la Home è subito piena.
  const [isLoadingLists, setIsLoadingLists] = useState(snapshot.lists === null);
  // Quante ListCardSkeleton mostrare mentre isLoadingLists è true: il numero
  // di liste dell'ultimo caricamento riuscito (persistito), così lo skeleton
  // non è mai un numero a caso di placeholder scollegato dal contenuto reale.
  const [skeletonCount, setSkeletonCount] = useState(() => getLastListsCount() ?? 3);
  const { showAlert } = useAlert();
  const { startTour, restartTour, resetAllTours, skipAllTours, rehydrated: toursRehydrated } = useTour();
  useTourOnFocus((route.params as { archived?: boolean } | undefined)?.archived === true ? "archive" : "home", 1100);
  const categoryPickerTarget = useTourTarget("category-picker-button");

  // Tour di benvenuto al primo focus utile: aspetta che TourProvider abbia
  // finito di leggere lo stato persistito (rehydrated) invece di un
  // setTimeout a tempo fisso dentro useFocusEffect, la cui closure su
  // startTour resta congelata al primo focus — se a quel punto la
  // rehydration non era ancora pronta, startTour restava per sempre quello
  // "vecchio" che si rifiuta di partire, e il tour non compariva più.
  const welcomeTourAttemptedRef = useRef(false);
  useEffect(() => {
    if (!toursRehydrated || welcomeTourAttemptedRef.current) return;
    welcomeTourAttemptedRef.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onLaunchDone(() => {
      timer = setTimeout(() => startTour("welcome"), 900);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [toursRehydrated, startTour]);

  // Modale lista
  const [showForm, setShowForm] = useState(false);
  const [editListId, setEditListId] = useState<number | null>(null);
  const [newListName, setNewListName] = useState("");
  const [newListColor, setNewListColor] = useState("blue");
  const [newListCategory, setNewListCategory] = useState<number | null>(null);

  // Modale categoria
  const [showCatForm, setShowCatForm] = useState(false);
  const [editCatId, setEditCatId] = useState<number | null>(null);
  const [catName, setCatName] = useState("");

  const [shareListTarget, setShareListTarget] = useState<TodoList | null>(null);
  // Anteprima con azioni (pressione lunga su una card).
  const [previewListId, setPreviewListId] = useState<number | null>(null);
  const [liftedListId, setLiftedListId] = useState<number | null>(null);
  // Lo scorrimento delle card vale SOLO per i riordini voluti dall'utente
  // (es. segna importante). Se l'ordine cambia per i dati (si torna da una
  // lista modificata, arriva la fetch) le card si assestano senza muoversi.
  const [sliding, setSliding] = useState(false);
  // "+ Nuova" categoria dal form lista: dopo averla creata (o annullata) si
  // torna al form lista senza perdere quel che era stato scritto.
  const catFromFormRef = useRef(false);

  // Il tour (montato fuori dalle schermate) chiede di aprire il form "nuova
  // lista" con il pulsante finale "Crea la prima lista".
  useEffect(
    () =>
      onUi((event) => {
        if (event !== "newList" || showArchived) return;
        setEditListId(null);
        setNewListName("");
        setNewListColor("blue");
        setNewListCategory(null);
        setShowForm(true);
      }),
    [showArchived]
  );

  // `silent`: quando la cache locale ha già mostrato qualcosa, la fetch di
  // aggiornamento gira dietro le quinte senza far ricomparire lo skeleton —
  // solo il primissimo avvio (nessuna cache) mostra un caricamento visibile.
  const fetchLists = useCallback(
    async (silent = false, username?: string) => {
      if (!silent) setIsLoadingLists(true);
      try {
        const fetched = await fetchSettled(() => fetchAllLists());
        if (Array.isArray(fetched)) {
          // Riapplica ciò che l'utente ha fatto ma il server non conosce
          // ancora (liste create/eliminate/modificate in coda).
          const data = applyListImportant(applyPendingToHome(fetched, categoriesRef.current).lists);
          setLists(data);
          // Anche 0 va persistito: altrimenti un utente senza liste continua a
          // vedere lo skeleton count di default (3) a ogni apertura, invece
          // di 0 skeleton per uno stato realmente vuoto.
          setLastListsCount(data.length);
          if (username) setHomeCache("lists", data, username);
          // Tiene aggiornato l'elenco liste che Siri propone per "aggiungi
          // <todo> a <lista>": deve riflettere sempre le liste vere, non
          // solo quelle dell'ultima apertura in cui l'utente le ha viste.
          syncSiriLists(data.map((l) => ({ id: l.id, name: l.name })));
        }
      } catch (err) {
        console.error("Errore nel caricamento liste:", err);
        // Silenzioso: la cache mostrata resta valida, un fallimento in
        // background non deve interrompere l'utente con un alert per un
        // refresh che lui non ha nemmeno richiesto esplicitamente.
        if (!silent) showAlert("error", "Impossibile caricare le liste. Controlla la connessione.");
      } finally {
        setIsLoadingLists(false);
      }
    },
    [showAlert]
  );

  const fetchCategories = useCallback(
    async (silent = false, username?: string) => {
      try {
        const fetched = await fetchSettled(() => fetchAllCategories());
        if (Array.isArray(fetched)) {
          const data = applyPendingToHome([], fetched).categories;
          setCategories(data);
          if (username) setHomeCache("categories", data, username);
        }
        return Array.isArray(fetched) ? applyPendingToHome([], fetched).categories : null;
      } catch (err) {
        console.error("Errore caricamento categorie:", err);
        if (!silent) showAlert("error", "Impossibile caricare le categorie.");
        return null;
      }
    },
    [showAlert]
  );

  // Id dell'utente i cui dati sono attualmente in memoria: React Navigation
  // può riusare la stessa istanza di HomeScreen dopo un logout/login con un
  // account diverso (reset dello stack, ma componente non necessariamente
  // rimontato da zero), lasciando `lists`/`categories`/`user` del vecchio
  // account visibili finché qualcosa non forza un refetch. `useFocusEffect`
  // gira anche in quel caso (a ogni volta che la Home riceve focus), a
  // differenza di un useEffect puro che gira solo al mount del componente.
  const loadedUsernameRef = useRef<string | null>(snapshot.username);
  const categoryAlphaLockUntil = useRef(0);

  // L'assistente ha modificato dei dati: liste e categorie si ricaricano in silenzio.
  useEffect(
    () =>
      onUi((event) => {
        if (event === "dataChanged") {
          // Con l'utente: aggiorna anche la cache su disco, altrimenti al
          // prossimo ritorno in Home comparirebbe per un attimo lo stato vecchio.
          const username = loadedUsernameRef.current ?? snapshot.username ?? undefined;
          fetchLists(true, username);
          fetchCategories(true, username);
        }
      }),
    [fetchLists, fetchCategories]
  );

  // Tornando alla Home si ripristina il testo della ricerca (la ricerca nativa
  // viene disattivata prima di aprire una lista).
  useFocusEffect(
    useCallback(() => {
      const saved = savedSearchRef.current;
      if (saved) {
        savedSearchRef.current = null;
        setSearchQuery(saved);
        searchBarRef.current?.setText(saved);
      }
    }, [])
  );

  useFocusEffect(
    useCallback(() => {
      const load = async () => {
        const resUser = await getCurrentUserJWT();
        if (!resUser) {
          // reset, non replace: azzera l'intero stack, non solo la route in
          // cima — altrimenti lo swipe-back nativo poteva riesumare questa
          // stessa Home (con dati della sessione appena scaduta/invalidata).
          navigationRef.reset({ index: 0, routes: [{ name: "Login" }] });
          return;
        }

        // `resUser.username` manca solo nel profilo di ripiego restituito
        // offline senza cache: trattarlo come un account diverso
        // azzererebbe le liste proprio quando non si possono ricaricare.
        const isDifferentUser =
          !!resUser.username &&
          loadedUsernameRef.current !== null &&
          loadedUsernameRef.current !== resUser.username;
        if (isDifferentUser) {
          // Cambio account rilevato: azzera tutto lo state prima di
          // ricaricare, altrimenti per un istante si vedrebbero ancora le
          // liste del vecchio utente mentre la nuova fetch è in corso.
          setLists([]);
          setCategories([]);
          setSelectedCategory(null);
        }
        const isFirstLoadThisMount = loadedUsernameRef.current === null;
        if (resUser.username) loadedUsernameRef.current = resUser.username;
        setUser(resUser);

        // Le schede Liste e Archivio sono due istanze separate che
        // condividono la cache su disco: a ogni focus si riparte da lì, così
        // una modifica fatta nell'altra (anche offline) si vede subito.
        if (!isFirstLoadThisMount && !isDifferentUser && loadedUsernameRef.current) {
          const cl = getHomeCache<TodoList[]>("lists", loadedUsernameRef.current);
          const cc = getHomeCache<Category[]>("categories", loadedUsernameRef.current);
          if (cc) setCategories(applyPendingToHome([], cc).categories);
          if (cl) setLists(applyPendingToHome(cl, cc ?? categoriesRef.current).lists);
        }

        // Cache locale mostrata subito, prima di qualunque fetch di rete:
        // solo al primissimo focus di questo mount viene riletta da disco
        // (i focus successivi hanno già lo state in memoria). In entrambi i
        // casi, se c'è già qualcosa da mostrare (da disco o da uno stato
        // precedente), la fetch di refresh che segue deve restare silenziosa
        // — altrimenti ogni volta che si torna in Home ricompare lo
        // skeleton anche se le liste sono già visibili a schermo.
        // La cache è già nello stato iniziale (vedi `snapshot`): la fetch di
        // aggiornamento è silenziosa se c'è qualcosa da mostrare.
        const hadCache = !isDifferentUser && (snapshot.lists !== null || !isFirstLoadThisMount);
        try {
          // Priorità sul prefetch in background (backend a worker singolo):
          // queste sono richieste che l'utente sta aspettando a vista.
          const [order, alpha] = await withNetworkPriority(() =>
            Promise.all([fetchListsSortOrder(), fetchCategorySortAlpha()])
          );
          // null = risposta non valida/offline: si tiene il valore già in uso
          // (e salvato) invece di sovrascriverlo con un default.
          if (order !== null) {
            setSortOption(order);
            setHomePrefs({ listSort: order });
          }
          // Una scelta appena fatta dall'utente vince per qualche secondo sulla
          // risposta del server, che può essere ancora quella vecchia (il PATCH
          // è in volo su un backend a worker singolo): senza, l'ordine tornava
          // indietro da solo e sembrava che il comando non facesse nulla.
          if (alpha !== null && Date.now() > categoryAlphaLockUntil.current) {
            setCategorySortAlpha(alpha);
            setHomePrefs({ categorySortAlpha: alpha });
          }
        } catch (err) {
          console.error("Impossibile caricare preferenze:", err);
        }

        const [, categoriesData] = await withNetworkPriority(() =>
          Promise.all([
            fetchLists(hadCache, resUser.username),
            fetchCategories(hadCache, resUser.username),
          ])
        );

        try {
          const result = await getSelectedCategory();
          // Si tocca la selezione solo con risposte valide: se la rete manca
          // o le categorie non si sono caricate, resta quella ripristinata
          // dal disco (altrimenti si perdeva a ogni riapertura offline).
          const hasSelectionField =
            !!result && Object.prototype.hasOwnProperty.call(result, "selected_category");
          if (hasSelectionField && categoriesData) {
            if (result.selected_category !== null && result.selected_category !== undefined) {
              const cat = categoriesData.find((c) => c.id === result.selected_category);
              setSelectedCategory(cat ?? null);
              setHomePrefs({ selectedCategoryId: cat ? cat.id : null });
            } else {
              setSelectedCategory(null);
              setHomePrefs({ selectedCategoryId: null });
            }
          }
        } catch (err) {
          console.warn("Impossibile caricare la categoria selezionata:", err);
        }

      };
      load();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [navigation, fetchLists, fetchCategories])
  );

  const handleSortChange = async (newOpt: ListSortOption) => {
    setSortOption(newOpt);
    setHomePrefs({ listSort: newOpt });
    const messages: Record<ListSortOption, string> = {
      created: "Ordinamento: Più recente",
      alphabetical: "Ordinamento: Alfabetico",
      complete: "Ordinamento: Per completezza",
    };
    showAlert("success", messages[newOpt]);
    updateListsSortOrder(newOpt);
  };

  /** Salva su disco lo stato locale subito dopo una modifica: se l'app viene
   * chiusa prima della prossima fetch, alla riapertura si vede già il
   * risultato (le operazioni non sincronizzate restano nella coda). */
  const persistHome = (nextLists: TodoList[] | null, nextCategories: Category[] | null) => {
    const username = loadedUsernameRef.current ?? snapshot.username;
    if (!username) return;
    if (nextLists) setHomeCache("lists", nextLists, username);
    if (nextCategories) setHomeCache("categories", nextCategories, username);
  };

  // Le card mostrano quante ToDo ci sono da fare/completate: quando una lista
  // cambia le proprie ToDo in locale (aggiunta, spunta, eliminazione — anche
  // offline) il riepilogo si aggiorna subito, senza aspettare il server.
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const unsubscribe = onListTodosChanged((changedListId, todos) => {
      const summary = (todos as Array<{ id: number; title?: string; completed: boolean; is_important?: boolean }>).map((t) => ({
        id: t.id,
        title: t.title,
        completed: t.completed,
        is_important: t.is_important,
      }));
      setLists((prev) => {
        if (!prev.some((l) => l.id === changedListId)) return prev;
        return prev.map((l) => (l.id === changedListId ? { ...l, todos: summary } : l));
      });
      // Scrittura su disco ritardata: le spunte ravvicinate non devono
      // riserializzare l'intera cache delle liste a ogni tap.
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
      persistTimerRef.current = setTimeout(() => {
        persistTimerRef.current = null;
        const username = loadedUsernameRef.current ?? snapshot.username;
        if (username) setHomeCache("lists", listsRef.current, username);
      }, 600);
    });
    return () => {
      unsubscribe();
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () =>
      onListImportanceChange((id, value) => {
        setLists((prev) => prev.map((l) => (l.id === id ? { ...l, is_important: value } : l)));
      }),
    []
  );

  // Quando il server conferma una creazione, l'ID temporaneo diventa quello
  // reale — nello stato della Home, nella categoria selezionata e nella cache.
  useEffect(() => {
    return onTempIdResolved((tempId, realId) => {
      const swapList = (l: TodoList): TodoList => (l.id === tempId ? { ...l, id: realId } : l);
      const swapCategory = (c: Category | null | undefined): Category | null | undefined =>
        c && c.id === tempId ? { ...c, id: realId } : c;
      const nextLists = listsRef.current.map((l) => ({ ...swapList(l), category: swapCategory(l.category) }));
      const nextCategories = categoriesRef.current.map((c) => swapCategory(c) as Category);
      setLists(nextLists);
      setCategories(nextCategories);
      setSelectedCategory((prev) => (prev && prev.id === tempId ? { ...prev, id: realId } : prev));
      persistHome(nextLists, nextCategories);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateOrEditList = async () => {
    if (!newListName.trim()) {
      showAlert("warning", "Inserisci un nome per la lista");
      return;
    }

    const category = newListCategory ? categories.find((c) => c.id === newListCategory) || null : null;

    if (editListId !== null) {
      const nextLists = lists.map((list) =>
        list.id === editListId
          ? { ...list, name: newListName, color: newListColor, category }
          : list
      );
      setLists(nextLists);
      persistHome(nextLists, null);
      showAlert("success", "Lista modificata con successo!");
      enqueueEditList({
        listId: editListId,
        name: newListName,
        color: newListColor,
        categoryId: newListCategory,
      }).then(processQueue);
    } else {
      // La lista compare SUBITO con un ID temporaneo: il server la crea in
      // background e l'ID reale la sostituisce appena risponde (vedi
      // onTempIdResolved sopra). Niente attesa, niente errore se si è
      // offline: la creazione resta in coda.
      const tempId = await nextTempId();
      const newList: TodoList = {
        id: tempId,
        name: newListName,
        color: newListColor,
        created_at: new Date().toISOString(),
        // `todos: []`: ogni `.filter`/`.length` su `list.todos` sparso nella
        // UI (conteggi, ordinamento) richiede che l'array esista sempre.
        todos: [],
        category,
        is_owner: true,
        is_archived: false,
        can_edit: true,
      };
      const nextLists = [...lists, newList];
      setLists(nextLists);
      persistHome(nextLists, null);
      // Dettaglio già apribile subito, anche prima della conferma del server.
      setListTodosCache(tempId, {
        name: newListName,
        color: newListColor,
        is_owner: true,
        todos: [],
      });
      enqueueCreateList({
        tempId,
        name: newListName,
        color: newListColor,
        categoryId: newListCategory,
        createdAt: newList.created_at,
      }).then(processQueue);

      showAlert("success", "Lista creata con successo!");
      playCreateFeedback();
      const { width, height } = Dimensions.get("window");
      particleBurstRef.current?.trigger(width / 2, height / 2, "#3B82F6");
    }

    setShowForm(false);
    setEditListId(null);
    setNewListName("");
    setNewListColor("blue");
    setNewListCategory(null);
  };

  const handleEditList = (list: TodoList) => {
    setEditListId(list.id);
    setNewListName(list.name);
    setNewListColor(list.color);
    setNewListCategory(list.category?.id ?? null);
    setShowForm(true);
  };

  const handleDeleteList = async (id: number) => {
    const nextLists = lists.filter((list) => list.id !== id);
    setLists(nextLists);
    persistHome(nextLists, null);
    showAlert("success", "Lista eliminata");
    playDeleteFeedback();
    const { width, height } = Dimensions.get("window");
    particleBurstRef.current?.trigger(width / 2, height / 2, "#DC2626");
    enqueueDeleteList(id).then(processQueue);
  };

  /** Spunta/riapre una ToDo dall'anteprima della lista: stesso percorso
   * local-first del dettaglio (stato + cache + coda di sincronizzazione). */
  const handleToggleTodoFromPreview = (list: TodoList, todoId: number) => {
    const current = listsRef.current.find((l) => l.id === list.id);
    if (!current) return;
    // Completare una ToDo importante le toglie "importante".
    const clearImportant = !!current.todos.find((x) => x.id === todoId && !x.completed && x.is_important);
    if (clearImportant) noteTodoImportant(todoId, false);
    const flip = <T extends { id: number; completed: boolean; is_important?: boolean }>(x: T): T =>
      x.id === todoId ? { ...x, completed: !x.completed, ...(!x.completed ? { is_important: false } : {}) } : x;
    const toggled = current.todos.map(flip);
    const nextLists = listsRef.current.map((l) => (l.id === list.id ? { ...l, todos: toggled } : l));
    setLists(nextLists);
    persistHome(nextLists, null);
    // Se il dettaglio della lista è in cache lo si tiene allineato (e la sua
    // scrittura notifica già il riepilogo della card).
    const cached = getListTodosCache<{ todos?: Array<{ id: number; completed: boolean }> }>(list.id);
    if (cached?.todos) {
      updateListTodosCacheTodos(
        list.id,
        cached.todos.map(flip)
      );
    }
    releaseImportantIfDone(list.id, current.todos, toggled);
    enqueueToggleTodo(todoId).then(processQueue);
  };

  const handleArchiveList = async (id: number, isCurrentlyArchived: boolean) => {
    const nextLists = lists.map((list) =>
      list.id === id ? { ...list, is_archived: !isCurrentlyArchived } : list
    );
    setLists(nextLists);
    persistHome(nextLists, null);
    showAlert("success", isCurrentlyArchived ? "Lista ripristinata" : "Lista archiviata");
    enqueueArchiveList(id, !isCurrentlyArchived).then(processQueue);
  };

  const handleCreateOrEditCat = async () => {
    if (!catName.trim()) {
      showAlert("warning", "Inserisci un nome per la categoria");
      return;
    }

    if (editCatId) {
      const nextCategories = categories.map((cat) => (cat.id === editCatId ? { ...cat, name: catName } : cat));
      setCategories(nextCategories);
      persistHome(null, nextCategories);
      showAlert("success", "Categoria modificata!");
      enqueueEditCategory(editCatId, catName).then(processQueue);
    } else {
      const tempId = await nextTempId();
      const created: Category = { id: tempId, name: catName, is_owner: true };
      const nextCategories = [...categories, created];
      setCategories(nextCategories);
      persistHome(null, nextCategories);
      showAlert("success", "Categoria creata!");
      enqueueCreateCategory({ tempId, name: catName }).then(processQueue);
      if (catFromFormRef.current) setNewListCategory(tempId);
      else setTimeout(() => startTour("categories"), 500);
    }

    setShowCatForm(false);
    setEditCatId(null);
    setCatName("");
    if (catFromFormRef.current) {
      catFromFormRef.current = false;
      setTimeout(() => setShowForm(true), 280);
    }
  };

  const cancelCatForm = () => {
    setShowCatForm(false);
    setEditCatId(null);
    setCatName("");
    if (catFromFormRef.current) {
      catFromFormRef.current = false;
      setTimeout(() => setShowForm(true), 280);
    }
  };

  const cancelListForm = () => {
    setShowForm(false);
    setEditListId(null);
  };

  const handleSelectCategory = async (cat: Category | null) => {
    setSelectedCategory(cat);
    setHomePrefs({ selectedCategoryId: cat ? cat.id : null });
    // Il filtro si applica subito; il salvataggio sul server va in
    // background (una categoria ancora temporanea non si salva: lo farà la
    // prossima selezione, a creazione confermata).
    if (!cat || cat.id > 0) {
      saveSelectedCategory(cat ? cat.id : null).catch((err) => {
        console.error("Errore salvataggio categoria selezionata:", err);
      });
    }
    showAlert("success", cat ? `Filtro: ${cat.name}` : "Filtro: Tutte le categorie");
  };

  // --- Filtri e ordinamento ---
  const searchFilteredLists = useMemo(() => {
    if (!searchQuery.trim()) return lists;
    const query = searchQuery.toLowerCase().trim();
    return lists.filter((list) => {
      if (list.name?.toLowerCase().includes(query)) return true;
      return list.todos?.some((todo) =>
        (todo.text || todo.title || "").toLowerCase().includes(query)
      );
    });
  }, [lists, searchQuery]);

  const categoryFilteredLists = selectedCategory
    ? searchFilteredLists.filter((l) => l.category?.id === selectedCategory.id)
    : searchFilteredLists;

  const filteredLists = categoryFilteredLists.filter((l) =>
    showArchived ? l.is_archived : !l.is_archived
  );

  const rankedLists = useMemo(() => {
    const sorted = [...filteredLists].sort((a, b) => {
      if (sortOption === "alphabetical") return a.name.localeCompare(b.name);
      if (sortOption === "complete") {
        // In cima le liste con più ToDo ancora da fare; a parità, ordine
        // alfabetico (stabile: niente scambi casuali fra liste uguali).
        const aLeft = a.todos.filter((t) => !t.completed).length;
        const bLeft = b.todos.filter((t) => !t.completed).length;
        return bLeft - aLeft || a.name.localeCompare(b.name);
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    // Le liste importanti stanno sempre in cima (ordine relativo invariato).
    return [...sorted.filter((l) => l.is_important), ...sorted.filter((l) => !l.is_important)];
  }, [filteredLists, sortOption]);

  // Uscendo dalla Home le card restano dove sono: il nuovo ordine si applica
  // al ritorno, a transizione finita, con lo scorrimento, invece di trovarle
  // già saltate (o vederle saltare) rientrando.
  const [heldOrder, setHeldOrder] = useState<number[] | null>(null);
  const shownOrderRef = useRef<number[]>([]);
  useFocusEffect(
    useCallback(() => {
      let done: ReturnType<typeof setTimeout> | undefined;
      const release = setTimeout(() => {
        setSliding(true);
        // Un frame dopo: l'animazione di layout dev'essere già attiva quando
        // le card cambiano posto.
        requestAnimationFrame(() => setHeldOrder(null));
        done = setTimeout(() => setSliding(false), 1100);
      }, 380);
      return () => {
        clearTimeout(release);
        if (done) clearTimeout(done);
        setSliding(false);
        setHeldOrder(shownOrderRef.current);
      };
    }, [])
  );
  const sortedLists = useMemo(() => {
    if (!heldOrder) return rankedLists;
    const at = new Map(heldOrder.map((id, i) => [id, i]));
    // Le liste nuove (non ancora viste) restano dove le mette l'ordinamento.
    return [...rankedLists].sort((a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1));
  }, [rankedLists, heldOrder]);
  shownOrderRef.current = sortedLists.map((l) => l.id);

  const sortedCategories = useMemo(
    () => (categorySortAlpha ? [...categories].sort((a, b) => a.name.localeCompare(b.name)) : categories),
    [categories, categorySortAlpha]
  );

  const groupedLists = useMemo(() => {
    const groups: { categoryName: string; lists: TodoList[] }[] = [];

    if (!selectedCategory) {
      const uncategorized = sortedLists.filter((l) => !l.category);
      if (uncategorized.length > 0) {
        groups.push({ categoryName: "Senza categoria", lists: uncategorized });
      }

      const categoriesWithLists = categories
        .map((cat) => ({
          categoryName: cat.name,
          lists: sortedLists.filter((l) => l.category?.id === cat.id),
        }))
        .filter((g) => g.lists.length > 0);

      if (categorySortAlpha) {
        categoriesWithLists.sort((a, b) => a.categoryName.localeCompare(b.categoryName));
      }

      groups.push(...categoriesWithLists);
    } else {
      groups.push({ categoryName: selectedCategory.name, lists: sortedLists });
    }

    return groups;
  }, [sortedLists, categories, selectedCategory, categorySortAlpha]);

  const pendingTotal = useMemo(
    () => lists.filter((l) => !l.is_archived).reduce((n, l) => n + l.todos.filter((x) => !x.completed).length, 0),
    [lists]
  );
  const archivedTotal = useMemo(() => lists.filter((l) => l.is_archived).length, [lists]);

  // --- Selezione multipla ---
  const selectedLists = useMemo(() => lists.filter((l) => selectedIds.includes(l.id)), [lists, selectedIds]);
  const allOwned = selectedLists.length > 0 && selectedLists.every((l) => l.is_owner !== false);

  const exitEditMode = useCallback(() => {
    setEditMode(false);
    setSelectedIds([]);
    showAlert("success", "Selezione terminata");
  }, [showAlert]);

  const enterEditMode = useCallback(
    (firstId?: number) => {
      setEditMode(true);
      setSelectedIds(firstId !== undefined ? [firstId] : []);
      showAlert("warning", "Seleziona le liste su cui agire");
    },
    [showAlert]
  );

  const toggleSelected = (id: number) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const handleArchiveSelected = () => {
    const targets = selectedLists;
    if (targets.length === 0) return;
    const archiving = !showArchived;
    const ids = new Set(targets.map((l) => l.id));
    const nextLists = listsRef.current.map((l) => (ids.has(l.id) ? { ...l, is_archived: archiving } : l));
    setLists(nextLists);
    persistHome(nextLists, null);
    targets.forEach((l) => enqueueArchiveList(l.id, archiving).then(processQueue));
    showAlert(
      "success",
      targets.length === 1
        ? archiving ? "Lista archiviata" : "Lista ripristinata"
        : archiving ? `${targets.length} liste archiviate` : `${targets.length} liste ripristinate`
    );
    setSelectedIds([]);
  };

  const applyImportant = (targets: TodoList[]) => {
    if (targets.length === 0) return;
    // Se sono tutte già importanti le si toglie, altrimenti le si segna tutte.
    const value = !targets.every((l) => l.is_important);
    const ids = new Set(targets.map((l) => l.id));
    targets.forEach((l) => noteListImportant(l.id, value));
    setSliding(true);
    setTimeout(() => setSliding(false), 1100);
    if (targets.length === 1) {
      setLiftedListId(targets[0].id);
      setTimeout(() => setLiftedListId(null), 900);
    }
    const nextLists = listsRef.current.map((l) => (ids.has(l.id) ? { ...l, is_important: value } : l));
    setLists(nextLists);
    persistHome(nextLists, null);
    targets.forEach((l) => {
      setListImportant(l.id, value).catch(() => {
        noteListImportant(l.id, !value);
        const back = listsRef.current.map((x) => (x.id === l.id ? { ...x, is_important: !value } : x));
        setLists(back);
        persistHome(back, null);
        showAlert("error", "Impossibile aggiornare la lista. Riprova.");
      });
    });
    showAlert(
      "success",
      targets.length === 1
        ? value ? "Lista segnata come importante" : "Lista non più importante"
        : value ? `${targets.length} liste importanti` : `${targets.length} liste non più importanti`
    );
  };

  const handleDeleteSelected = async () => {
    const targets = selectedLists;
    if (targets.length === 0) return;
    const ok = await confirmDestructive({
      message:
        targets.length > 1
          ? `Eliminare ${targets.length} liste con tutte le loro ToDo? Non si può annullare.`
          : `Eliminare «${targets[0].name}» e tutte le sue ToDo? Non si può annullare.`,
      confirmLabel: targets.length > 1 ? `Elimina ${targets.length} liste` : "Elimina lista",
      dark: t.dark,
    });
    if (!ok) return;
    const ids = new Set(targets.map((l) => l.id));
    const nextLists = listsRef.current.filter((l) => !ids.has(l.id));
    setLists(nextLists);
    persistHome(nextLists, null);
    targets.forEach((l) => enqueueDeleteList(l.id).then(processQueue));
    showAlert("success", targets.length === 1 ? "Lista eliminata" : `${targets.length} liste eliminate`);
    playDeleteFeedback();
    const { width, height } = Dimensions.get("window");
    particleBurstRef.current?.trigger(width / 2, height / 2, "#DC2626");
    setSelectedIds([]);
  };

  // --- Categorie: ordine A–Z, eliminazione ---
  const handleToggleCategorySort = () => {
    const next = !categorySortAlpha;
    categoryAlphaLockUntil.current = Date.now() + 20000;
    setCategorySortAlpha(next);
    setHomePrefs({ categorySortAlpha: next });
    showAlert("success", next ? "Categorie in ordine alfabetico" : "Categorie nell'ordine di creazione");
    updateCategorySortAlpha(next).catch((err) => console.error("Errore salvataggio ordine categorie:", err));
  };

  const handleDeleteCategory = async (target?: Category) => {
    const cat = target ?? selectedCategory;
    if (!cat) return;
    const ok = await confirmDestructive({
      message: `Eliminare la categoria «${cat.name}»? Le sue liste restano, ma senza categoria.`,
      confirmLabel: "Elimina categoria",
      dark: t.dark,
    });
    if (!ok) return;
    const nextCategories = categoriesRef.current.filter((c) => c.id !== cat.id);
    // Le liste della categoria eliminata restano, ma senza categoria.
    const nextLists = listsRef.current.map((l) => (l.category?.id === cat.id ? { ...l, category: null } : l));
    setCategories(nextCategories);
    setLists(nextLists);
    // Se era la categoria in uso si torna a "Tutte"; altrimenti resta com'è.
    const wasSelected = selectedCategory?.id === cat.id;
    if (wasSelected) {
      setSelectedCategory(null);
      setHomePrefs({ selectedCategoryId: null });
    }
    persistHome(nextLists, nextCategories);
    showAlert("success", "Categoria eliminata");
    if (cat.id > 0) {
      try {
        await deleteCategory(cat.id);
        if (wasSelected) saveSelectedCategory(null).catch(() => {});
      } catch (err) {
        console.error("Errore eliminazione categoria:", err);
        showAlert("error", "Impossibile eliminare la categoria. Controlla la connessione.");
      }
    }
  };

  // Pull-to-refresh: stessa sequenza del focus, ma visibile.
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const resUser = await getCurrentUserJWT();
      const username = resUser?.username ?? loadedUsernameRef.current ?? undefined;
      await Promise.all([fetchLists(true, username), fetchCategories(true, username)]);
    } finally {
      setRefreshing(false);
    }
  }, [fetchLists, fetchCategories]);

  // --- Intestazione nativa: titolo, azioni e menu in vetro ---
  useLayoutEffect(() => {
    const sortLabels: Record<ListSortOption, string> = {
      created: "Più recente",
      alphabetical: "Alfabetico",
      complete: "Per completezza",
    };
    const openNewList = () => {
      setShowForm(true);
      setEditListId(null);
      setNewListName("");
      setNewListColor("blue");
      setNewListCategory(null);
    };

    if (editMode) {
      const n = selectedIds.length;
      navigation.setOptions({
        title: n === 0 ? "Seleziona liste" : n === 1 ? "1 selezionata" : `${n} selezionate`,
        headerSearchBarOptions: undefined,
        unstable_headerLeftItems: () => [
          { type: "button", label: "Tutte", onPress: () => setSelectedIds(sortedLists.map((l) => l.id)) },
        ],
        unstable_headerRightItems: () => [
          {
            type: "menu",
            label: "Azioni",
            icon: { type: "sfSymbol", name: "ellipsis.circle" },
            menu: {
              items: [
                {
                  type: "action",
                  label: "Modifica",
                  icon: { type: "sfSymbol", name: "pencil" },
                  disabled: n !== 1,
                  onPress: () => {
                    const l = selectedLists[0];
                    if (l) handleEditList(l);
                  },
                },
                {
                  type: "action",
                  label: showArchived ? "Ripristina" : "Archivia",
                  icon: { type: "sfSymbol", name: showArchived ? "tray.and.arrow.up" : "archivebox" },
                  disabled: n === 0,
                  onPress: handleArchiveSelected,
                },
                {
                  type: "action",
                  label: "Condividi",
                  icon: { type: "sfSymbol", name: "person.2" },
                  disabled: n !== 1 || !allOwned,
                  onPress: () => {
                    const l = selectedLists[0];
                    if (l) setShareListTarget(l);
                  },
                },
                {
                  type: "action",
                  label: n > 1 ? `Elimina (${n})` : "Elimina",
                  icon: { type: "sfSymbol", name: "trash" },
                  destructive: true,
                  disabled: n === 0 || !allOwned,
                  onPress: handleDeleteSelected,
                },
              ],
            },
          },
          { type: "button", label: "Fine", variant: "prominent", onPress: exitEditMode },
        ],
      });
      return;
    }

    navigation.setOptions({
      title: showArchived ? "Archivio" : "Le tue liste",
      headerSearchBarOptions: {
        placeholder: "Cerca liste e ToDo",
        ref: searchBarRef,
        placement: "stacked",
        hideWhenScrolling: false,
        // Con la ricerca attiva la barra del titolo non deve sparire (iOS 26):
        // al ritorno da una lista lasciava uno strato che bloccava i tocchi.
        hideNavigationBar: false,
        obscureBackground: false,
        autoCapitalize: "none",
        onChangeText: (e: { nativeEvent: { text: string } }) => setSearchQuery(e.nativeEvent.text),
        onCancelButtonPress: () => setSearchQuery(""),
      },
      unstable_headerLeftItems: () => [
        {
          type: "custom",
          hidesSharedBackground: true,
          element: (
            <Image
              source={t.dark ? LOGO.dark : LOGO.light}
              style={{ width: 96, height: 30 }}
              resizeMode="contain"
              accessibilityLabel="Taskly"
            />
          ),
        },
      ],
      unstable_headerRightItems: () => [
        {
          type: "button",
          label: "Assistente",
          icon: { type: "sfSymbol", name: "sparkles" },
          accessibilityLabel: "Apri assistenza",
          onPress: openSupport,
        },
        {
          type: "button",
          label: "Notifiche",
          icon: { type: "sfSymbol", name: "bell" },
          accessibilityLabel: "Notifiche",
          selected: showPopup,
          badge: unreadCount > 0 ? { value: unreadCount > 9 ? "9+" : unreadCount, style: { backgroundColor: "#E5484D" } } : undefined,
          onPress: () => setShowPopup(!showPopup),
        },
        {
          type: "menu",
          label: "Altro",
          icon: { type: "sfSymbol", name: "ellipsis" },
          menu: {
            items: [
              {
                type: "action",
                label: "Seleziona liste",
                icon: { type: "sfSymbol", name: "checkmark.circle" },
                onPress: () => enterEditMode(),
              },
              {
                type: "submenu",
                label: "Ordina liste",
                icon: { type: "sfSymbol", name: "arrow.up.arrow.down" },
                items: (Object.keys(sortLabels) as ListSortOption[]).map((opt) => ({
                  type: "action" as const,
                  label: sortLabels[opt],
                  state: sortOption === opt ? ("on" as const) : ("off" as const),
                  onPress: () => handleSortChange(opt),
                })),
              },
              {
                type: "action",
                label: "Categorie A–Z",
                icon: { type: "sfSymbol", name: "textformat.abc" },
                state: categorySortAlpha ? "on" : "off",
                onPress: handleToggleCategorySort,
              },
              {
                type: "action",
                label: "Richieste di amicizia",
                icon: { type: "sfSymbol", name: "person.crop.circle.badge.plus" },
                onPress: () => navigation.navigate("FriendRequests"),
              },
              {
                type: "action",
                label: "Rivedi la guida di questa pagina",
                icon: { type: "sfSymbol", name: "questionmark.circle" },
                onPress: () => setTimeout(() => restartTour(showArchived ? "archive" : "home"), 250),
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
        {
          type: "menu",
          label: "Nuovo",
          icon: { type: "sfSymbol", name: "plus" },
          menu: {
            items: [
              {
                type: "action",
                label: "Nuova lista",
                icon: { type: "sfSymbol", name: "list.bullet.rectangle" },
                onPress: openNewList,
              },
              {
                type: "action",
                label: "Nuova categoria",
                icon: { type: "sfSymbol", name: "tag" },
                onPress: () => {
                  setShowCatForm(true);
                  setEditCatId(null);
                  setCatName("");
                },
              },
              {
                type: "action",
                label: "Trova utenti",
                icon: { type: "sfSymbol", name: "person.badge.plus" },
                onPress: () => navigation.navigate("FindUsers"),
              },
            ],
          },
        },
      ],
    });
    // handleEditList/handleArchiveSelected ecc. sono ricreate a ogni render ma
    // leggono sempre lo stato corrente tramite le dipendenze qui sotto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    navigation,
    t.dark,
    showArchived,
    editMode,
    selectedIds,
    sortedLists,
    sortOption,
    categorySortAlpha,
    selectedCategory,
    unreadCount,
    showPopup,
    lists,
  ]);

  const tileWidth = Math.floor((screenWidth - 40 - 12) / 2);
  const dismissKeyboard = Keyboard.dismiss;

  const openList = (list: TodoList, matchedText: string | undefined) => {
    if (editMode) {
      toggleSelected(list.id);
      return;
    }
    // La ricerca nativa va DISATTIVATA prima del push (blur non basta: lo stato
    // "attivo" restava e al ritorno bloccava i tocchi sulle card). Il testo
    // cercato si ripristina quando la Home torna in primo piano.
    if (searchQuery.trim()) savedSearchRef.current = searchQuery;
    searchBarRef.current?.cancelSearch();
    navigation.navigate("ListDetail", {
      listId: list.id,
      todosCount: list.todos.length,
      initialSearch: matchedText ? searchQuery.trim() : undefined,
    });
  };

  // Caricamento a tutto schermo solo se non esiste NESSUN dato salvato (es.
  // login appena fatto con prefetch fallito): altrimenti la Home si mostra
  // subito dalla cache, anche prima di sapere se la sessione è ancora valida.
  if (!user && snapshot.lists === null) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 24, backgroundColor: t.bg }}>
        <Image source={t.dark ? LOGO.dark : LOGO.light} style={{ width: 165, height: 52, resizeMode: "contain" }} />
        <ActivityIndicator size="large" color={t.ink} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={dismissKeyboard}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.sub} />}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
      >
        <PaperBackdrop />
        <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: t.sub, marginBottom: 14 }}>
          {showArchived
            ? archivedTotal === 0 ? "Nessuna lista archiviata" : `${archivedTotal} ${archivedTotal === 1 ? "lista archiviata" : "liste archiviate"}`
            : pendingTotal === 0 ? "Niente da fare, per ora" : `${pendingTotal} ${pendingTotal === 1 ? "attività" : "attività"} da completare`}
        </Text>

        {/* Selettore categoria: chip scorrevoli (target del tour "categories") */}
        <View
          ref={categoryPickerTarget.ref}
          onLayout={categoryPickerTarget.onLayout}
          collapsable={false}
          style={{ marginHorizontal: -20, marginBottom: 18 }}
        >
          <Text
            style={{
              fontFamily: FONT.black,
              fontSize: 12,
              letterSpacing: 0.9,
              textTransform: "uppercase",
              color: t.sub,
              paddingHorizontal: 20,
              marginBottom: 8,
            }}
          >
            Categorie
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
            keyboardShouldPersistTaps="handled"
          >
            <GlassPill label="Tutte" active={selectedCategory === null} onPress={() => handleSelectCategory(null)} />
            {sortedCategories.map((cat) => (
              // Pressione lunga: menù nativo con le due scelte, come sulle ToDo.
              <Host key={cat.id} matchContents colorScheme={t.dark ? "dark" : "light"}>
                <ContextMenu>
                  <ContextMenu.Items>
                    <NativeButton
                      label="Modifica"
                      systemImage="pencil"
                      onPress={() =>
                        setTimeout(() => {
                          setEditCatId(cat.id);
                          setCatName(cat.name);
                          setShowCatForm(true);
                        }, 180)
                      }
                    />
                    <NativeButton
                      label="Elimina"
                      systemImage="trash"
                      role="destructive"
                      onPress={() => setTimeout(() => handleDeleteCategory(cat), 180)}
                    />
                  </ContextMenu.Items>
                  <ContextMenu.Trigger>
                    <RNHostView matchContents>
                      <GlassPill
                        label={cat.name}
                        active={selectedCategory?.id === cat.id}
                        onPress={() => handleSelectCategory(cat)}
                      />
                    </RNHostView>
                  </ContextMenu.Trigger>
                </ContextMenu>
              </Host>
            ))}
          </ScrollView>
        </View>

        {isLoadingLists ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {Array.from({ length: Math.max(skeletonCount, 2) }).map((_, i) => (
              <ListTileSkeleton key={i} width={tileWidth} />
            ))}
          </View>
        ) : sortedLists.length === 0 ? (
          searchQuery.trim() ? (
            <EmptyNote>{`Nessun risultato per "${searchQuery}"`}</EmptyNote>
          ) : (
            <Animated.View key={`empty-${showArchived}`} entering={FadeIn.duration(220)}>
              <Image
                source={
                  theme === "dark"
                    ? require("../../assets/feedback-empty-themedark.png")
                    : require("../../assets/feedback-empty-themelight.png")
                }
                style={{
                  width: screenWidth * 1.15,
                  alignSelf: "center",
                  height: undefined,
                  aspectRatio: 1536 / 1024,
                  resizeMode: "contain",
                }}
              />
            </Animated.View>
          )
        ) : (
          groupedLists.map((group, gi) => (
            <View key={group.categoryName} style={{ marginBottom: 22 }}>
              <Text style={{ fontFamily: FONT.black, fontSize: 22, color: t.ink, marginBottom: 12, letterSpacing: -0.3 }}>
                {group.categoryName}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                {group.lists.map((list, li) => (
                  <Animated.View
                    key={list.id}
                    // Variante A "Scivolamento": quando una lista cambia posto,
                    // tutte scorrono insieme al nuovo posto con una curva
                    // morbida; quella appena spostata passa sopra le altre.
                    layout={sliding ? LIST_SLIDE : undefined}
                    style={{ zIndex: liftedListId === list.id ? 5 : 0 }}
                  >
                  <TourTargetView targetId="home-first-list" enabled={gi === 0 && li === 0}>
                  <ListTile
                    list={list}
                    width={tileWidth}
                    searchQuery={searchQuery}
                    selectMode={editMode}
                    selected={selectedIds.includes(list.id)}
                    onPress={openList}
                    onLongPress={(l) => {
                      if (editMode) toggleSelected(l.id);
                      else setPreviewListId(l.id);
                    }}
                  />
                  </TourTargetView>
                  </Animated.View>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
      <TabBarFade />


      {/* Creazione/modifica lista e categoria: sheet di vetro dal basso */}
      <ListFormSheet
        visible={showForm}
        editing={editListId !== null}
        name={newListName}
        onChangeName={setNewListName}
        color={newListColor}
        onChangeColor={setNewListColor}
        categories={categories}
        categoryId={newListCategory}
        onChangeCategory={setNewListCategory}
        onNewCategory={() => {
          catFromFormRef.current = true;
          setShowForm(false);
          setEditCatId(null);
          setCatName("");
          setTimeout(() => setShowCatForm(true), 280);
        }}
        onCancel={cancelListForm}
        onSubmit={handleCreateOrEditList}
      />

      <CategoryFormSheet
        visible={showCatForm}
        editing={!!editCatId}
        name={catName}
        onChangeName={setCatName}
        onCancel={cancelCatForm}
        onSubmit={handleCreateOrEditCat}
      />

      {/* Pressione lunga: anteprima + azioni */}
      <ListPreview
        list={lists.find((l) => l.id === previewListId) ?? null}
        onClose={() => setPreviewListId(null)}
        onToggleTodo={handleToggleTodoFromPreview}
        onOpen={(l) => openList(l, undefined)}
        onEdit={handleEditList}
        onShare={(l) => setShareListTarget(l)}
        onArchive={(l) => handleArchiveList(l.id, !!l.is_archived)}
        onImportant={(l) => applyImportant([l])}
        onDelete={async (l) => {
          const ok = await confirmDestructive({
            message: `Eliminare «${l.name}» e tutte le sue ToDo? Non si può annullare.`,
            confirmLabel: "Elimina lista",
            dark: t.dark,
          });
          if (ok) handleDeleteList(l.id);
        }}
      />

      <ShareListModal
        isOpen={shareListTarget !== null}
        onClose={() => setShareListTarget(null)}
        listId={shareListTarget?.id ?? 0}
        listName={shareListTarget?.name ?? ""}
        listColor={shareListTarget?.color}
      />

      <ParticleBurst ref={particleBurstRef} />
    </View>
  );
}

function ListTileSkeleton({ width }: { width: number }) {
  return (
    <View style={{ width, minHeight: 132, borderRadius: 26, padding: 14, justifyContent: "space-between" }}>
      <Skeleton className="h-9 w-9 rounded-full" />
      <View style={{ gap: 8 }}>
        <Skeleton className="h-5 w-3/4 rounded-md" />
        <Skeleton className="h-3 w-1/2 rounded-md" />
      </View>
    </View>
  );
}
