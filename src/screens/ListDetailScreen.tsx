import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as Clipboard from "expo-clipboard";
import { Button as NativeButton, ContextMenu, Divider, Host, RNHostView } from "@expo/ui/swift-ui";
import { SymbolView } from "expo-symbols";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import DraggableFlatList from "react-native-draggable-flatlist";
import type { FlatList as GHFlatList } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  fetchAllLists,
  fetchListDetails,
  moveTodo,
  reorderTodos,
  setTodoImportant,
  updateSortOrder,
  type ListDetailsResponse,
} from "../api/todos";
import { getListShares } from "../api/sharing";
import AnimatedCheckbox from "../components/AnimatedCheckbox";
import BubbleModal from "../components/BubbleModal";
import { DialogButtons, DialogCard, DialogInput, DialogTitle } from "../components/Dialog";
import { confirmDestructive, confirmThen } from "../services/confirm";
import DraggableTodoRow from "../components/DraggableTodoRow";
import GlassSurface from "../components/GlassSurface";
import { applyTodoImportant, noteTodoImportant } from "../services/importantOverrides";
import { onUi } from "../services/uiBus";
import { useHeaderHeight } from "@react-navigation/elements";
import { releaseImportantIfDone, restoreImportantIfReleased } from "../services/listImportance";
import BottomFade from "../components/BottomFade";
import WavingFlag from "../components/WavingFlag";
import SwipeDismiss from "../components/SwipeDismiss";
import ImportantBorder, { IMPORTANT_COLOR } from "../components/ImportantBorder";
import MarqueeText from "../components/MarqueeText";
import MoveTodoModal from "../components/MoveTodoModal";
import PaperBackdrop from "../components/PaperBackdrop";
import ParticleBurst, { type ParticleBurstRef } from "../components/ParticleBurst";
import ShareListModal from "../components/ShareListModal";
import SwipeableRow from "../components/SwipeableRow";
import TodoRowSkeleton from "../components/TodoRowSkeleton";
import { useAlert } from "../context/AlertContext";
import { useTheme } from "../context/ThemeContext";
import { useTour } from "../context/TourContext";
import { FONT, listPalette, type Tokens } from "../design/tokens";
import { useTourTarget } from "../hooks/useTourTarget";
import TourTargetView from "../components/TourTargetView";
import type { RootStackParamList } from "../navigation/types";
import {
  enqueueCreateTodo,
  enqueueDeleteTodo,
  enqueueToggleTodo,
  enqueueUpdateTodo,
  nextTempId,
  onTempIdResolved,
  processQueue,
  applyPendingToTodos,
  fetchSettled,
} from "../services/syncQueue";
import { withNetworkPriority } from "../services/prefetch";
import {
  playCreateFeedback,
  playDeleteFeedback,
  playTodoCompleteFeedback,
  playTodoUncompleteFeedback,
} from "../services/feedback";
import {
  getCachedUsername,
  getHomeCache,
  getListTodosCache,
  getListTodosCacheSync,
  setListTodosCache,
  updateListTodosCacheTodos,
} from "../services/storage";
import type { Todo, TodoSortOption } from "../types/todo";

type Props = NativeStackScreenProps<RootStackParamList, "ListDetail">;

/** Oltre questo numero di todo, il map+sort iniziale viene rinviato (di un
 * tick) per non rubare frame all'animazione di ingresso; sotto, si esegue
 * subito perché costa meno di quanto costi all'utente vedere la lista vuota
 * mentre entra.
 *
 * Tenuto basso deliberatamente: misurando l'apertura di una lista da 101
 * todo con una soglia di 150 (quindi con il sort sincrono attivo) si
 * ottenevano l'82% di frame persi e una mediana di 500ms per frame. Il
 * lavoro sincrono in quel punto va limitato a liste davvero piccole, dove è
 * impercettibile. */
const IMMEDIATE_RENDER_THRESHOLD = 40;

/** Solo le prime righe montano il marquee interattivo (titolo che scorre al
 * tap): il suo costo — GestureDetector nativo, worklet Reanimated e un
 * <Text> ombra di misura, più due setState di layout — si paga per OGNI
 * riga, anche per i titoli che non eccedono affatto. Su liste da 100+ todo
 * il totale degrada lo scroll e disturba la virtualizzazione (righe che
 * spariscono). Oltre questa soglia il titolo è semplicemente troncato: chi
 * scorre in fondo a una lista lunga non sta cercando di leggere un titolo
 * tappandoci sopra, e il testo completo resta comunque visibile aprendo la
 * todo in modifica. */
const MARQUEE_ROW_LIMIT = 15;

/** Ingresso a cascata delle prime righe: solo traslazione, mai opacità (un
 * antenato con opacità animata spegnerebbe il Liquid Glass della riga). */
const rowEntering = (index: number) => () => {
  "worklet";
  return {
    initialValues: { transform: [{ translateY: 16 }] },
    animations: { transform: [{ translateY: withDelay(index * 40, withTiming(0, { duration: 320 })) }] },
  };
};

/** Per quanto resta visibile «Annulla» dopo aver eliminato una ToDo. */
const UNDO_MS = 5000;

/** Quanto bisogna aver scrollato prima che compaia la freccia "torna in
 * cima": circa due schermate, così non spunta al primo movimento. Sparisce
 * a metà soglia (isteresi), per non lampeggiare oscillando attorno al
 * valore esatto. */
const SCROLL_TOP_THRESHOLD = 600;
/** ToDo montate per volta nelle liste lunghe (paginazione con spinner). */
const PAGE_SIZE = 30;

/** Altezza dei bottoni tondi della barra flottante (icona 22 + padding 16
 * sopra e sotto): serve a posizionare la freccia "torna in cima" esattamente
 * sopra di essi, senza misurarne il layout a runtime. */
const FLOATING_BUTTON_SIZE = 54;

function effectiveSortOf(data: ListDetailsResponse): TodoSortOption {
  return data.sort_order === "alphabetical" || data.sort_order === "completed"
    ? data.sort_order
    : "created";
}

/** Normalizza i todo di una risposta/cache e li ordina secondo il sort
 * salvato per quella lista. Pura: usabile sia dentro un lazy initializer di
 * useState (primo render sincrono) sia da un effect. */
function buildSortedTodos(data: ListDetailsResponse): Todo[] {
  const todosWithIndex: Todo[] = data.todos.map((t: Todo, index: number) => ({
    ...t,
    _originalIndex: t._originalIndex ?? index,
  }));
  return sortTodos(todosWithIndex, effectiveSortOf(data));
}

/**
 * Testata della lista: card tinta col colore della lista, contatore grande,
 * barra di avanzamento animata e un cerchio di Liquid Glass con la
 * percentuale. Il vetro non ha mai un antenato con opacità animata (Fabric
 * spegnerebbe l'effetto): le animazioni d'ingresso stanno solo sui testi.
 */
function ListHero({
  t,
  pal,
  done,
  total,
  pct,
  sharedWith,
}: {
  t: Tokens;
  pal: { tint: string; dot: string; tile: string };
  done: number;
  total: number;
  pct: number;
  sharedWith: string[];
}) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(pct / 100, { duration: 650 });
  }, [pct, progress]);
  const barStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  const allDone = total > 0 && done === total;
  const scheme = t.dark ? "dark" : "light";

  return (
    <View
      style={{
        marginBottom: 16,
        borderRadius: 28,
        padding: 18,
        backgroundColor: pal.tile,
        borderWidth: 1,
        borderColor: t.line,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Animated.View entering={FadeInDown.duration(340)} style={{ flex: 1 }}>
          <Text style={{ fontFamily: FONT.black, fontSize: 40, lineHeight: 46, color: t.ink }}>
            {total === 0 ? "—" : `${done}/${total}`}
          </Text>
          <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: t.tileSub }}>
            {total === 0 ? "Nessuna ToDo, aggiungine una" : allDone ? "Tutto fatto, bravo!" : "ToDo fatte"}
          </Text>
        </Animated.View>
        <View style={{ width: 68, height: 68, borderRadius: 34, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
          <GlassSurface
            style={StyleSheet.absoluteFill}
            colorScheme={scheme}
            tint={scheme}
            tintColor={pal.dot + "33"}
            intensity={70}
          />
          <Text style={{ fontFamily: FONT.black, fontSize: 19, color: pal.dot }}>{pct}%</Text>
        </View>
      </View>

      <View style={{ marginTop: 16, height: 8, borderRadius: 4, backgroundColor: t.bar, overflow: "hidden" }}>
        <Animated.View style={[{ height: 8, borderRadius: 4, backgroundColor: pal.dot }, barStyle]} />
      </View>

      {sharedWith.length > 0 && (
        <View
          style={{
            marginTop: 14,
            alignSelf: "flex-start",
            maxWidth: "100%",
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            height: 32,
            paddingHorizontal: 12,
            borderRadius: 16,
            overflow: "hidden",
          }}
        >
          <GlassSurface style={StyleSheet.absoluteFill} colorScheme={scheme} tint={scheme} intensity={70} />
          <SymbolView name="person.2.fill" size={14} tintColor={pal.dot} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: FONT.bold, fontSize: 13, color: t.ink }}>
            Condivisa con {sharedWith.join(", ")}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Barretta che si consuma in UNDO_MS in fondo al popup «Annulla». */
function UndoCountdown({ color }: { color: string }) {
  const p = useSharedValue(1);
  useEffect(() => {
    p.value = withTiming(0, { duration: UNDO_MS, easing: Easing.linear });
  }, [p]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: p.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: color, transformOrigin: "left center" }, style]}
    />
  );
}

