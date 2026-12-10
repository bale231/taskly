import { SymbolView } from "expo-symbols";
import { memo, useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import type { TodoList } from "../types/todo";
import GlassSurface from "./GlassSurface";
import HighlightText from "./HighlightText";
import ImportantBorder, { IMPORTANT_COLOR } from "./ImportantBorder";
import WavingFlag from "./WavingFlag";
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
  // ToDo importanti ancora da fare: la card le segnala senza aprire la lista.
  const importantLeft = list.todos.filter((x) => x.is_important && !x.completed).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  const q = searchQuery.trim().toLowerCase();
  const matchedTodo = q
    ? list.todos.find((x) => (x.text || x.title || "").toLowerCase().includes(q))
    : undefined;
  const matchedText = matchedTodo ? matchedTodo.text || matchedTodo.title || "" : undefined;

  // Selezione animata: il bordo si "disegna" con un piccolo rimbalzo, il
  // cerchio si riempie e la spunta fa pop. Solo trasformazioni e opacità di
  // viste figlie: mai l'opacità di un antenato del vetro.
  const sel = useSharedValue(selected ? 1 : 0);
  useEffect(() => {
    sel.value = selected
      ? withSpring(1, { damping: 11, stiffness: 240, mass: 0.7 })
      : withTiming(0, { duration: 180, easing: Easing.out(Easing.quad) });
  }, [selected, sel]);
  const tileScale = useAnimatedStyle(() => ({ transform: [{ scale: 1 - sel.value * 0.035 }] }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, sel.value * 1.6),
    transform: [{ scale: 0.94 + sel.value * 0.06 }],
  }));
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scale: sel.value }] }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, sel.value * 2),
    transform: [{ scale: 0.3 + sel.value * 0.7 }, { rotate: `${(1 - sel.value) * -30}deg` }],
  }));

  return (
    <WiggleView enabled={selectMode && list.is_owner !== false}>
      <Animated.View style={tileScale}>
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
        <ImportantBorder radius={26} dark={t.dark} active={!!list.is_important} />
        {/* bordo di selezione animato */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: 26, borderWidth: 3, borderColor: t.ink }, ringStyle]}
        />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              backgroundColor: selectMode ? "transparent" : pal.dot,
              borderWidth: selectMode ? 2 : 0,
              borderColor: selectMode ? t.sub : "transparent",
            }}
          >
            {selectMode ? (
              <>
                <Animated.View
                  style={[StyleSheet.absoluteFill, { backgroundColor: t.ink, borderRadius: 17 }, fillStyle]}
                />
                <Animated.View style={checkStyle}>
                  <SymbolView name="checkmark" size={16} weight="heavy" tintColor={t.bg} />
                </Animated.View>
              </>
            ) : (
              <SymbolView name="checkmark" size={16} weight="heavy" tintColor={t.dotInk} />
            )}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {list.is_important ? (
              <Animated.View entering={FadeIn.duration(450)} exiting={FadeOut.duration(300)}>
                <WavingFlag size={20} />
              </Animated.View>
            ) : null}
            <Text style={{ fontFamily: FONT.black, fontSize: 30, color: t.ink, letterSpacing: -0.5 }}>{left}</Text>
          </View>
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
            importantLeft > 0 ? (
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
                <Text numberOfLines={1} style={{ fontFamily: FONT.bold, fontSize: 13, color: t.tileSub }}>
                  {`${done} di ${total} · `}
                </Text>
                <WavingFlag size={15} />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={{ fontFamily: FONT.extrabold, fontSize: 13, color: IMPORTANT_COLOR, flexShrink: 1 }}
                >
                  {` ${importantLeft} ${importantLeft === 1 ? "importante" : "importanti"}`}
                </Text>
              </View>
            ) : (
              <Text style={{ fontFamily: FONT.bold, fontSize: 13, color: t.tileSub, marginTop: 2 }}>
                {total === 0 ? "Nessuna ToDo" : `${done} di ${total} fatte`}
              </Text>
            )
          )}
          <View style={{ marginTop: 8, height: 4, borderRadius: 2, backgroundColor: t.bar }}>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: pal.dot, width: `${pct}%` }} />
          </View>
        </View>
      </Pressable>
      </Animated.View>
    </WiggleView>
  );
}

export default memo(ListTile);
