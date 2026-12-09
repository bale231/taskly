import { SymbolView } from "expo-symbols";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import type { TodoList } from "../types/todo";
import GlassSurface from "./GlassSurface";
import HighlightText from "./HighlightText";
import WiggleView from "./WiggleView";

type Props = {
  list: TodoList;
  width: number;
  searchQuery: string;
  selectMode: boolean;
  selected: boolean;
  onPress: (list: TodoList, matchedTodoText: string | undefined) => void;
  onLongPress: (list: TodoList) => void;
};

/**
 * Card di una lista: pastello del colore scelto, conteggio delle ToDo da
 * fare in grande, avanzamento in basso. In modalità selezione il pallino
 * diventa un cerchio da spuntare e la card "trema" come sulla schermata
 * Home di iOS.
 */
function ListTile({ list, width, searchQuery, selectMode, selected, onPress, onLongPress }: Props) {
  const { tokens: t } = useTheme();
  const pal = listPalette(t, list.color);
  const total = list.todos.length;
  const done = list.todos.filter((x) => x.completed).length;
  const left = total - done;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  const q = searchQuery.trim().toLowerCase();
  const matchedTodo = q
    ? list.todos.find((x) => (x.text || x.title || "").toLowerCase().includes(q))
    : undefined;
  const matchedText = matchedTodo ? matchedTodo.text || matchedTodo.title || "" : undefined;

  return (
    <WiggleView enabled={selectMode && list.is_owner !== false}>
      <Pressable
        onPress={() => onPress(list, matchedText)}
        onLongPress={() => onLongPress(list)}
        delayLongPress={350}
        accessibilityLabel={list.name}
        style={{
          width,
          minHeight: 132,
          borderRadius: 26,
          padding: 14,
          justifyContent: "space-between",
          overflow: "hidden",
          borderWidth: selected ? 2.5 : 0,
          borderColor: t.ink,
        }}
      >
        {/* Liquid Glass tinto col colore della lista (il fondo a macchie
            della Home gli sta dietro e lo fa "vivere"). */}
        <GlassSurface
          style={StyleSheet.absoluteFill}
          colorScheme={t.dark ? "dark" : "light"}
          tint={t.dark ? "dark" : "light"}
          tintColor={pal.dot + (t.dark ? "40" : "38")}
          intensity={70}
        />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: selectMode ? (selected ? t.ink : "transparent") : pal.dot,
              borderWidth: selectMode ? 2 : 0,
              borderColor: selectMode ? (selected ? t.ink : t.sub) : "transparent",
            }}
          >
            {(!selectMode || selected) && (
              <SymbolView
                name="checkmark"
                size={16}
                weight="heavy"
                tintColor={selectMode ? t.bg : t.dotInk}
              />
            )}
          </View>
          <Text style={{ fontFamily: FONT.black, fontSize: 30, color: t.ink, letterSpacing: -0.5 }}>{left}</Text>
        </View>

        <View style={{ marginTop: 10 }}>
          {list.is_shared && list.shared_by ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2 }}>
              <SymbolView name="person.2.fill" size={11} tintColor="#7C5CE0" />
              <Text
                numberOfLines={1}
                style={{ fontFamily: FONT.bold, fontSize: 11, color: t.dark ? "#B497FF" : "#6A43D4", flexShrink: 1 }}
              >
                Condivisa da {list.shared_by.full_name}
              </Text>
            </View>
          ) : null}
          <HighlightText
            text={list.name}
            highlight={searchQuery}
            numberOfLines={1}
            style={{ fontFamily: FONT.extrabold, fontSize: 17, color: t.ink }}
          />
          {matchedText ? (
            <HighlightText
              text={matchedText}
              highlight={searchQuery}
              numberOfLines={1}
              style={{ fontFamily: FONT.bold, fontSize: 13, color: t.tileSub, marginTop: 2 }}
            />
          ) : (
            <Text style={{ fontFamily: FONT.bold, fontSize: 13, color: t.tileSub, marginTop: 2 }}>
              {total === 0 ? "Nessuna ToDo" : `${done} di ${total} fatte`}
            </Text>
          )}
          <View style={{ marginTop: 8, height: 4, borderRadius: 2, backgroundColor: t.bar }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: pal.dot, width: `${pct}%` }} />
          </View>
        </View>
      </Pressable>
    </WiggleView>
  );
}

export default memo(ListTile);