interface TodoRowProps {
  todo: Todo;
  editMode: boolean;
  isShared: boolean;
  /** Colore della lista: tinge la pillola della quantità. */
  color: string;
  selected: boolean;
  canDrag: boolean;
  isActive: boolean;
  /** Indice nella lista visibile: usato solo per lo stagger del flip 3D
   * della checkbox quando editMode cambia (una riga dopo l'altra). */
  index: number;
  /** Termine di ricerca corrente, per evidenziare il match nel titolo. */
  searchQuery: string;
  onDrag: () => void;
  onToggle: (todoId: number, event: GestureResponderEvent) => void;
  onToggleSelect: (todoId: number) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (todoId: number) => void;
  onMove: (todo: Todo) => void;
  onDuplicate: (todo: Todo) => void;
  onMoveTop: (todo: Todo) => void;
  onCopy: (todo: Todo) => void;
  onImportant: (todo: Todo) => void;
}

/**
 * Riga estratta come componente a parte (memoizzato): con FlatList
 * `renderItem` deve restare stabile, altrimenti ogni cambio di stato
 * ri-renderizza tutte le righe montate (liste da 90+ todo = lag di secondi).
 */
const TodoRow = memo(function TodoRow({
  todo,
  editMode,
  isShared,
  color,
  selected,
  canDrag,
  isActive,
  index,
  searchQuery,
  onDrag,
  onToggle,
  onToggleSelect,
  onEdit,
  onDelete,
  onMove,
  onDuplicate,
  onMoveTop,
  onCopy,
  onImportant,
}: TodoRowProps) {
  const { tokens: t } = useTheme();
  const rowRef = useRef<View>(null);
  const { width: winW } = useWindowDimensions();
  // Larghezza della riga: schermo meno il padding della lista (20 per lato).
  // Serve esplicita perché il contenuto RN dentro il menu nativo non può
  // prenderla dal genitore.
  const rowW = winW - 40;
  // Il menu nativo chiude con la sua animazione: le azioni che aprono altro
  // (modifica, sposta) partono un attimo dopo per non sovrapporsi.
  const later = (fn: () => void) => () => setTimeout(fn, 180);
  const toggleFromMenu = () =>
    rowRef.current?.measureInWindow((x, y, width, height) => {
      // La coriandolata parte dalla checkbox della riga.
      const fake = { nativeEvent: { pageX: x + 40, pageY: y + height / 2 } } as unknown as GestureResponderEvent;
      onToggle(todo.id, fake);
    });
  const { tile: pill, dot } = listPalette(t, color);
  return (
    <DraggableTodoRow isActive={isActive}>
      <TourTargetView targetId="list-first-row" enabled={index === 0}>
      <SwipeableRow
        disabled={editMode}
        leftActions={[
          {
            key: "toggle",
            symbol: todo.completed ? "arrow.uturn.backward" : "checkmark",
            tint: t.success,
            label: todo.completed ? "Riapri" : "Completa",
            onTrigger: (event) => onToggle(todo.id, event),
          },
          {
            key: "important",
            symbol: todo.is_important ? "flag.slash" : "flag.fill",
            tint: IMPORTANT_COLOR,
            label: todo.is_important ? "Normale" : "Importante",
            onTrigger: () => onImportant(todo),
          },
        ]}
        rightActions={[
          { key: "edit", symbol: "pencil", tint: t.warning, label: "Modifica", onTrigger: () => onEdit(todo) },
          { key: "move", symbol: "arrow.left.arrow.right", tint: t.accent, label: "Sposta", onTrigger: () => onMove(todo) },
          { key: "delete", symbol: "trash", tint: t.danger, label: "Elimina", onTrigger: () => onDelete(todo.id) },
        ]}
      >
        <View style={{ width: rowW }}>
        <Host
          matchContents={{ horizontal: false, vertical: true }}
          style={{ width: rowW }}
          colorScheme={t.dark ? "dark" : "light"}
        >
          <ContextMenu>
            <ContextMenu.Items>
              <NativeButton
                label={todo.completed ? "Riapri" : "Segna completata"}
                systemImage={todo.completed ? "arrow.uturn.backward" : "checkmark.circle"}
                onPress={toggleFromMenu}
              />
              <NativeButton
                label={todo.is_important ? "Togli importante" : "Segna importante"}
                systemImage={todo.is_important ? "flag.slash" : "flag.fill"}
                onPress={() => onImportant(todo)}
              />
              <NativeButton label="Modifica" systemImage="pencil" onPress={later(() => onEdit(todo))} />
              <NativeButton label="Sposta in…" systemImage="arrow.left.arrow.right" onPress={later(() => onMove(todo))} />
              <NativeButton label="Duplica" systemImage="plus.square.on.square" onPress={() => onDuplicate(todo)} />
              {canDrag && index > 0 ? (
                <NativeButton label="Porta in cima" systemImage="arrow.up.to.line" onPress={() => onMoveTop(todo)} />
              ) : null}
              <NativeButton label="Copia testo" systemImage="doc.on.doc" onPress={() => onCopy(todo)} />
              <Divider />
              <NativeButton label="Elimina" systemImage="trash" role="destructive" onPress={() => onDelete(todo.id)} />
            </ContextMenu.Items>
            <ContextMenu.Trigger>
              <RNHostView matchContents>
        <View ref={rowRef} collapsable={false} style={{ width: rowW }}>
        <Animated.View
          entering={index < 10 ? rowEntering(index) : undefined}
          style={{
            borderRadius: 22,
            overflow: "hidden",
            // Android: carta piatta con ombra morbida; iOS: Liquid Glass.
            backgroundColor: Platform.OS === "ios" ? undefined : t.surface,
            elevation: Platform.OS === "ios" ? 0 : 1,
          }}
        >
          {Platform.OS === "ios" && (
            <GlassSurface
              style={StyleSheet.absoluteFill}
              colorScheme={t.dark ? "dark" : "light"}
              tint={t.dark ? "dark" : "light"}
              tintColor={dot + "1A"}
              intensity={70}
            />
          )}
          <ImportantBorder dark={t.dark} active={!!todo.is_important} />
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: 60, paddingHorizontal: 16, paddingVertical: 10 }}>
          <View style={{ marginRight: 14 }}>
            <AnimatedCheckbox
              size={26}
              checked={todo.completed}
              checkedColor={t.accent}
              uncheckedColor={t.sub}
              settledColor={t.accent}
              onPress={(event) => onToggle(todo.id, event)}
              editMode={editMode}
              editChecked={selected}
              editCheckedColor={t.accent}
              editUncheckedColor={t.sub}
              onEditPress={() => onToggleSelect(todo.id)}
              flipDelay={Math.min(index * 15, 300)}
            />
          </View>

          <View style={{ flex: 1 }}>
            <MarqueeText
              style={{
                fontFamily: FONT.bold,
                fontSize: 17,
                color: todo.completed ? t.sub : t.ink,
                textDecorationLine: todo.completed ? "line-through" : "none",
              }}
              highlight={searchQuery}
              interactive={index < MARQUEE_ROW_LIMIT}
            >
              {todo.title}
            </MarqueeText>
            {todo.description ? (
              <Text numberOfLines={2} style={{ marginTop: 2, fontFamily: FONT.medium, fontSize: 13.5, color: t.sub }}>
                {todo.description}
              </Text>
            ) : null}
            {isShared && todo.created_by ? (
              <Text style={{ marginTop: 2, fontFamily: FONT.bold, fontSize: 12, color: t.dark ? "#B497FF" : "#6A43D4" }}>
                Aggiunta da {todo.created_by.full_name}
              </Text>
            ) : null}
          </View>

          {todo.quantity && todo.unit ? (
            <View
              style={{
                marginLeft: 8,
                height: 26,
                paddingHorizontal: 10,
                borderRadius: 13,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: pill,
              }}
            >
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: dot }}>
                {todo.quantity} {todo.unit}
              </Text>
            </View>
          ) : null}

          {todo.is_important ? (
            <Animated.View
              entering={FadeIn.duration(450)}
              exiting={FadeOut.duration(300)}
              style={{ marginLeft: 8 }}
            >
              <WavingFlag size={20} />
            </Animated.View>
          ) : null}

          {canDrag && !editMode ? (
            // Solo disegno: il tocco lo prende l'area trasparente sopra il menu
            // nativo (vedi sotto), altrimenti vince il tieni-premuto del menu.
            <TourTargetView targetId="list-first-handle" enabled={index === 0}>
              <View style={{ marginLeft: 6, padding: 6 }}>
                <SymbolView name="line.3.horizontal" size={18} weight="bold" tintColor={t.sub} />
              </View>
            </TourTargetView>
          ) : null}

          {editMode ? (
            <View style={{ marginLeft: 8, flexDirection: "row", gap: 8 }}>
              {(
                [
                  ["arrow.left.arrow.right", t.accent, () => onMove(todo)],
                  ["pencil", t.ink, () => onEdit(todo)],
                  ["trash", t.danger, () => onDelete(todo.id)],
                ] as const
              ).map(([icon, color, press]) => (
                <Pressable
                  key={icon}
                  onPress={press}
                  style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: color + "22" }}
                >
                  <SymbolView name={icon} size={15} weight="bold" tintColor={color} />
                </Pressable>
              ))}
            </View>
          ) : null}
          </View>
        </Animated.View>
        </View>
              </RNHostView>
            </ContextMenu.Trigger>
          </ContextMenu>
        </Host>
        {canDrag && !editMode ? (
          // Sta sopra il menu nativo: un tocco qui non arriva al suo
          // tieni-premuto, quindi il drag parte invece del menu.
          <Pressable
            onLongPress={onDrag}
            delayLongPress={200}
            disabled={isActive}
            style={{ position: "absolute", right: 6, top: 0, bottom: 0, width: 48 }}
          />
        ) : null}
        </View>
      </SwipeableRow>
      </TourTargetView>
    </DraggableTodoRow>
  );
}, areRowPropsEqual);

