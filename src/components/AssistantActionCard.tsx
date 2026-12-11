import { SymbolView } from "expo-symbols";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import type { AIAction } from "../api/aiChat";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import { describeActions, type ActionRow } from "../services/aiActions";

/** Tempo in cui «Annulla» resta disponibile dopo l'esecuzione. */
export const ACTION_UNDO_MS = 6000;

export type ActionCardStatus = "confirm" | "running" | "done" | "undone" | "cancelled" | "error";

export interface ActionCardState {
  actions: AIAction[];
  status: ActionCardStatus;
  /** Righe del riepilogo (dopo l'esecuzione); prima si calcolano dall'anteprima. */
  rows?: ActionRow[];
  /** true finché «Annulla» è disponibile. */
  canUndo?: boolean;
}

/** Spunta tonda: grigia in anteprima, si colora con un piccolo rimbalzo a
 * esecuzione avvenuta (una dopo l'altra, in cascata). */
function Tick({ done, index, danger, icon }: { done: boolean; index: number; danger: boolean; icon: ActionRow["icon"] }) {
  const { tokens: t } = useTheme();
  const k = useSharedValue(done ? 1 : 0);
  useEffect(() => {
    k.value = done ? withDelay(Math.min(index, 8) * 130, withSpring(1, { damping: 11, stiffness: 190 })) : withTiming(0, { duration: 160 });
  }, [done, index, k]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: 0.4 + 0.6 * k.value }] }));
  const check = useAnimatedStyle(() => ({ transform: [{ scale: k.value }] }));
  const base = danger ? t.danger : t.sub;
  return (
    <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
      <View style={{ position: "absolute", width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: base + "22" }}>
        <SymbolView name={icon} size={12} weight="bold" tintColor={base} />
      </View>
      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: t.success },
          pop,
          // Il cerchio verde compare solo a fatto: prima è a scala quasi zero.
          done ? null : { opacity: 0 },
        ]}
      >
        <Animated.View style={check}>
          <SymbolView name="checkmark" size={12} weight="heavy" tintColor="#FFFFFF" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** Barra che si consuma durante il tempo utile per annullare. */
function Countdown({ color }: { color: string }) {
  const p = useSharedValue(1);
  useEffect(() => {
    p.value = withTiming(0, { duration: ACTION_UNDO_MS, easing: Easing.linear });
  }, [p]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: p.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: color, transformOrigin: "left center" }, style]}
    />
  );
}

/**
 * Riepilogo di ciò che l'assistente ha fatto (o sta per fare). Prima di
 * eseguire modifiche pesanti mostra l'anteprima con «Conferma»; dopo
 * l'esecuzione le righe si spuntano e per qualche secondo c'è «Annulla».
 */
export default function AssistantActionCard({
  card,
  onConfirm,
  onCancel,
  onUndo,
}: {
  card: ActionCardState;
  onConfirm: () => void;
  onCancel: () => void;
  onUndo: () => void;
}) {
  const { tokens: t } = useTheme();
  const green = listPalette(t, "green");
  const destructive = card.actions.some((a) => a.tool === "delete_todos" || a.tool === "delete_list" || a.tool === "delete_category");
  const rows = card.rows ?? describeActions(card.actions);
  const done = card.status === "done";
  const inactive = card.status === "undone" || card.status === "cancelled";

  const bg = card.status === "error" ? t.danger + "18" : done ? green.tile : destructive && card.status === "confirm" ? t.danger + "14" : t.dark ? "rgba(255,255,255,0.07)" : "rgba(23,23,26,0.05)";

  const title =
    card.status === "confirm"
      ? destructive
        ? "Confermi l'eliminazione?"
        : "Confermi queste modifiche?"
      : card.status === "running"
        ? "Lo faccio…"
        : done
          ? rows.length === 1
            ? "Fatto"
            : `Fatto · ${rows.length} modifiche`
          : card.status === "undone"
            ? "Annullato, è tornato com'era"
            : card.status === "cancelled"
              ? "Non ho modificato niente"
              : "Non ci sono riuscito";

  return (
    <Animated.View
      entering={FadeInDown.springify().damping(16).stiffness(170)}
      layout={LinearTransition.springify().damping(18).stiffness(180)}
      style={{ marginTop: 8, minWidth: 250, borderRadius: 20, overflow: "hidden", backgroundColor: bg }}
    >
      <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Animated.Text
          key={card.status}
          entering={FadeIn.duration(220)}
          style={{ flex: 1, fontFamily: FONT.black, fontSize: 13.5, color: done ? green.dot : card.status === "error" ? t.danger : t.ink }}
        >
          {title}
        </Animated.Text>
      </View>

      {card.status !== "error" ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 10, gap: 8, opacity: inactive ? 0.5 : 1 }}>
          {rows.slice(0, 12).map((row, i) => (
            <Animated.View
              key={`${i}-${row.text}`}
              entering={FadeIn.duration(260).delay(Math.min(i, 8) * 60)}
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Tick done={done} index={i} danger={destructive && card.status === "confirm"} icon={row.icon} />
              <Text
                numberOfLines={2}
                style={{
                  flex: 1,
                  fontFamily: FONT.bold,
                  fontSize: 13.5,
                  lineHeight: 18,
                  color: t.ink,
                  textDecorationLine: inactive ? "line-through" : "none",
                }}
              >
                {row.text}
              </Text>
            </Animated.View>
          ))}
          {rows.length > 12 ? (
            <Text style={{ fontFamily: FONT.bold, fontSize: 12, color: t.sub, marginLeft: 34 }}>…e altre {rows.length - 12}</Text>
          ) : null}
        </View>
      ) : (
        <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub, paddingHorizontal: 14, paddingBottom: 12 }}>
          Ho annullato quello che era già stato fatto: non è cambiato niente.
        </Text>
      )}

      {card.status === "confirm" ? (
        <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)} style={{ flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
          <Pressable
            onPress={onCancel}
            style={{ flex: 1, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: t.dark ? "rgba(255,255,255,0.12)" : "rgba(23,23,26,0.08)" }}
          >
            <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.ink }}>No</Text>
          </Pressable>
          <Pressable
            onPress={onConfirm}
            style={{ flex: 1.4, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: destructive ? t.danger : t.selBg }}
          >
            <Text style={{ fontFamily: FONT.black, fontSize: 14, color: destructive ? "#FFFFFF" : t.selInk }}>
              {destructive ? "Elimina" : "Conferma"}
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {done && card.canUndo ? (
        <Animated.View
          entering={FadeIn.duration(220)}
          exiting={FadeOut.duration(260)}
          style={{ borderTopWidth: 1, borderTopColor: t.line, paddingHorizontal: 14, paddingVertical: 9, flexDirection: "row", justifyContent: "flex-end" }}
        >
          <Pressable onPress={onUndo} hitSlop={8}>
            <Text style={{ fontFamily: FONT.black, fontSize: 13.5, color: t.accent }}>Annulla</Text>
          </Pressable>
          <Countdown color={green.dot} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
