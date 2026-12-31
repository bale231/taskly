import { useHeaderHeight } from "@react-navigation/elements";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SymbolView } from "expo-symbols";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { Easing, FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PaperBackdrop from "../components/PaperBackdrop";
import { EmptyNote } from "../components/PersonRow";
import { SheetButton } from "../components/Sheet";
import { useAlert } from "../context/AlertContext";
import { useNetwork } from "../context/NetworkContext";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";
import { clearPendingImport, getPendingImport, onPendingImport, resolvePendingItem } from "../services/importIntent";
import {
  buildPlan,
  findTodo,
  NEW_LIST_ID,
  suggestList,
  type Destination,
  type ExistingTodo,
  type ImportItem,
  type PlanRow,
} from "../services/importPlan";
import {
  createGroceryList,
  loadDestinations,
  loadTodos,
  refreshList,
  rememberList,
  saveItem,
} from "../services/importRun";

type Props = NativeStackScreenProps<RootStackParamList, "Import">;

/** Cosa è successo a un articolo: la lista in cui è finito, o null se saltato. */
interface Outcome {
  item: ImportItem;
  list: Destination | null;
}

/** Oltre questo numero di articoli la barra a segmenti diventa continua. */
const MAX_SEGMENTS = 12;

const amount = (quantity?: number | null, unit?: string | null) =>
  quantity != null ? `${quantity}${unit ? ` ${unit}` : ""}` : unit || "";

/** Cosa succede confermando; `row` è null finché non si conoscono le quantità. */
function effect(row: PlanRow | null): string {
  if (!row) return "C'è già";
  const next = amount(row.item.quantity, row.item.unit);
  const old = amount(row.existing?.quantity, row.existing?.unit);
  switch (row.action) {
    case "create":
      return "Nuovo in questa lista";
    case "update":
      return next && next !== old ? `Quantità ${old || "—"} → ${next}` : "Aggiorno la descrizione";
    case "reopen":
      return next ? `Lo riapro con ${next}` : "Lo riapro";
    case "same":
      return next ? `Già in lista · ${next}` : "Già in lista";
  }
}

/** La lista come appare dopo il salvataggio, per i badge delle domande seguenti. */
function withSaved(list: Destination, item: ImportItem): Destination {
  const todos = list.todos ?? [];
  const existing = findTodo(todos, item.title);
  return {
    ...list,
    todos: existing
      ? todos.map((t) => (t.id === existing.id ? { ...t, completed: false } : t))
      : [...todos, { id: -Date.now(), title: item.title, completed: false }],
  };
}

/**
 * Import arrivato da un link taskly://add: per ogni articolo si chiede in
 * quale lista metterlo. Nulla viene scritto finché non si conferma, così un
 * link malevolo non può riempire le liste.
 */
export default function ImportScreen({ navigation }: Props) {
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();
  const { isOnline } = useNetwork();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();

  const [queue, setQueue] = useState<ImportItem[]>(() => getPendingImport()?.items ?? []);
  const [done, setDone] = useState<Outcome[]>([]);
  const [stopped, setStopped] = useState(false);
  const [lists, setLists] = useState<Destination[] | null>(null);
  const [lastId, setLastId] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, ExistingTodo[]>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const stamp = useRef(getPendingImport()?.stamp ?? 0);
  const doneRef = useRef<Outcome[]>([]);
  const running = useRef(false);
  const incoming = useRef(false);
  const leaving = useRef(false);
  const refreshes = useRef<Promise<void>[]>([]);

  const index = done.length;
  const multi = queue.length > 1;
  const ended = queue.length > 0 && (stopped || index >= queue.length);
  const item = ended ? undefined : queue[index];
  const chosenId = item && lists ? picked ?? suggestList(lists, item.title, lastId) : null;
  const chosen = lists?.find((l) => l.id === chosenId) ?? null;

  // Cosa succede nella lista selezionata. Le quantità si leggono solo se
  // l'articolo c'è già ed è ancora aperto.
  const match = chosen && item ? findTodo(chosen.todos ?? [], item.title) : undefined;
  const loaded = chosenId !== null ? details[chosenId] : undefined;
  const row: PlanRow | null = !item
    ? null
    : !match
      ? { item, action: "create" }
      : match.completed
        ? { item, existing: match, action: "reopen" }
        : loaded
          ? buildPlan(loaded, [item])[0]
          : null;
  const needsDetails = !!match && !match.completed && !loaded;

  useEffect(() => {
    if (!needsDetails || chosenId === null) return;
    loadTodos(chosenId)
      .then((todos) => setDetails((d) => ({ ...d, [chosenId]: todos })))
      .catch(() => {});
  }, [needsDetails, chosenId]);

  /** Un link arrivato a schermata aperta si accoda a quelli ancora da fare. */
  const applyIncoming = useCallback(() => {
    incoming.current = false;
    const next = getPendingImport();
    if (!next) return;
    stamp.current = next.stamp;
    setStopped(false);
    setQueue([...doneRef.current.map((o) => o.item), ...next.items]);
  }, []);

  useEffect(
    () =>
      onPendingImport(() => {
        if (running.current) incoming.current = true;
        else applyIncoming();
      }),
    [applyIncoming]
  );

  // Uscendo (Annulla, back o swipe) quello che resta del link è scartato. Solo
  // ascolto: bloccare l'uscita nello stack nativo congela i tocchi.
  // Unica eccezione: se è la sessione scaduta a rimandare al Login, il link
  // resta e si ripresenta dopo l'accesso.
  useEffect(
    () =>
      navigation.addListener("beforeRemove", (e) => {
        const action = e.data.action as { type: string; payload?: { routes?: { name: string }[] } };
        const toLogin = action.type === "RESET" && action.payload?.routes?.some((r) => r.name === "Login");
        if (!toLogin) clearPendingImport(stamp.current);
      }),
    [navigation]
  );

  useEffect(() => {
    let alive = true;
    setError(false);
    loadDestinations()
      .then((found) => {
        if (!alive) return;
        setLists(found.lists);
        setLastId(found.lastId);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
  }, [navigation]);

  const openList = async (listId: number) => {
    if (leaving.current) return;
    leaving.current = true;
    // La lista si apre già aggiornata, senza cambiare sotto gli occhi.
    await Promise.all(refreshes.current);
    if (!navigation.isFocused()) return;
    navigation.reset({ index: 1, routes: [{ name: "Tabs" }, { name: "ListDetail", params: { listId } }] });
  };

  const record = (outcome: Outcome) => {
    doneRef.current = [...doneRef.current, outcome];
    setDone(doneRef.current);
    setPicked(null);
  };

  const confirm = async () => {
    if (running.current || !item || !chosen) return;
    if (!isOnline) {
      showAlert("error", "Sei offline: l'import richiede una connessione");
      return;
    }
    running.current = true;
    setSaving(true);
    try {
      let target = chosen;
      if (target.id === NEW_LIST_ID) {
        const created = await createGroceryList();
        target = created;
        setLists((all) => all && all.map((l) => (l.id === NEW_LIST_ID ? created : l)));
        setPicked(created.id);
      }
      await saveItem(target.id, item);
      resolvePendingItem(item);
      rememberList(target.id).catch(() => {});
      refreshes.current.push(refreshList(target.id));

      // Un articolo solo: niente riepilogo, si va dritti alla lista.
      if (queue.length === 1 && !incoming.current) {
        showAlert("success", `«${item.title}» in «${target.name}»`);
        await openList(target.id);
        return;
      }
      const id = target.id;
      setLastId(id);
      setLists((all) => all && all.map((l) => (l.id === id ? withSaved(l, item) : l)));
      setDetails(({ [id]: _stale, ...rest }) => rest);
      record({ item, list: target });
    } catch {
      showAlert("error", `«${item.title}» non salvato, riprova`);
    } finally {
      running.current = false;
      setSaving(false);
      if (incoming.current) applyIncoming();
    }
  };

  const skip = () => {
    if (!item || running.current) return;
    if (queue.length === 1) {
      close();
      return;
    }
    resolvePendingItem(item);
    record({ item, list: null });
  };

  /** «Termina qui»: quello già confermato resta, il resto si scarta. */
  const stop = useCallback(() => {
    if (running.current) return;
    if (!doneRef.current.some((o) => o.list)) {
      close();
      return;
    }
    clearPendingImport(stamp.current);
    setStopped(true);
  }, [close]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight:
        multi && !ended
          ? () => (
              <Pressable onPress={stop} disabled={saving} hitSlop={8} style={{ paddingHorizontal: 8 }}>
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.ink, opacity: saving ? 0.4 : 1 }}>
                  Termina qui
                </Text>
              </Pressable>
            )
          : undefined,
    });
  }, [navigation, multi, ended, saving, stop, t]);

  // A ogni domanda si riparte dall'alto, scorrendo solo se la lista proposta
  // è fuori dallo schermo.
  const scroll = useRef<ScrollView>(null);
  const viewHeight = useRef(0);
  const questionTop = useRef(0);
  const listsTop = useRef(0);
  const selectedBottom = useRef(0);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
    const timer = setTimeout(() => {
      const y = questionTop.current + listsTop.current + selectedBottom.current + 16 - viewHeight.current;
      if (y > 0) scroll.current?.scrollTo({ y, animated: true });
    }, 360);
    return () => clearTimeout(timer);
  }, [index, ended, !!lists]);

  const card = {
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: t.line,
    backgroundColor: t.dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.7)",
  } as const;
  const caption = {
    fontFamily: FONT.extrabold,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: t.sub,
  } as const;
  const heading = {
    fontFamily: FONT.black,
    fontSize: 29,
    lineHeight: 34,
    letterSpacing: -0.5,
    color: t.ink,
    marginTop: 10,
    marginBottom: 10,
  } as const;
  const link = { fontFamily: FONT.extrabold, fontSize: 15, color: t.sub } as const;

  const progress = multi && !ended && (
    <>
      <View style={{ flexDirection: "row", gap: 4, marginBottom: 10 }}>
        {queue.length <= MAX_SEGMENTS ? (
          queue.map((_, i) => (
            <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= index ? t.ink : t.line }} />
          ))
        ) : (
          <View style={{ flex: 1, height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: t.line }}>
            <View style={{ width: `${((index + 1) / queue.length) * 100}%`, height: 4, backgroundColor: t.ink }} />
          </View>
        )}
      </View>
      <Text style={caption}>
        Articolo {index + 1} di {queue.length}
      </Text>
    </>
  );

  const question = item && lists && (
    <Animated.View
      key={index}
      entering={FadeInRight.duration(320).easing(Easing.bezier(0.22, 1, 0.36, 1))}
      onLayout={(e) => (questionTop.current = e.nativeEvent.layout.y)}
    >
      <Text style={heading}>Dove vuoi inserire {item.title}?</Text>
      {(!!amount(item.quantity, item.unit) || !!item.description) && (
        <View style={[card, { alignSelf: "flex-start", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 14 }]}>
          <Text style={{ fontFamily: FONT.extrabold, fontSize: 14, color: t.ink }}>
            {[item.quantity !== null ? `Quantità ${amount(item.quantity, item.unit)}` : item.unit, item.description]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      )}
      <View style={{ gap: 8 }} onLayout={(e) => (listsTop.current = e.nativeEvent.layout.y)}>
        {lists.map((l) => {
          const selected = l.id === chosenId;
          const found = findTodo(l.todos ?? [], item.title);
          const hint =
            l.id === NEW_LIST_ID
              ? "Nuova lista"
              : l.is_owner === false
                ? `di ${l.shared_by?.full_name || l.shared_by?.username || "un amico"}`
                : "";
          const sub = selected ? effect(row) : hint;
          return (
            <Pressable
              key={l.id}
              onPress={() => setPicked(l.id)}
              disabled={saving}
              accessibilityState={{ selected }}
              onLayout={
                selected
                  ? (e) => (selectedBottom.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height)
                  : undefined
              }
              style={[
                card,
                { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
                selected && {
                  borderColor: t.ink,
                  backgroundColor: t.dark ? "rgba(255,255,255,0.13)" : "rgba(255,255,255,0.95)",
                },
              ]}
            >
              <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: listPalette(t, l.color).dot }} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }} numberOfLines={1}>
                  {l.name}
                </Text>
                {!!sub && (
                  <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub, marginTop: 1 }} numberOfLines={1}>
                    {sub}
                  </Text>
                )}
              </View>
              {found && (
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 12, color: t.accent }}>
                  {found.completed ? "spuntato" : "c'è già"}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  );

  const saved = done.filter((o) => o.list);
  const lastUsed = saved[saved.length - 1]?.list;

  const summary = ended && (
    <Animated.View entering={FadeInRight.duration(320).easing(Easing.bezier(0.22, 1, 0.36, 1))}>
      <Text style={heading}>
        {saved.length === 0
          ? "Nessun articolo aggiunto"
          : saved.length === 1
            ? "1 articolo aggiunto"
            : `${saved.length} articoli aggiunti`}
      </Text>
      <View style={{ gap: 8 }}>
        {queue.map((entry, i) => {
          const outcome = done[i];
          const list = outcome?.list;
          const quantity = amount(entry.quantity, entry.unit);
          return (
            <View key={i} style={[card, { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }]}>
              <SymbolView
                name={list ? "checkmark" : "minus"}
                size={18}
                weight="bold"
                tintColor={list ? t.success : t.sub}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }}>
                  {quantity ? `${entry.title} · ${quantity}` : entry.title}
                </Text>
                <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub, marginTop: 2 }}>
                  {list ? list.name : outcome ? "Saltato" : "Non aggiunto"}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </Animated.View>
  );

  const confirmLabel = !chosen
    ? "Aggiungi"
    : saving
      ? "Aggiungo…"
      : row?.action === "same"
        ? multi
          ? "È già lì · Avanti"
          : "È già lì · Apri la lista"
        : `Aggiungi in ${chosen.name}`;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        ref={scroll}
        contentInsetAdjustmentBehavior="never"
        scrollIndicatorInsets={{ top: headerHeight }}
        onLayout={(e) => (viewHeight.current = e.nativeEvent.layout.height)}
        contentContainerStyle={{ paddingTop: headerHeight + 8, paddingHorizontal: 20, paddingBottom: 24 }}
      >
        <PaperBackdrop />
        {queue.length === 0 ? (
          <EmptyNote>Il link non contiene articoli</EmptyNote>
        ) : ended ? (
          summary
        ) : error ? (
          <View style={{ gap: 12 }}>
            <EmptyNote>Non riesco a leggere le liste. Controlla la connessione.</EmptyNote>
            <SheetButton label="Riprova" onPress={() => setAttempt((a) => a + 1)} />
          </View>
        ) : !lists ? (
          <ActivityIndicator size="large" color={t.ink} style={{ marginTop: 24 }} />
        ) : (
          <>
            {progress}
            {question}
          </>
        )}
      </ScrollView>

      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 16),
          gap: 8,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: t.line,
        }}
      >
        {ended ? (
          <SheetButton
            label={lastUsed ? `Apri ${lastUsed.name}` : "Chiudi"}
            onPress={() => (lastUsed ? openList(lastUsed.id) : close())}
          />
        ) : (
          <>
            {!!item && !!lists && !error && (
              <SheetButton label={confirmLabel} disabled={saving || !chosen} onPress={confirm} />
            )}
            <Pressable onPress={multi && item && lists ? skip : close} disabled={saving} style={{ alignItems: "center", paddingVertical: 12 }}>
              <Text style={link} numberOfLines={1}>
                {multi && item && lists ? `Salta ${item.title}` : "Annulla"}
              </Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}