/**
 * `memo()` da solo confronta le prop per identità: ogni refetch silenzioso
 * sostituisce i todo con oggetti nuovi (stessi valori, riferimento diverso),
 * quindi TUTTE le righe montate si ri-renderizzavano anche quando nulla di
 * visibile era cambiato — su liste lunghe erano secondi di JS bloccato dopo
 * ogni apertura. Qui si confrontano i soli campi che la riga disegna
 * davvero.
 */
function areRowPropsEqual(prev: TodoRowProps, next: TodoRowProps): boolean {
  return (
    prev.todo.id === next.todo.id &&
    prev.todo.title === next.todo.title &&
    prev.todo.completed === next.todo.completed &&
    prev.todo.is_important === next.todo.is_important &&
    prev.todo.description === next.todo.description &&
    prev.todo.quantity === next.todo.quantity &&
    prev.todo.unit === next.todo.unit &&
    prev.todo.created_by?.full_name === next.todo.created_by?.full_name &&
    prev.editMode === next.editMode &&
    prev.isShared === next.isShared &&
    prev.color === next.color &&
    prev.selected === next.selected &&
    prev.canDrag === next.canDrag &&
    prev.isActive === next.isActive &&
    prev.index === next.index &&
    prev.searchQuery === next.searchQuery &&
    prev.onDrag === next.onDrag &&
    prev.onToggle === next.onToggle &&
    prev.onToggleSelect === next.onToggleSelect &&
    prev.onEdit === next.onEdit &&
    prev.onDelete === next.onDelete &&
    prev.onMove === next.onMove &&
    prev.onDuplicate === next.onDuplicate &&
    prev.onMoveTop === next.onMoveTop &&
    prev.onCopy === next.onCopy &&
    prev.onImportant === next.onImportant
  );
}

/** Confronto sui soli campi che la UI disegna: serve a capire se un refetch
 * ha portato davvero qualcosa di nuovo o solo oggetti equivalenti. */
function sameTodos(a: Todo[], b: Todo[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.title !== y.title ||
      x.completed !== y.completed ||
      x.is_important !== y.is_important ||
      x.description !== y.description ||
      x.quantity !== y.quantity ||
      x.unit !== y.unit
    ) {
      return false;
    }
  }
  return true;
}

function sortTodos(todos: Todo[], sortBy: TodoSortOption): Todo[] {
  const sorted = [...todos];
  switch (sortBy) {
    case "alphabetical":
      sorted.sort((a, b) => a.title.localeCompare(b.title, "it", { sensitivity: "base" }));
      break;
    case "completed":
      sorted.sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (a._originalIndex ?? 0) - (b._originalIndex ?? 0);
      });
      break;
    default:
      sorted.sort((a, b) => (a._originalIndex ?? 0) - (b._originalIndex ?? 0));
  }
  return importantFirst(sorted);
}

/** Le ToDo importanti restano sempre in cima, senza alterare l'ordine
 * relativo (stabile) né dentro il gruppo delle importanti né fuori. */
function importantFirst(todos: Todo[]): Todo[] {
  if (!todos.some((x) => x.is_important)) return todos;
  return [...todos.filter((x) => x.is_important), ...todos.filter((x) => !x.is_important)];
}

