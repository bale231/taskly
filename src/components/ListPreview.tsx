import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";
import BubbleModal from "./BubbleModal";
import ImportantBorder, { IMPORTANT_COLOR } from "./ImportantBorder";
import GlassSurface from "./GlassSurface";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import type { TodoList } from "../types/todo";

const MAX_ROWS = 4;

/**
 * Pressione lunga su una lista: la card si "solleva" in un'anteprima (prime
 * ToDo + avanzamento) sullo sfondo sfocato scuro, con sotto quattro bottoni
 * tondi di vetro (Modifica, Condividi, Archivia/Ripristina, Elimina).
 * "Seleziona liste" resta nel menu ⋯ dell'intestazione.
 */
export default function ListPreview({
  list,
  onClose,
  onOpen,
  onEdit,
  onShare,
  onArchive,
  onDelete,
  onImportant,
  onToggleTodo,
}: {
  list: TodoList | null;
  onClose: () => void;
  onOpen: (list: TodoList) => void;
  onEdit: (list: TodoList) => void;
  onShare: (list: TodoList) => void;
  onArchive: (list: TodoList) => void;
  onDelete: (list: TodoList) => void;
  /** Segna/toglie «importante». */
  onImportant: (list: TodoList) => void;
  /** Spunta / riapre una ToDo direttamente dall'anteprima. */
  onToggleTodo: (list: TodoList, todoId: number) => void;
}) {
  const { tokens: t } = useTheme();
  // Si tiene l'ultima lista mostrata mentre il modale esce, per non far
  // svuotare il contenuto durante l'animazione di chiusura.
  const lastRef = useRef<TodoList | null>(list);
  if (list) lastRef.current = list;
  const shown = list ?? lastRef.current;
  const pal = listPalette(t, shown?.color);
  const todos = shown?.todos ?? [];
  const done = todos.filter((x) => x.completed).length;
  const pending = todos.length - done;
  const pct = todos.length === 0 ? 0 : Math.round((done / todos.length) * 100);
  const owner = shown?.is_owner !== false;
  const archived = shown?.is_archived === true;

  const act = (fn: (l: TodoList) => void) => () => {
    if (!shown) return;
    onClose();
    // Lascia chiudere il modale prima di aprirne un altro (iOS non presenta
    // due modali contemporaneamente).
    setTimeout(() => fn(shown), 260);
  };

  return (
    <BubbleModal visible={list !== null} onRequestClose={onClose} contentStyle={{ width: "100%", maxWidth: 360 }}>
      {shown ? (
        <View style={{ width: "100%", alignItems: "center", gap: 22 }}>
          <Pressable
            onPress={act(onOpen)}
            style={{
              width: "100%",
              borderRadius: 30,
              padding: 18,
              backgroundColor: pal.tile,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 24 },
              shadowOpacity: 0.4,
              shadowRadius: 28,
              elevation: 12,
            }}
          >
            <ImportantBorder radius={30} dark={t.dark} active={!!shown.is_important} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={{ fontFamily: FONT.black, fontSize: 24, letterSpacing: -0.4, color: t.ink }}>
                  {shown.name}
                </Text>
                <Text style={{ fontFamily: FONT.bold, fontSize: 13, color: t.tileSub, marginTop: 2 }}>
                  {todos.length === 0 ? "Nessuna ToDo" : `${pending} da fare · ${todos.length} totali`}
                </Text>
              </View>
              <View
                style={{ width: 48, height: 48, borderRadius: 24, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
              >
                <GlassSurface
                  style={StyleSheet.absoluteFill}
                  colorScheme={t.dark ? "dark" : "light"}
                  tint={t.dark ? "dark" : "light"}
                  intensity={80}
                />
                <Text style={{ fontFamily: FONT.black, fontSize: 14, color: pal.dot }}>{pct}%</Text>
              </View>
            </View>

            <View
              style={{ height: 7, borderRadius: 4, marginTop: 14, marginBottom: 8, overflow: "hidden", backgroundColor: t.bar }}
            >
              <AnimatedBar pct={pct} color={pal.dot} />
            </View>

            {todos.slice(0, MAX_ROWS).map((todo) => (
              <PreviewTodoRow
                key={todo.id}
                label={todo.title ?? todo.text ?? ""}
                completed={todo.completed}
                dot={pal.dot}
                onPress={() => onToggleTodo(shown, todo.id)}
              />
            ))}
            {todos.length > MAX_ROWS ? (
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: t.tileSub, marginTop: 4 }}>
                {`+ altre ${todos.length - MAX_ROWS}`}
              </Text>
            ) : null}
          </Pressable>

          <View style={{ flexDirection: "row", justifyContent: "center", gap: 10 }}>
            <ActionButton icon="pencil" label="Modifica" onPress={act(onEdit)} />
            <ActionButton
              icon={shown.is_important ? "flag.slash" : "flag.fill"}
              label={shown.is_important ? "Normale" : "Importante"}
              tint={IMPORTANT_COLOR}
              onPress={act(onImportant)}
            />
            {owner ? <ActionButton icon="person.2" label="Condividi" onPress={act(onShare)} /> : null}
            <ActionButton
              icon={archived ? "tray.and.arrow.up" : "archivebox"}
              label={archived ? "Ripristina" : "Archivia"}
              onPress={act(onArchive)}
            />
            {owner ? <ActionButton icon="trash" label="Elimina" danger onPress={act(onDelete)} /> : null}
          </View>
        </View>
      ) : null}
    </BubbleModal>
  );
}

