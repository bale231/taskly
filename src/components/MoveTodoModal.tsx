import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View } from "react-native";
import BubbleModal from "./BubbleModal";
import Skeleton from "./Skeleton";
import { GlassCircle, SheetCard, SheetSub, SheetTitle } from "./Sheet";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";

interface MoveTodoModalProps {
  isOpen: boolean;
  onClose: () => void;
  todoTitle: string;
  currentListId: number;
  currentListName: string;
  allLists: { id: number; name: string; color: string }[];
  onMove: (newListId: number) => void;
  /** True finché le liste di destinazione non sono arrivate: mostra skeleton. */
  loading?: boolean;
}

/** Sposta ToDo: sheet di vetro a tessere colorate, un tap sulla lista di
 * destinazione sposta subito (niente conferma separata). */
export default function MoveTodoModal({
  isOpen,
  onClose,
  todoTitle,
  currentListId,
  currentListName,
  allLists,
  onMove,
  loading = false,
}: MoveTodoModalProps) {
  const { tokens: t } = useTheme();
  const availableLists = allLists.filter((list) => list.id !== currentListId);
  const currentColor = allLists.find((l) => l.id === currentListId)?.color;

  const move = (listId: number) => {
    onMove(listId);
    onClose();
  };

  return (
    <BubbleModal visible={isOpen} onRequestClose={onClose} variant="bottom" contentStyle={{ width: "100%" }}>
      <SheetCard maxHeight={620}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <SheetTitle size={26}>{`Sposta «${todoTitle}»`}</SheetTitle>
            <SheetSub>Tocca una lista per spostarla subito</SheetSub>
          </View>
          <GlassCircle icon="xmark" onPress={onClose} label="Chiudi" />
        </View>

        <ScrollView style={{ marginTop: 16 }} showsVerticalScrollIndicator={false}>
          <View style={{ gap: 10 }}>
            {/* Lista attuale: attenuata, non toccabile */}
            <MoveTile name={currentListName} color={currentColor} meta="Lista attuale" current />
            {loading && availableLists.length === 0 ? (
              [0, 1, 2].map((i) => (
                <Skeleton key={i} style={{ height: 60, borderRadius: 22, opacity: 1 - i * 0.22 }} />
              ))
            ) : availableLists.length === 0 ? (
              <Text style={{ fontFamily: FONT.bold, fontSize: 15, color: t.sub, textAlign: "center", paddingVertical: 16 }}>
                Nessun&apos;altra lista disponibile
              </Text>
            ) : (
              availableLists.map((list) => (
                <MoveTile key={list.id} name={list.name} color={list.color} onPress={() => move(list.id)} />
              ))
            )}
          </View>
        </ScrollView>
      </SheetCard>
    </BubbleModal>
  );
}

function MoveTile({
  name,
  color,
  meta,
  current,
  onPress,
}: {
  name: string;
  color?: string;
  meta?: string;
  current?: boolean;
  onPress?: () => void;
}) {
  const { tokens: t } = useTheme();
  const pal = listPalette(t, color);
  return (
    <Pressable
      onPress={onPress}
      disabled={current}
      style={{
        minHeight: 60,
        borderRadius: 22,
        paddingHorizontal: 16,
        paddingVertical: 10,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: pal.tile,
        opacity: current ? 0.5 : 1,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ fontFamily: FONT.black, fontSize: 17, color: t.ink }}>
          {name}
        </Text>
        {meta ? (
          <Text style={{ fontFamily: FONT.bold, fontSize: 12, color: t.tileSub }}>{meta}</Text>
        ) : null}
      </View>
      {current ? null : (
        <View
          style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: pal.dot }}
        >
          <SymbolView name="arrow.left.arrow.right" size={14} weight="bold" tintColor={t.dotInk} />
        </View>
      )}
    </Pressable>
  );
}