export default function ListDetailScreen({ route, navigation }: Props) {
  const { listId, todosCount, initialSearch } = route.params;
  // `todosCount` distingue "assente" (deep link diretto, senza passare dalla
  // Home: qui si indovina un default) da "0" (lista vuota, nessuno skeleton
  // da mostrare) — `todosCount ?? 5` invece di un check `&&` che tratterebbe
  // 0 come falsy e mostrerebbe 5 skeleton finti per una lista vuota.
  const skeletonCount = todosCount ?? 5;
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  // iPhone: la barra "Aggiungi" sta quasi sul bordo (la barra dei gesti non
  // serve spazio). Android: tiene conto dei gesti/pulsanti solo se presenti.
  const barBottom = Platform.OS === "ios" ? 12 : insets.bottom + 12;
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();
  const { startTour, restartTour, resetAllTours, skipAllTours } = useTour();
  const todoInputTarget = useTourTarget("todo-input-field");
  const todoAddTarget = useTourTarget("todo-add-button");

  // Lazy initializer: letto UNA volta, in modo sincrono, dallo specchio in
  // memoria della cache (popolato dal prefetch all'avvio/login o da una
  // visita precedente a questa stessa lista in questa sessione). Serve a
  // evitare che ogni volta che si esce e si rientra in una lista già vista
  // (la schermata viene smontata e rimontata da zero ad ogni push/pop nello
  // stack) compaia per un frame lo skeleton in attesa della lettura async
  // di AsyncStorage — qui i dati sono già pronti al primissimo render.
  //
  // Sotto soglia, il map+sort completo avviene qui, sincronamente: è
  // l'unico modo perché le todo siano sullo schermo già al PRIMO frame,
  // ordinate correttamente. Farlo sempre in un effect (che gira dopo il
  // commit) lasciava la lista visibilmente vuota per qualche centinaio di
  // ms anche quando i dati erano già in RAM.
  //
  // Oltre soglia, il lazy initializer gira nel momento esatto in cui React
  // monta lo screen, che con native-stack coincide con l'inizio
  // dell'animazione push nativa: un map+sort pesante lì si sente come uno
  // scatto/ritardo al tap, non come un problema di scroll. In quel caso si
  // usano i dati grezzi (senza sort) come primo render — evita comunque il
  // vuoto totale — mentre il sort vero viene applicato in un useEffect
  // subito dopo (vedi sotto), che gira DOPO il commit e quindi dopo che
  // l'animazione nativa è già partita.
  const initialCache = getListTodosCacheSync<ListDetailsResponse>(listId);
  const [todos, setTodos] = useState<Todo[]>(() => {
    if (!initialCache) return [];
    return initialCache.todos.length <= IMMEDIATE_RENDER_THRESHOLD
      ? buildSortedTodos(initialCache)
      : initialCache.todos;
  });
  const todosRef = useRef<Todo[]>(todos);
  todosRef.current = todos;
  const [listName, setListName] = useState(initialCache?.name ?? "");
  const [listColor, setListColor] = useState(initialCache?.color || "blue");
  const [isShared, setIsShared] = useState(initialCache?.is_shared || false);
  const [isOwner, setIsOwner] = useState(initialCache?.is_owner !== false);
  const [showShare, setShowShare] = useState(false);
  const [sharedWith, setSharedWith] = useState<Array<{ full_name: string }>>([]);
  const [isLoading, setIsLoading] = useState(!initialCache);

  const [sortOption, setSortOption] = useState<TodoSortOption>(
    initialCache?.sort_order === "alphabetical" || initialCache?.sort_order === "completed"
      ? initialCache.sort_order
      : "created"
  );

  const [editMode, setEditMode] = useState(false);
  const particleBurstRef = useRef<ParticleBurstRef>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  // Eliminazione con «Annulla»: la ToDo sparisce subito dalla lista, ma la
  // cancellazione vera (coda offline + API) parte solo allo scadere del
  // timer. `pendingDelete` tiene ciò che serve per rimetterla al suo posto.
  const [pendingDelete, setPendingDelete] = useState<{ todo: Todo; index: number } | null>(null);
  const pendingDeleteRef = useRef<{ todo: Todo; index: number } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // «Annulla» dopo aver segnato una ToDo come completata (stesso popup dell'elimina).
  const handleImportantRef = useRef<(todo: Todo) => void>(() => {});
  const [pendingComplete, setPendingComplete] = useState<{ id: number; title: string; wasImportant?: boolean } | null>(null);
  const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [searchOpen, setSearchOpen] = useState(!!initialSearch);
  const [searchQuery, setSearchQuery] = useState(initialSearch ?? "");
  const searchInputRef = useRef<TextInput>(null);

  // `autoFocus` non è affidabile quando il campo compare dentro una View
  // che sta animando l'ingresso (`entering`): il focus va chiesto a mano
  // dopo il mount, altrimenti la tastiera non si apre.
  useEffect(() => {
    if (searchOpen) {
      const timer = setTimeout(() => searchInputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [searchOpen]);

  // Il back torna SUBITO alla Home anche con la ricerca aperta: niente
  // blocco dell'uscita (con lo stack nativo il gesto è già stato eseguito dal
  // sistema e annullarlo a posteriori lasciava la Home senza tocchi). La
  // ricerca si chiude da sola, in background, perché la schermata si smonta;
  // qui basta far sparire la tastiera mentre si esce.
  useEffect(() => {
    return navigation.addListener("beforeRemove", () => {
      Keyboard.dismiss();
    });
  }, [navigation]);

  // Un tap fuori dalla barra (o l'inizio di uno scroll) chiude SOLO la
  // tastiera, non la ricerca: chiudere la ricerca azzererebbe anche il
  // filtro, rendendo impossibile scorrere i risultati trovati — che è
  // proprio ciò che si vuole fare dopo aver digitato. La ricerca si chiude
  // con la X, col bottone lente o col gesto indietro.
  // È `undefined` quando la ricerca è chiusa, così niente viene intercettato
  // nel caso normale.
  const dismissKeyboardOnOutsideTap = searchOpen ? Keyboard.dismiss : undefined;

  const listRef = useRef<GHFlatList<Todo>>(null);
  const restOffsetRef = useRef<number | null>(null);
  // Soglia in px oltre la quale compare la freccia "torna in cima": circa
  // due schermate di scroll, così non spunta al primo movimento.
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Modale nuova/edit todo
  const [showQuantityModal, setShowQuantityModal] = useState(false);
  const [title, setTitle] = useState("");
  const [quantityValue, setQuantityValue] = useState("");
  const [unitValue, setUnitValue] = useState("");
  const [descriptionValue, setDescriptionValue] = useState("");
  const [editedTodo, setEditedTodo] = useState<Todo | null>(null);

  // Modale sposta
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [todoToMove, setTodoToMove] = useState<Todo | null>(null);
  // Le liste di destinazione dello "Sposta" partono subito dalla cache della
  // Home (già in memoria): il modale si apre con l'elenco pronto, e la fetch
  // di loadAllLists lo aggiorna in silenzio. Se la cache manca, il modale
  // mostra gli skeleton finché non arriva la risposta.
  const [allLists, setAllLists] = useState<{ id: number; name: string; color: string }[]>(() => {
    const u = getCachedUsername();
    const cached = u ? getHomeCache<{ id: number; name: string; color: string }[]>("lists", u) : null;
    return Array.isArray(cached) ? cached.map((l) => ({ id: l.id, name: l.name, color: l.color })) : [];
  });
  const [allListsLoading, setAllListsLoading] = useState(false);
  // Modale sposta multiplo, per l'azione bulk dal selettore in edit mode.
  const [showBulkMoveModal, setShowBulkMoveModal] = useState(false);

  // `silent`: quando la cache locale ha già mostrato le todo, la fetch di
  // aggiornamento gira dietro le quinte senza far ricomparire lo skeleton.
  const fetchTodos = useCallback(
    async (silent = false) => {
      // Lista appena creata in locale (ID temporaneo, negativo): il server
      // non la conosce ancora, quindi non c'è nulla da scaricare. Quando la
      // creazione viene confermata l'ID cambia e questa funzione riparte.
      if (listId < 0) {
        setIsLoading(false);
        return;
      }
      if (!silent) setIsLoading(true);
      try {
        // Priorità sul prefetch in background: senza, questa richiesta —
        // quella che l'utente sta aspettando a vista — può accodarsi dietro
        // le richieste di prefetch verso lo stesso backend a worker singolo.
        const fetched = await fetchSettled(() =>
          withNetworkPriority(() => fetchListDetails(listId))
        );
        if (!fetched) return;
        // Riapplica ciò che è ancora in coda (todo aggiunti/spuntati/
        // eliminati offline): il server non li conosce ancora e li
        // cancellerebbe dallo schermo.
        const data = {
          ...fetched,
          todos: applyTodoImportant(applyPendingToTodos(listId, fetched.todos ?? [])),
        };

        setSortOption(effectiveSortOf(data));
        // Il refetch silenzioso all'apertura di solito riporta esattamente
        // ciò che la cache mostrava già: rimpiazzare comunque l'array
        // significava dare a ogni riga un oggetto `todo` con riferimento
        // nuovo e rifare il lavoro di render per l'intera lista senza che
        // nulla fosse cambiato a schermo. Se i dati coincidono, si tiene lo
        // stato precedente e React non ha niente da fare.
        setTodos((prev) => {
          const next = buildSortedTodos(data);
          return sameTodos(prev, next) ? prev : next;
        });
        setListName(data.name);
        setListColor(data.color || "blue");
        setIsShared(data.is_shared || false);
        setIsOwner(data.is_owner !== false);
        setListTodosCache(listId, data);

        getListShares(listId)
          .then((shares) => setSharedWith(shares.map((s) => ({ full_name: s.full_name }))))
          .catch(() => setSharedWith([]));
      } catch (err) {
        console.error("Errore nel caricamento della lista:", err);
        if (!silent) showAlert("error", "Impossibile caricare la lista. Controlla la connessione.");
      } finally {
        setIsLoading(false);
      }
    },
    [listId, showAlert]
  );

  /**
   * Caricata SOLO all'apertura di una modale "Sposta", non al mount della
   * schermata: serve unicamente a popolare l'elenco delle liste di
   * destinazione, che la maggior parte delle aperture di una lista non usa
   * mai. Farla partire al mount significava, su un backend a worker
   * singolo, mettere una richiesta inutile davanti a quella dei todo che
   * l'utente sta effettivamente aspettando. `fetchAllLists` è comunque
   * deduplicata e cachata, quindi da qui è quasi sempre istantanea (la
   * Home l'ha già richiesta).
   */
  const loadAllLists = useCallback(async () => {
    setAllListsLoading(true);
    try {
      const lists = await fetchAllLists();
      if (Array.isArray(lists)) setAllLists(lists);
    } catch (err) {
      console.error("Errore caricamento liste per lo spostamento:", err);
      showAlert("error", "Impossibile caricare le altre liste.");
    } finally {
      setAllListsLoading(false);
    }
  }, [showAlert]);

  const openMoveModal = useCallback(() => {
    loadAllLists();
    setShowMoveModal(true);
  }, [loadAllLists]);

  const openBulkMoveModal = useCallback(() => {
    loadAllLists();
    setShowBulkMoveModal(true);
  }, [loadAllLists]);

  useEffect(() => {
    /**
     * `alreadyApplied` è true solo quando i dati arrivano dallo specchio
     * sincrono in memoria: in quel caso il lazy initializer di `todos` li
     * ha già ordinati e messi a schermo al primo frame (lista sotto
     * soglia), e rifarlo qui sarebbe lavoro sprecato per un risultato
     * identico. Quando invece la cache è stata letta in modo asincrono da
     * AsyncStorage, o la lista è sopra soglia (il lazy initializer ha
     * mostrato solo i dati grezzi, non ordinati), il sort vero va
     * applicato qui.
     *
     * Il ritardo è un `setTimeout(0)`, non `InteractionManager.
     * runAfterInteractions`: quest'ultimo aspetta la fine di TUTTE le
     * interazioni native in coda, e con un prefetch globale ancora attivo
     * in background il ritardo poteva allungarsi ben oltre un frame,
     * dando l'impressione di un caricamento lento percepibile. Basta
     * uscire dal frame di montaggio corrente (quello in cui parte
     * l'animazione push nativa) per non rubargli lavoro.
     */
    const applyTodos = (cached: ListDetailsResponse, alreadyApplied: boolean) => {
      if (alreadyApplied) return;
      setTimeout(() => {
        setSortOption(effectiveSortOf(cached));
        setTodos((prev) => {
          const next = buildSortedTodos(cached);
          return sameTodos(prev, next) ? prev : next;
        });
      }, 0);
    };

    const load = async () => {
      if (initialCache) {
        applyTodos(initialCache, initialCache.todos.length <= IMMEDIATE_RENDER_THRESHOLD);
        fetchTodos(true);
        return;
      }
      const cached = await getListTodosCache<ListDetailsResponse>(listId);
      if (cached) {
        applyTodos(cached, false);
        setListName(cached.name);
        setListColor(cached.color || "blue");
        setIsShared(cached.is_shared || false);
        setIsLoading(false);
      }
      fetchTodos(!!cached);
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchTodos, listId]);

  // L'assistente ha modificato dei dati: si ricarica la lista in silenzio.
  useEffect(() => onUi((event) => event === "dataChanged" && fetchTodos(true)), [fetchTodos]);

  // Guida contestuale "todoCreate": parte alla prima lista aperta (il
  // context la ignora silenziosamente se già completata/saltata in passato).
  // Il ritardo lascia che lo skeleton/caricamento si assesti.
  useEffect(() => {
    if (isLoading) return;
    const timer = setTimeout(() => startTour("todoCreate"), 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  // Un todo creato offline vive con un ID temporaneo (negativo) finché la
  // sua `create` in coda non viene confermata dal server: quando succede,
  // syncQueue notifica qui il nuovo ID reale, altrimenti la UI (e ogni
  // azione successiva su quel todo) resterebbe agganciata per sempre a un
  // ID che il backend non conosce.
  useEffect(() => {
    return onTempIdResolved((tempId, realId) => {
      // La lista stessa, creata in locale, ha ottenuto il suo ID reale:
      // aggiorna il parametro della rotta così le chiamate successive
      // (fetch, riordino, ordinamento) usano quello giusto.
      if (tempId === listId) navigation.setParams({ listId: realId });
      setTodos((prev) => {
        const updated = prev.map((t) => (t.id === tempId ? { ...t, id: realId } : t));
        updateListTodosCacheTodos(listId, updated);
        return updated;
      });
    });
  }, [listId, navigation]);

  // useCallback con identità stabile: passati come prop a TodoRow (memo())
  // dentro il renderItem della FlatList, un'identità che cambia ad ogni
  // render di questo componente (ogni ricerca, ogni toggle di un ALTRO
  // todo, ogni cambio di editMode...) vanifica il memo e forza il re-render
  // di ogni riga montata — con windowSize alto (vedi commento sopra sulla
  // virtualizzazione) questo si traduce in un costo cumulativo enorme durante
  // lo scroll su liste lunghe. `wasCompleted` letto dentro il setTodos
  // funzionale (non dalla closure di `todos`) apposta per non dover mettere
  // `todos` tra le dipendenze, che altrimenti renderebbe l'handler instabile
  // ad ogni singola modifica ai todo, cioè quasi sempre.
  const handleToggle = useCallback(
    (todoId: number, event: GestureResponderEvent) => {
      setTodos((prev) => {
        const wasCompleted = prev.find((t) => t.id === todoId)?.completed ?? false;
        if (wasCompleted) {
          playTodoUncompleteFeedback();
        } else {
          playTodoCompleteFeedback();
          const { pageX, pageY } = event.nativeEvent;
          particleBurstRef.current?.trigger(pageX, pageY);
        }
        // Completare una ToDo importante le toglie "importante" (resta in cima
        // solo ciò che è ancora da fare): lo stesso fa il server al toggle.
        const clearImportant = !wasCompleted && !!prev.find((t) => t.id === todoId)?.is_important;
        if (clearImportant) noteTodoImportant(todoId, false);
        const toggled = prev.map((t) =>
          t.id === todoId ? { ...t, completed: !t.completed, ...(clearImportant ? { is_important: false } : {}) } : t
        );
        const updated = clearImportant
          ? importantFirst(toggled).map((x, i) => ({ ...x, _originalIndex: i }))
          : toggled;
        const sorted = sortOption === "completed" ? sortTodos(updated, "completed") : updated;
        updateListTodosCacheTodos(listId, sorted);
        releaseImportantIfDone(listId, prev, sorted);
        return sorted;
      });
      enqueueToggleTodo(todoId).then(processQueue);
      if (completeTimerRef.current) clearTimeout(completeTimerRef.current);
      const target = todosRef.current.find((x) => x.id === todoId);
      if (target && !target.completed) {
        setPendingComplete({ id: todoId, title: target.title, wasImportant: !!target.is_important });
        completeTimerRef.current = setTimeout(() => setPendingComplete(null), UNDO_MS);
      } else {
        setPendingComplete(null);
      }
    },
    [listId, sortOption]
  );

  const handleUndoComplete = useCallback(() => {
    if (!pendingComplete) return;
    const id = pendingComplete.id;
    const wasImportant = pendingComplete.wasImportant;
    if (completeTimerRef.current) clearTimeout(completeTimerRef.current);
    setPendingComplete(null);
    // Riapre la ToDo: stessa via del tocco sul cerchio (l'evento serve solo per le particelle di chi completa).
    handleToggle(id, { nativeEvent: { pageX: 0, pageY: 0 } } as unknown as GestureResponderEvent);
    // Annullando, la ToDo torna anche importante se lo era.
    if (wasImportant) handleImportantRef.current({ id, is_important: false } as Todo);
    restoreImportantIfReleased(listId);
  }, [pendingComplete, handleToggle, listId]);

  useEffect(
    () => () => {
      if (completeTimerRef.current) clearTimeout(completeTimerRef.current);
    },
    []
  );

  const commitPendingDelete = useCallback(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    const pending = pendingDeleteRef.current;
    pendingDeleteRef.current = null;
    setPendingDelete(null);
    if (pending) enqueueDeleteTodo(pending.todo.id).then(processQueue);
  }, []);

  const handleDelete = useCallback(
    (todoId: number) => {
      // Una nuova eliminazione conferma subito la precedente.
      commitPendingDelete();
      playDeleteFeedback();
      const current = todosRef.current;
      const index = current.findIndex((t) => t.id === todoId);
      if (index === -1) return;
      const todo = current[index];
      const updated = current.filter((t) => t.id !== todoId);
      updateListTodosCacheTodos(listId, updated);
      setTodos(updated);
      releaseImportantIfDone(listId, current, updated);
      pendingDeleteRef.current = { todo, index };
      setPendingDelete({ todo, index });
      undoTimerRef.current = setTimeout(commitPendingDelete, UNDO_MS);
    },
    [listId, commitPendingDelete]
  );

  const handleUndoDelete = useCallback(() => {
    const pending = pendingDeleteRef.current;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    pendingDeleteRef.current = null;
    setPendingDelete(null);
    if (!pending) return;
    const restored = [...todosRef.current];
    restored.splice(Math.min(pending.index, restored.length), 0, pending.todo);
    updateListTodosCacheTodos(listId, restored);
    setTodos(restored);
    restoreImportantIfReleased(listId);
    playTodoUncompleteFeedback();
  }, [listId]);

  // Uscendo dalla schermata la cancellazione in sospeso va confermata, non persa.
  useEffect(() => () => commitPendingDelete(), [commitPendingDelete]);

  const handleToggleSelect = useCallback((todoId: number) => {
    setSelectedIds((ids) => (ids.includes(todoId) ? ids.filter((i) => i !== todoId) : [...ids, todoId]));
  }, []);

  const handleMoveRequest = useCallback(
    (todo: Todo) => {
      setTodoToMove(todo);
      openMoveModal();
    },
    [openMoveModal]
  );


  // --- Azioni del menu nativo (pressione lunga su una ToDo) ---
  const handleDuplicateTodo = useCallback(
    async (todo: Todo) => {
      const tempId = await nextTempId();
      const copy: Todo = {
        id: tempId,
        title: todo.title,
        completed: false,
        quantity: todo.quantity,
        unit: todo.unit,
        description: todo.description,
        _originalIndex: -1,
      };
      setTodos((prev) => {
        const shifted = prev.map((x) => ({ ...x, _originalIndex: (x._originalIndex ?? 0) + 1 }));
        const updated = [copy, ...shifted];
        updateListTodosCacheTodos(listId, updated);
        return updated;
      });
      enqueueCreateTodo({
        tempId,
        listId,
        title: todo.title,
        quantity: todo.quantity,
        unit: todo.unit,
        description: todo.description,
      }).then(processQueue);
      playCreateFeedback();
      showAlert("success", "ToDo duplicata");
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [listId, showAlert]
  );

  const handleMoveTopTodo = useCallback(
    (todo: Todo) => {
      const rest = todosRef.current.filter((x) => x.id !== todo.id);
      const withIndex = importantFirst([todo, ...rest]).map((x, i) => ({ ...x, _originalIndex: i }));
      setTodos(withIndex);
      if (listId > 0) reorderTodos(String(listId), withIndex.map((x) => x.id));
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    },
    [listId]
  );

  const handleImportant = useCallback(
    (todo: Todo) => {
      const next = !todo.is_important;
      const apply = (value: boolean) =>
        setTodos((prev) => {
          const updated = importantFirst(
            prev.map((x) => (x.id === todo.id ? { ...x, is_important: value } : x))
          ).map((x, i) => ({ ...x, _originalIndex: i }));
          updateListTodosCacheTodos(listId, updated);
          return updated;
        });
      playCreateFeedback();
      noteTodoImportant(todo.id, next);
      apply(next);
      if (next) listRef.current?.scrollToOffset({ offset: 0, animated: true });
      if (todo.id > 0) {
        setTodoImportant(todo.id, next).catch(() => {
          noteTodoImportant(todo.id, !next);
          apply(!next);
          showAlert("error", "Impossibile aggiornare la ToDo. Riprova.");
        });
      }
    },
    [listId, showAlert]
  );

  handleImportantRef.current = handleImportant;

  const handleCopyTodo = useCallback(
    async (todo: Todo) => {
      const text = todo.quantity && todo.unit ? `${todo.title} (${todo.quantity} ${todo.unit})` : todo.title;
      await Clipboard.setStringAsync(text);
      showAlert("success", "Testo copiato");
    },
    [showAlert]
  );

  const handleCreateTodo = async (event?: GestureResponderEvent) => {
    if (!title.trim()) {
      showAlert("warning", "Inserisci il nome della task.");
      return;
    }

    let qty: number | null = null;
    let unit: string | null = null;
    if (quantityValue && unitValue.trim()) {
      qty = parseInt(quantityValue, 10);
      if (Number.isNaN(qty) || qty <= 0) {
        showAlert("warning", "Inserisci una quantità valida.");
        return;
      }
      unit = unitValue;
    } else if (quantityValue || unitValue.trim()) {
      showAlert("warning", "Inserisci sia la quantità che l'unità di misura.");
      return;
    }

    const description = descriptionValue.trim() || null;
    const tempId = await nextTempId();
    const optimisticTodo: Todo = {
      id: tempId,
      title,
      completed: false,
      quantity: qty,
      unit,
      description,
      _originalIndex: -1,
    };

    setTodos((prev) => {
      const shifted = prev.map((t) => ({ ...t, _originalIndex: (t._originalIndex ?? 0) + 1 }));
      const updated = [optimisticTodo, ...shifted];
      updateListTodosCacheTodos(listId, updated);
      return updated;
    });

    enqueueCreateTodo({ tempId, listId, title, quantity: qty, unit, description }).then(processQueue);
    playCreateFeedback();
    if (event) {
      const { pageX, pageY } = event.nativeEvent;
      particleBurstRef.current?.trigger(pageX, pageY, "#3B82F6");
    }

    setTitle("");
    setQuantityValue("");
    setUnitValue("");
    setDescriptionValue("");
    setShowQuantityModal(false);
  };

  const handleEditTodo = () => {
    if (!editedTodo) return;
    setTodos((prev) => {
      const updated = prev.map((t) =>
        t.id === editedTodo.id
          ? {
              ...t,
              title: editedTodo.title,
              quantity: editedTodo.quantity,
              unit: editedTodo.unit,
              description: editedTodo.description,
            }
          : t
      );
      const sorted = sortOption === "alphabetical" ? sortTodos(updated, "alphabetical") : updated;
      updateListTodosCacheTodos(listId, sorted);
      return sorted;
    });
    enqueueUpdateTodo({
      todoId: editedTodo.id,
      title: editedTodo.title,
      quantity: editedTodo.quantity,
      unit: editedTodo.unit,
      description: editedTodo.description,
    }).then(processQueue);
    setEditedTodo(null);
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const ok = await confirmDestructive({
      message: `Eliminare ${selectedIds.length} ToDo? Non si può annullare.`,
      confirmLabel: selectedIds.length === 1 ? "Elimina ToDo" : `Elimina ${selectedIds.length} ToDo`,
      dark: t.dark,
    });
    if (!ok) return;
    playDeleteFeedback();
    setTodos((prev) => {
      const updated = prev.filter((x) => !selectedIds.includes(x.id));
      updateListTodosCacheTodos(listId, updated);
      releaseImportantIfDone(listId, prev, updated);
      return updated;
    });
    Promise.all(selectedIds.map((id) => enqueueDeleteTodo(id))).then(processQueue);
    setSelectedIds([]);
  };

  const handleMoveTodo = (newListId: number) => {
    if (!todoToMove) return;
    const before = todosRef.current;
    const after = before.filter((t) => t.id !== todoToMove.id);
    setTodos(after);
    releaseImportantIfDone(listId, before, after);
    setShowMoveModal(false);
    setTodoToMove(null);
    moveTodo(todoToMove.id, newListId);
  };

  const handleBulkMove = (newListId: number) => {
    const before = todosRef.current;
    const after = before.filter((t) => !selectedIds.includes(t.id));
    setTodos(after);
    releaseImportantIfDone(listId, before, after);
    selectedIds.forEach((id) => moveTodo(id, newListId));
    setSelectedIds([]);
    setShowBulkMoveModal(false);
  };

  // Se anche una sola delle selezionate è ancora da fare, "completa tutte";
  // altrimenti (sono già tutte completate) "riapri tutte" — stesso criterio
  // usato per la spunta "seleziona tutte" più sotto.
  const bulkToggleTarget = selectedIds.some(
    (id) => !todos.find((t) => t.id === id)?.completed
  );

  const handleBulkToggleComplete = () => {
    const idsToToggle = selectedIds.filter((id) => {
      const current = todos.find((t) => t.id === id);
      return current && current.completed !== bulkToggleTarget;
    });
    if (bulkToggleTarget) playTodoCompleteFeedback();
    else playTodoUncompleteFeedback();
    setTodos((prev) => {
      const updated = prev.map((t) =>
        selectedIds.includes(t.id) ? { ...t, completed: bulkToggleTarget } : t
      );
      updateListTodosCacheTodos(listId, updated);
      releaseImportantIfDone(listId, prev, updated);
      return updated;
    });
    Promise.all(idsToToggle.map((id) => enqueueToggleTodo(id))).then(processQueue);
    setSelectedIds([]);
  };

  // `data` è il nuovo array già riordinato da DraggableFlatList (calcolato
  // dal riordino live durante il drag): basta ri-derivare _originalIndex e
  // persistere, niente più splice manuale su from/to.
  // Solo un confronto con la soglia: lo stato cambia due volte in tutto lo
  // scroll (quando la si supera e quando si torna sopra), non ad ogni
  // evento, così il re-render non si ripete mentre si scorre.
  const handleScrollOffset = useCallback((y: number) => {
    if (restOffsetRef.current === null && y <= 0) restOffsetRef.current = y;
    setShowScrollTop((prev) => (prev ? y > SCROLL_TOP_THRESHOLD / 2 : y > SCROLL_TOP_THRESHOLD));
  }, []);

  const scrollToTop = useCallback(() => {
    // La cima vera è sotto lo 0: con l'intestazione nativa (titolo grande) il
    // contenuto parte da un offset negativo. Si usa quello osservato a riposo.
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require("../../modules/tab-bar-observer/src/TabBarObserverModule").default;
      if (typeof mod.scrollToTop === "function") {
        mod.scrollToTop();
        return;
      }
    } catch {
      // modulo nativo non disponibile: ripiego JS (si ferma a offset 0)
    }
    const top = restOffsetRef.current ?? -headerHeight;
    listRef.current?.scrollToOffset({ offset: Math.min(0, top), animated: true });
  }, [headerHeight]);

  // Opacità della tinta+icona della freccia: applicata SOLO a questo layer,
  // che sta sopra il vetro, mai al contenitore che lo racchiude (vedi il
  // commento accanto al JSX). A riposo resta 0.55 come gli altri bottoni
  // flottanti, così quando è visibile ha esattamente il loro stesso aspetto.
  const scrollTopContentStyle = useAnimatedStyle(() => ({
    opacity: withTiming(showScrollTop ? 0.55 : 0, { duration: showScrollTop ? 200 : 150 }),
  }));

  // Il bottone "aggiungi" si "accende" (scala + opacità a molla) quando nel
  // campo c'è del testo: è un invito a premerlo.
  const hasDraft = title.trim().length > 0;
  const addButtonStyle = useAnimatedStyle(() => ({
    opacity: withTiming(hasDraft ? 1 : 0.45, { duration: 180 }),
    transform: [{ scale: withSpring(hasDraft ? 1 : 0.88, { damping: 14, stiffness: 220 }) }],
  }));

  const handleReorder = (data: Todo[]) => {
    const withIndex = importantFirst(data).map((t, i) => ({ ...t, _originalIndex: i }));
    setTodos(withIndex);
    if (listId > 0) reorderTodos(String(listId), withIndex.map((t) => t.id));
  };

  const handleSortSelect = (newSort: TodoSortOption) => {
    setSortOption(newSort);
    setTodos((prev) => sortTodos(prev, newSort));
    if (listId > 0) updateSortOrder(listId, newSort);
  };

  const filteredTodos = useMemo(() => {
    if (!searchQuery.trim()) return importantFirst(todos);
    const query = searchQuery.toLowerCase().trim();
    return importantFirst(todos).filter(
      (t) =>
        t.title.toLowerCase().includes(query) ||
        (t.unit && t.unit.toLowerCase().includes(query))
    );
  }, [todos, searchQuery]);

  // Paginazione "alla WhatsApp": si montano solo le prime ToDo; arrivati in
  // fondo compare lo spinner nativo e ne arrivano altre. Con liste da 100+
  // ToDo evita di montare e ridisegnare ogni volta tutte le righe.
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery, listId]);
  const hasMore = filteredTodos.length > visibleCount;
  const visibleTodos = useMemo(
    () => (hasMore ? filteredTodos.slice(0, visibleCount) : filteredTodos),
    [filteredTodos, visibleCount, hasMore]
  );
  const handleEndReached = useCallback(() => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    setTimeout(() => {
      setVisibleCount((c) => c + PAGE_SIZE);
      setLoadingMore(false);
    }, 450);
  }, [hasMore, loadingMore]);

  const canDrag = sortOption === "created" && !searchQuery.trim();


  const pal = listPalette(t, listColor);
  const doneCount = todos.filter((x) => x.completed).length;
  const pct = todos.length === 0 ? 0 : Math.round((doneCount / todos.length) * 100);

  // --- Intestazione nativa: titolo grande col nome lista, ricerca e menu ---
  useLayoutEffect(() => {
    const sortItems = (
      [
        ["created", "Per creazione"],
        ["alphabetical", "Alfabetico"],
        ["completed", "Per completezza"],
      ] as const
    ).map(([value, label]) => ({
      type: "action" as const,
      label,
      state: sortOption === value ? ("on" as const) : ("off" as const),
      onPress: () => handleSortSelect(value),
    }));

    navigation.setOptions({
      title: listName,
      unstable_headerRightItems: () => [
        {
          type: "button",
          label: "Cerca",
          icon: { type: "sfSymbol", name: "magnifyingglass" },
          accessibilityLabel: "Cerca",
          selected: searchOpen,
          onPress: () => {
            if (searchOpen) {
              Keyboard.dismiss();
              setSearchOpen(false);
              setSearchQuery("");
            } else {
              setSearchOpen(true);
            }
          },
        },
        editMode
          ? { type: "button", label: "Fine", variant: "prominent", onPress: () => setEditMode(false) }
          : {
              type: "menu",
              label: "Altro",
              icon: { type: "sfSymbol", name: "ellipsis" },
              menu: {
                items: [
                  {
                    type: "action",
                    label: "Seleziona ToDo",
                    icon: { type: "sfSymbol", name: "checkmark.circle" },
                    onPress: () => setEditMode(true),
                  },
                  {
                    type: "submenu",
                    label: "Ordina per",
                    icon: { type: "sfSymbol", name: "arrow.up.arrow.down" },
                    items: sortItems,
                  },
                  ...(isOwner
                    ? [
                        {
                          type: "action" as const,
                          label: "Condividi",
                          icon: { type: "sfSymbol" as const, name: "person.2" as const },
                          onPress: () => setShowShare(true),
                        },
                      ]
                    : []),
                  {
                    type: "action" as const,
                    label: "Rivedi la guida di questa pagina",
                    icon: { type: "sfSymbol" as const, name: "questionmark.circle" as const },
                    onPress: () => setTimeout(() => restartTour("todoCreate"), 250),
                  },
                  {
                    type: "action" as const,
                    label: "Azzera tutte le guide",
                    icon: { type: "sfSymbol" as const, name: "arrow.counterclockwise" as const },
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
                    type: "action" as const,
                    label: "Salta tutte le guide",
                    icon: { type: "sfSymbol" as const, name: "forward.end" as const },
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
  }, [navigation, listName, searchOpen, editMode, sortOption, isOwner]);

  const closeAddModal = () => {
    setShowQuantityModal(false);
    setQuantityValue("");
    setUnitValue("");
    setDescriptionValue("");
  };

  const listHeader = (
    <>
      <PaperBackdrop tint={pal.dot} />
      <ListHero
        t={t}
        pal={pal}
        done={doneCount}
        total={todos.length}
        pct={pct}
        sharedWith={sharedWith.map((x) => x.full_name)}
      />

      {searchOpen && (
        <View
          style={{
            marginBottom: 14,
            height: 50,
            borderRadius: 25,
            overflow: "hidden",
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingHorizontal: 16,
          }}
        >
          <GlassSurface style={StyleSheet.absoluteFill} colorScheme={t.dark ? "dark" : "light"} tint={t.dark ? "dark" : "light"} intensity={70} />
          <SymbolView name="magnifyingglass" size={16} tintColor={t.sub} />
          <Animated.View entering={FadeIn.duration(260)} style={{ flex: 1 }}>
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Cerca ToDo"
              placeholderTextColor={t.sub}
              style={{ paddingVertical: 13, fontFamily: FONT.semibold, fontSize: 16, color: t.ink }}
            />
          </Animated.View>
          <Pressable
            onPress={() => {
              Keyboard.dismiss();
              setSearchOpen(false);
              setSearchQuery("");
            }}
            hitSlop={8}
          >
            <SymbolView name="xmark.circle.fill" size={18} tintColor={t.sub} />
          </Pressable>
        </View>
      )}

      {editMode && (
        <View style={{ marginBottom: 14, borderRadius: 26, overflow: "hidden", padding: 14 }}>
          <GlassSurface style={StyleSheet.absoluteFill} colorScheme={t.dark ? "dark" : "light"} tint={t.dark ? "dark" : "light"} intensity={70} />
          <Pressable
            onPress={() => setSelectedIds(selectedIds.length === todos.length ? [] : todos.map((x) => x.id))}
            style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <SymbolView
              name={selectedIds.length === todos.length && todos.length > 0 ? "checkmark.square.fill" : "square"}
              size={22}
              tintColor={selectedIds.length === todos.length && todos.length > 0 ? t.accent : t.sub}
            />
            <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }}>
              {selectedIds.length > 0 ? `${selectedIds.length} selezionate` : "Seleziona tutte le ToDo"}
            </Text>
          </Pressable>

          {selectedIds.length > 0 && (
            <View style={{ marginTop: 12, flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {[
                { key: "c", label: bulkToggleTarget ? "Completa" : "Riapri", icon: "checkmark.circle" as const, color: t.success, onPress: handleBulkToggleComplete },
                { key: "m", label: "Sposta", icon: "arrow.left.arrow.right" as const, color: t.accent, onPress: openBulkMoveModal },
                { key: "d", label: "Elimina", icon: "trash" as const, color: t.danger, onPress: () => handleBulkDelete() },
              ].map((b) => (
                <Pressable key={b.key} onPress={b.onPress}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      height: 40,
                      paddingHorizontal: 14,
                      borderRadius: 20,
                      overflow: "hidden",
                    }}
                  >
                    <GlassSurface
                      style={StyleSheet.absoluteFill}
                      colorScheme={t.dark ? "dark" : "light"}
                      tint={t.dark ? "dark" : "light"}
                      tintColor={b.color + "55"}
                      isInteractive
                      intensity={70}
                    />
                    <SymbolView name={b.icon} size={16} weight="bold" tintColor={b.color} />
                    <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.ink }}>{b.label}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}

      {isLoading && (
        <View style={{ gap: 10 }}>
          {Array.from({ length: skeletonCount }).map((_, i) => (
            <TodoRowSkeleton key={i} />
          ))}
        </View>
      )}
    </>
  );

  return (
    <View style={{ flex: 1 }}>
      <DraggableFlatList
        ref={listRef}
        data={isLoading ? [] : visibleTodos}
        keyExtractor={(todo) => String(todo.id)}
        onDragEnd={({ data }) => handleReorder(hasMore ? [...data, ...filteredTodos.slice(visibleCount)] : data)}
        // `onScrollOffsetChange`, non `onScroll`: DraggableFlatList registra
        // internamente il proprio handler di scroll (gli serve per il drag),
        // che sostituisce l'onScroll passato come prop.
        onScrollOffsetChange={handleScrollOffset}
        onScrollBeginDrag={dismissKeyboardOnOutsideTap}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        // DraggableFlatList non dà al contenitore `flex: 1`: senza, la lista si
        // ferma all'altezza del contenuto e sotto resta vuoto.
        containerStyle={{ flex: 1 }}
        // Senza extraData le righe (React.memo interno alla libreria) non si
        // accorgono che il filtro è cambiato.
        extraData={searchQuery}
        // Una piccola soglia lascia vincere lo swipe orizzontale delle righe
        // sul Pan interno della lista (altrimenti lo swipe "a volte non parte").
        activationDistance={12}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 150 }}
        // Virtualizzazione tarata per liste da 100+ todo: NON cambiarla senza
        // ritestare (vedi note di prestazioni in questo file).
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
        updateCellsBatchingPeriod={50}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        ListHeaderComponent={listHeader}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          hasMore ? (
            <View style={{ height: 56, alignItems: "center", justifyContent: "center" }}>
              {loadingMore ? <ActivityIndicator color={t.sub} /> : null}
            </View>
          ) : null
        }
        ListEmptyComponent={
          isLoading ? null : (
            <Animated.View entering={FadeInDown.duration(360)} style={{ marginTop: 28, alignItems: "center", gap: 12 }}>
              <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: pal.tile }}>
                <SymbolView name={searchQuery.trim() ? "magnifyingglass" : "checklist"} size={30} weight="semibold" tintColor={pal.dot} />
              </View>
              <Text style={{ fontFamily: FONT.bold, fontSize: 16, textAlign: "center", color: t.sub }}>
                {searchQuery.trim() ? `Nessun risultato per "${searchQuery}"` : "Nessuna ToDo: scrivine una qui sotto"}
              </Text>
            </Animated.View>
          )
        }
        renderItem={({ item: todo, drag, isActive, getIndex }) => (
          <TodoRow
            todo={todo}
            editMode={editMode}
            isShared={isShared}
            color={listColor}
            selected={selectedIds.includes(todo.id)}
            canDrag={canDrag}
            isActive={isActive}
            index={getIndex() ?? 0}
            searchQuery={searchQuery}
            onDrag={drag}
            onToggle={handleToggle}
            onToggleSelect={handleToggleSelect}
            onEdit={setEditedTodo}
            onDelete={handleDelete}
            onMove={handleMoveRequest}
            onDuplicate={handleDuplicateTodo}
            onMoveTop={handleMoveTopTodo}
            onCopy={handleCopyTodo}
            onImportant={handleImportant}
          />
        )}
      />


      {/* Freccia "torna in cima". Sempre montata e mai dentro un Animated.View
          che ne anima l'opacità: GlassView spegne il Liquid Glass se un suo
          antenato ha opacità animata. La comparsa è affidata a `visible`. */}
      <View
        pointerEvents={showScrollTop ? "auto" : "none"}
        style={{ position: "absolute", right: 20, bottom: barBottom + 60 + 16 }}
      >
        <Pressable onPress={scrollToTop} accessibilityLabel="Torna in cima">
          <View style={{ width: 48, height: 48, borderRadius: 24, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
            <GlassSurface
              style={StyleSheet.absoluteFill}
              colorScheme={t.dark ? "dark" : "light"}
              tint={t.dark ? "dark" : "light"}
              intensity={80}
              visible={showScrollTop}
            />
            <Animated.View style={scrollTopContentStyle}>
              <SymbolView name="arrow.up" size={20} weight="bold" tintColor={t.ink} />
            </Animated.View>
          </View>
        </Pressable>
      </View>

      {/* Campo rapido "Nuova ToDo": Invio o freccia aprono la modale con il
          titolo già scritto (quantità, unità e descrizione facoltative). */}
      <BottomFade height={barBottom + 60 + 40} />
      <KeyboardAvoidingView
        behavior="padding"
        pointerEvents="box-none"
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: barBottom }}>
          {pendingDelete && (
            <Animated.View
              entering={FadeInUp.duration(280).easing(Easing.out(Easing.cubic))}
              exiting={FadeOutDown.duration(200).easing(Easing.in(Easing.quad))}
            >
            <SwipeDismiss
              direction="down"
              onDismiss={commitPendingDelete}
              style={{ marginBottom: 10, height: 52, borderRadius: 26, overflow: "hidden", flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 8, gap: 10 }}
            >
              <GlassSurface style={StyleSheet.absoluteFill} colorScheme={t.dark ? "dark" : "light"} tint={t.dark ? "dark" : "light"} intensity={80} />
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT.bold, fontSize: 15, color: t.ink }}>
                ToDo eliminata
              </Text>
              <Pressable
                onPress={handleUndoDelete}
                accessibilityRole="button"
                accessibilityLabel="Annulla eliminazione"
                style={{ height: 38, paddingHorizontal: 14, borderRadius: 19, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: pal.dot }}
              >
                <SymbolView name="arrow.uturn.backward" size={15} weight="bold" tintColor={t.dotInk} />
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.dotInk }}>Annulla</Text>
              </Pressable>
            </SwipeDismiss>
            </Animated.View>
          )}
          {!pendingDelete && pendingComplete && (
            <Animated.View
              key={pendingComplete.id}
              entering={FadeInUp.duration(280).easing(Easing.out(Easing.cubic))}
              exiting={FadeOutDown.duration(200).easing(Easing.in(Easing.quad))}
            >
            <SwipeDismiss
              direction="down"
              onDismiss={() => {
                if (completeTimerRef.current) clearTimeout(completeTimerRef.current);
                setPendingComplete(null);
              }}
              style={{ marginBottom: 10, height: 52, borderRadius: 26, overflow: "hidden", flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 8, gap: 10 }}
            >
              <GlassSurface style={StyleSheet.absoluteFill} colorScheme={t.dark ? "dark" : "light"} tint={t.dark ? "dark" : "light"} intensity={80} />
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT.bold, fontSize: 15, color: t.ink }}>
                <Text style={{ fontFamily: FONT.extrabold }}>{pendingComplete.title}</Text> completata
              </Text>
              <Pressable
                onPress={handleUndoComplete}
                accessibilityRole="button"
                accessibilityLabel="Annulla completamento"
                style={{ height: 38, paddingHorizontal: 14, borderRadius: 19, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: pal.dot }}
              >
                <SymbolView name="arrow.uturn.backward" size={15} weight="bold" tintColor={t.dotInk} />
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.dotInk }}>Annulla</Text>
              </Pressable>
              <UndoCountdown color={pal.dot} />
            </SwipeDismiss>
            </Animated.View>
          )}
          <View style={{ height: 60, borderRadius: 30, overflow: "hidden", flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8, gap: 10 }}>
            <GlassSurface
              style={StyleSheet.absoluteFill}
              colorScheme={t.dark ? "dark" : "light"}
              tint={t.dark ? "dark" : "light"}
              intensity={80}
            />
            <SymbolView name="plus" size={20} weight="semibold" tintColor={t.sub} />
            <View ref={todoInputTarget.ref} onLayout={todoInputTarget.onLayout} collapsable={false} style={{ flex: 1 }}>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="Aggiungi una ToDo"
                placeholderTextColor={t.sub}
                returnKeyType="next"
                onSubmitEditing={() => setShowQuantityModal(true)}
                style={{ fontFamily: FONT.semibold, fontSize: 17, color: t.ink, paddingVertical: 14 }}
              />
            </View>
            <Pressable
              ref={todoAddTarget.ref}
              onLayout={todoAddTarget.onLayout}
              collapsable={false}
              onPress={() => setShowQuantityModal(true)}
              accessibilityLabel="Aggiungi ToDo"
              style={{ width: 44, height: 44 }}
            >
              <Animated.View
                style={[
                  { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: pal.dot },
                  addButtonStyle,
                ]}
              >
                <SymbolView name="arrow.up" size={20} weight="bold" tintColor={t.dotInk} />
              </Animated.View>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Modale aggiungi todo */}
      <BubbleModal visible={showQuantityModal} onRequestClose={closeAddModal} contentStyle={{ width: "100%", maxWidth: 340 }}>
        <DialogCard>
          <DialogTitle>Aggiungi ToDo</DialogTitle>
          <DialogInput value={title} onChangeText={setTitle} placeholder="Es: Latte, Pane, Uova..." />
          <DialogInput
            value={descriptionValue}
            onChangeText={setDescriptionValue}
            placeholder="Descrizione (facoltativa)"
            multiline
            style={{ minHeight: 48, textAlignVertical: "top" }}
          />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <DialogInput
              value={quantityValue}
              onChangeText={setQuantityValue}
              placeholder="Quantità"
              keyboardType="numeric"
              style={{ flex: 1 }}
            />
            <DialogInput
              value={unitValue}
              onChangeText={setUnitValue}
              placeholder="Unità (pz, kg...)"
              style={{ flex: 1 }}
            />
          </View>
          <DialogButtons onCancel={closeAddModal} onConfirm={() => handleCreateTodo()} confirmLabel="Aggiungi" />
        </DialogCard>
      </BubbleModal>

      {/* Modale modifica todo */}
      <BubbleModal visible={editedTodo !== null} onRequestClose={() => setEditedTodo(null)} contentStyle={{ width: "100%", maxWidth: 340 }}>
        <DialogCard>
          <DialogTitle>Modifica ToDo</DialogTitle>
          {editedTodo && (
            <>
              <DialogInput value={editedTodo.title} onChangeText={(text) => setEditedTodo({ ...editedTodo, title: text })} />
              <DialogInput
                value={editedTodo.description ?? ""}
                onChangeText={(text) => setEditedTodo({ ...editedTodo, description: text || null })}
                placeholder="Descrizione (facoltativa)"
                multiline
                style={{ minHeight: 48, textAlignVertical: "top" }}
              />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <DialogInput
                  value={editedTodo.quantity ? String(editedTodo.quantity) : ""}
                  onChangeText={(text) => setEditedTodo({ ...editedTodo, quantity: text ? parseInt(text, 10) : null })}
                  placeholder="Quantità"
                  keyboardType="numeric"
                  style={{ flex: 1 }}
                />
                <DialogInput
                  value={editedTodo.unit ?? ""}
                  onChangeText={(text) => setEditedTodo({ ...editedTodo, unit: text || null })}
                  placeholder="Unità"
                  style={{ flex: 1 }}
                />
              </View>
            </>
          )}
          <DialogButtons onCancel={() => setEditedTodo(null)} onConfirm={handleEditTodo} confirmLabel="Salva" />
        </DialogCard>
      </BubbleModal>

      <MoveTodoModal
        isOpen={showMoveModal}
        onClose={() => setShowMoveModal(false)}
        todoTitle={todoToMove?.title ?? ""}
        currentListId={listId}
        currentListName={listName}
        allLists={allLists}
        loading={allListsLoading && allLists.filter((l) => l.id !== listId).length === 0}
        onMove={handleMoveTodo}
      />

      <MoveTodoModal
        isOpen={showBulkMoveModal}
        onClose={() => setShowBulkMoveModal(false)}
        todoTitle={`${selectedIds.length} ToDo selezionate`}
        currentListId={listId}
        currentListName={listName}
        allLists={allLists}
        loading={allListsLoading && allLists.filter((l) => l.id !== listId).length === 0}
        onMove={handleBulkMove}
      />

      <ShareListModal isOpen={showShare} onClose={() => setShowShare(false)} listId={listId} listName={listName} listColor={listColor} />

      <ParticleBurst ref={particleBurstRef} />
    </View>
  );
}
