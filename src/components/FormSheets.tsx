import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import BubbleModal from "./BubbleModal";
import { GlassCircle, SheetButton, SheetCaption, SheetCard } from "./Sheet";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import type { Category } from "../types/todo";

const COLORS = ["blue", "green", "yellow", "red", "purple"] as const;
const COLOR_NAMES: Record<(typeof COLORS)[number], string> = {
  blue: "blu",
  green: "verde",
  yellow: "giallo",
  red: "rosso",
  purple: "viola",
};

/** Campo "titolo grande" degli sheet di creazione: testo grosso con la
 * sottolineatura, e (opzionale) il pallino del colore a sinistra. */
function BigField({
  value,
  onChangeText,
  placeholder,
  dot,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  dot?: string;
}) {
  const { tokens: t } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        borderBottomWidth: 2.5,
        borderBottomColor: t.accent + "99",
        paddingBottom: 8,
      }}
    >
      {dot ? <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: dot }} /> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.sub}
        autoFocus
        returnKeyType="done"
        maxLength={60}
        style={{ flex: 1, fontFamily: FONT.black, fontSize: 28, letterSpacing: -0.5, color: t.ink, paddingVertical: 4 }}
      />
    </View>
  );
}

/** Crea / modifica lista: sheet con nome grande, colori, categoria. */
export function ListFormSheet({
  visible,
  editing,
  name,
  onChangeName,
  color,
  onChangeColor,
  categories,
  categoryId,
  onChangeCategory,
  onNewCategory,
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  editing: boolean;
  name: string;
  onChangeName: (v: string) => void;
  color: string;
  onChangeColor: (c: string) => void;
  categories: Category[];
  categoryId: number | null;
  onChangeCategory: (id: number | null) => void;
  onNewCategory: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const { tokens: t } = useTheme();
  const dot = listPalette(t, color).dot;
  const chip = (key: string, label: string, active: boolean, onPress: () => void, plus?: boolean) => (
    <Pressable
      key={key}
      onPress={onPress}
      style={{
        height: 38,
        paddingHorizontal: 16,
        borderRadius: 19,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: active ? t.selBg : t.dark ? "rgba(255,255,255,0.10)" : "rgba(23,23,26,0.07)",
      }}
    >
      <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: active ? t.selInk : plus ? t.accent : t.ink }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <BubbleModal visible={visible} onRequestClose={onCancel} variant="bottom" contentStyle={{ width: "100%" }}>
      <SheetCard>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <Text style={{ fontFamily: FONT.extrabold, fontSize: 15, color: t.sub }}>
            {editing ? "Modifica lista" : "Nuova lista"}
          </Text>
          <GlassCircle icon="xmark" onPress={onCancel} label="Chiudi" size={36} />
        </View>

        <BigField value={name} onChangeText={onChangeName} placeholder="Nome della lista" dot={dot} />

        <SheetCaption>Colore</SheetCaption>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {COLORS.map((c) => {
            const active = color === c;
            return (
              <Pressable
                key={c}
                onPress={() => onChangeColor(c)}
                accessibilityLabel={`Colore ${COLOR_NAMES[c]}`}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: 3,
                  borderColor: active ? t.ink : "transparent",
                }}
              >
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: listPalette(t, c).dot }} />
              </Pressable>
            );
          })}
        </View>

        <SheetCaption>Categoria</SheetCaption>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8 }}
          style={{ flexGrow: 0 }}
        >
          {chip("none", "Nessuna", categoryId === null, () => onChangeCategory(null))}
          {categories.map((c) => chip(String(c.id), c.name, categoryId === c.id, () => onChangeCategory(c.id)))}
          {chip("new", "+ Nuova", false, onNewCategory, true)}
        </ScrollView>

        <SheetButton
          label={editing ? "Salva lista" : "Crea lista"}
          onPress={onSubmit}
          color={t.accent}
          style={{ marginTop: 22 }}
        />
      </SheetCard>
    </BubbleModal>
  );
}

/** Crea / modifica categoria: stesso linguaggio, un solo campo. */
export function CategoryFormSheet({
  visible,
  editing,
  name,
  onChangeName,
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  editing: boolean;
  name: string;
  onChangeName: (v: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const { tokens: t } = useTheme();
  return (
    <BubbleModal visible={visible} onRequestClose={onCancel} variant="bottom" contentStyle={{ width: "100%" }}>
      <SheetCard>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <Text style={{ fontFamily: FONT.extrabold, fontSize: 15, color: t.sub }}>
            {editing ? "Modifica categoria" : "Nuova categoria"}
          </Text>
          <GlassCircle icon="xmark" onPress={onCancel} label="Chiudi" size={36} />
        </View>
        <BigField value={name} onChangeText={onChangeName} placeholder="Nome categoria" />
        <SheetButton
          label={editing ? "Salva categoria" : "Crea categoria"}
          onPress={onSubmit}
          color={t.accent}
          style={{ marginTop: 24 }}
        />
      </SheetCard>
    </BubbleModal>
  );
}