/** Barra di avanzamento che scorre fino al nuovo valore. */
function AnimatedBar({ pct, color }: { pct: number; color: string }) {
  const v = useSharedValue(pct);
  useEffect(() => {
    v.value = withTiming(pct, { duration: 380 });
  }, [pct, v]);
  const style = useAnimatedStyle(() => ({ width: `${v.value}%` }));
  return <Animated.View style={[{ height: "100%", backgroundColor: color }, style]} />;
}

/**
 * Riga ToDo dell'anteprima: spuntando, il cerchio si riempie con un piccolo
 * "pop", la spunta compare con una molla, il titolo sbiadisce e viene
 * barrato con una linea che scorre da sinistra a destra.
 */
function PreviewTodoRow({
  label,
  completed,
  dot,
  onPress,
}: {
  label: string;
  completed: boolean;
  dot: string;
  onPress: () => void;
}) {
  const { tokens: t } = useTheme();
  const progress = useSharedValue(completed ? 1 : 0);
  const pop = useSharedValue(1);
  const [textW, setTextW] = useState(0);
  const first = useRef(true);

  useEffect(() => {
    progress.value = withTiming(completed ? 1 : 0, { duration: 320 });
    if (first.current) {
      first.current = false;
      return;
    }
    pop.value = withSequence(withTiming(completed ? 1.3 : 0.85, { duration: 110 }), withSpring(1, { damping: 10, stiffness: 260 }));
  }, [completed, progress, pop]);

  const circleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pop.value }],
    backgroundColor: interpolateColor(progress.value, [0, 1], [dot + "00", dot]),
    borderColor: interpolateColor(progress.value, [0, 1], [t.tileSub, dot]),
  }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.4 + 0.6 * progress.value }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [t.ink, t.tileSub]),
  }));
  const lineStyle = useAnimatedStyle(() => ({ width: textW * progress.value }));

  return (
    <Pressable
      onPress={() => {
        if (completed) Haptics.selectionAsync();
        else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onPress();
      }}
      hitSlop={4}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: completed }}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 38 }}
    >
      <Animated.View
        style={[
          { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
          circleStyle,
        ]}
      >
        <Animated.View style={checkStyle}>
          <SymbolView name="checkmark" size={11} weight="heavy" tintColor={t.dotInk} />
        </Animated.View>
      </Animated.View>
      <View style={{ flex: 1, justifyContent: "center" }}>
        <Animated.Text
          numberOfLines={1}
          onTextLayout={(e) => setTextW(Math.min(e.nativeEvent.lines[0]?.width ?? 0, 9999))}
          style={[{ fontFamily: FONT.bold, fontSize: 15 }, textStyle]}
        >
          {label}
        </Animated.Text>
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", left: 0, height: 1.8, borderRadius: 1, backgroundColor: t.tileSub }, lineStyle]}
        />
      </View>
    </Pressable>
  );
}

function ActionButton({
  icon,
  label,
  danger,
  tint,
  onPress,
}: {
  icon: SFSymbol;
  label: string;
  danger?: boolean;
  /** Colore dell'icona (es. corallo per «Importante»). */
  tint?: string;
  onPress: () => void;
}) {
  const { tokens: t } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} style={{ width: 62, alignItems: "center", gap: 7 }}>
      <View style={{ width: 54, height: 54, borderRadius: 27, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
        <GlassSurface
          style={StyleSheet.absoluteFill}
          colorScheme={t.dark ? "dark" : "light"}
          tint={t.dark ? "dark" : "light"}
          intensity={85}
          isInteractive
        />
        <SymbolView name={icon} size={22} weight="semibold" tintColor={danger ? t.danger : (tint ?? t.ink)} />
      </View>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={{
          fontFamily: FONT.extrabold,
          fontSize: 12,
          color: "#FFFFFF",
          textShadowColor: "rgba(0,0,0,0.45)",
          textShadowRadius: 4,
          textShadowOffset: { width: 0, height: 1 },
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
