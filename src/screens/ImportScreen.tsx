import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PaperBackdrop from "../components/PaperBackdrop";
import { EmptyNote } from "../components/PersonRow";
import { SheetButton } from "../components/Sheet";
import { useAlert } from "../context/AlertContext";
import { useNetwork } from "../context/NetworkContext";
import { useTheme } from "../context/ThemeContext";
import { FONT, listPalette } from "../design/tokens";
import type { RootStackParamList } from "../navigation/types";
import { clearPendingImport, getPendingImport, onPendingImport } from "../services/importIntent";
import type { ImportItem, ImportList, PlanRow } from "../services/importPlan";
import {
  createGroceryList,
  findGroceryList,
  planFor,
  rememberGroceryList,
  runImport,
  type ImportResult,
  type ListChoice,
} from "../services/importRun";

type Props = NativeStackScreenProps<RootStackParamList, "Import">;

const amount = (quantity?: number | null, unit?: string | null) =>
  quantity != null ? `${quantity}${unit ? ` ${unit}` : ""}` : unit || "";

const count = (n: number) => (n === 1 ? "1 articolo" : `${n} articoli`);

function describe(row: PlanRow): { icon: SFSymbol; text: string } {
  const next = amount(row.item.quantity, row.item.unit);
  const old = amount(row.existing?.quantity, row.existing?.unit);
  switch (row.action) {
    case "create":
      return { icon: "plus", text: next ? `Nuovo · ${next}` : "Nuovo" };
    case "update":
      return { icon: "pencil", text: next && next !== old ? `Quantità ${old || "—"} → ${next}` : "Descrizione aggiornata" };
    case "reopen":
      return { icon: "arrow.uturn.backward", text: next ? `Da riaprire · ${next}` : "Da riaprire" };
    case "same":
      return { icon: "checkmark", text: next ? `Già in lista · ${next}` : "Già in lista" };
  }
}

/**
 * Anteprima e conferma dell'import arrivato da un link taskly://add. Nulla
 * viene scritto finché non si tocca «Aggiungi»: così un link malevolo non può
 * riempire la lista.
 */
export default function ImportScreen({ navigation }: Props) {
  const { tokens: t } = useTheme();
  const { showAlert } = useAlert();
  const { isOnline } = useNetwork();
  const insets = useSafeAreaInsets();

  const [request, setRequest] = useState(getPendingImport);
  const [choice, setChoice] = useState<ListChoice | null>(null);
  const [list, setList] = useState<ImportList | null>(null);
  const [picking, setPicking] = useState(false);
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const running = useRef(false);
  const stamp = useRef(request?.stamp ?? 0);

  const items = request?.items ?? [];
  const isNewList = !!choice && !list && choice.candidates.length === 0;
  const mustChoose = !!choice && !list && choice.candidates.length > 0;

  // Un altro link mentre l'anteprima è aperta: si aggiorna sul posto.
  useEffect(
    () =>
      onPendingImport(() => {
        if (running.current) return;
        const next = getPendingImport();
        if (!next) return;
        stamp.current = next.stamp;
        setResult(null);
        setRows(null);
        setRequest(next);
      }),
    []
  );

  // Uscendo (Annulla, back o swipe) il link mostrato è scartato. Solo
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
    findGroceryList()
      .then((found) => {
        if (!alive) return;
        setChoice(found);
        setList(found.list);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!list || result) return;
    let alive = true;
    setRows(null);
    setError(false);
    planFor(list.id, request?.items ?? [])
      .then((plan) => alive && setRows(plan))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [list, request, attempt, result]);

  const close = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
  }, [navigation]);

  const openList = (listId: number) => {
    navigation.reset({ index: 1, routes: [{ name: "Tabs" }, { name: "ListDetail", params: { listId } }] });
  };

  const choose = (next: ImportList) => {
    setPicking(false);
    setList(next);
    rememberGroceryList(next.id).catch(() => {});
  };

  const confirm = async (wanted: ImportItem[]) => {
    if (running.current) return;
    if (!isOnline) {
      showAlert("error", "Sei offline: l'import richiede una connessione");
      return;
    }
    running.current = true;
    setProgress(0);
    try {
      let target = list;
      if (!target) {
        target = await createGroceryList();
        await rememberGroceryList(target.id);
        setList(target);
      }
      const outcome = await runImport(target.id, wanted, setProgress);
      clearPendingImport(stamp.current);
      if (outcome.failed.length === 0) {
        const total = (result?.done.length ?? 0) + outcome.done.length;
        showAlert("success", `${count(total)} in «${target.name}»`);
        openList(target.id);
        return;
      }
      setResult({ done: [...(result?.done ?? []), ...outcome.done], failed: outcome.failed });
    } catch {
      showAlert("error", "Import non riuscito, riprova");
    } finally {
      running.current = false;
      setProgress(null);
    }
  };

  const card = {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: t.line,
    backgroundColor: t.dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.7)",
  } as const;
  const caption = {
    fontFamily: FONT.extrabold,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: t.sub,
    marginTop: 18,
    marginBottom: 8,
  } as const;

  const itemRow = (title: string, icon: SFSymbol, detail: string, tone: string, key: string, index: number) => (
    <Animated.View
      key={key}
      entering={FadeInDown.delay(Math.min(index, 10) * 45).duration(260)}
      style={[card, { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }]}
    >
      <SymbolView name={icon} size={18} weight="bold" tintColor={tone} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }}>{title}</Text>
        <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: t.sub, marginTop: 2 }}>{detail}</Text>
      </View>
    </Animated.View>
  );

  const listCard = (entry: ImportList | null, label: string, hint: string, onPress?: () => void, key?: string) => (
    <Pressable
      key={key}
      onPress={onPress}
      disabled={!onPress}
      style={[card, { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }]}
    >
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: listPalette(t, entry?.color ?? "green").dot }} />
      <Text style={{ flex: 1, fontFamily: FONT.extrabold, fontSize: 16, color: t.ink }} numberOfLines={1}>
        {label}
      </Text>
      {!!hint && <Text style={{ fontFamily: FONT.extrabold, fontSize: 13, color: t.accent }}>{hint}</Text>}
    </Pressable>
  );

  const pending = rows?.filter((r) => r.action !== "same").length ?? 0;
  // Con la lista da creare non c'è un piano da aspettare: sono tutti nuovi.
  const canConfirm = progress === null && !picking && (isNewList || (!!list && !!rows));

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
      >
        <PaperBackdrop />
        {items.length === 0 ? (
          <EmptyNote>Il link non contiene articoli</EmptyNote>
        ) : error ? (
          <View style={{ gap: 12 }}>
            <EmptyNote>Non riesco a leggere le liste. Controlla la connessione.</EmptyNote>
            <SheetButton label="Riprova" onPress={() => setAttempt((a) => a + 1)} />
          </View>
        ) : !choice ? (
          <ActivityIndicator size="large" color={t.ink} style={{ marginTop: 24 }} />
        ) : result ? (
          <>
            <Text style={caption}>Non riusciti</Text>
            <View style={{ gap: 8 }}>
              {result.failed.map((r, i) =>
                itemRow(r.item.title, "xmark", amount(r.item.quantity, r.item.unit) || "Errore", t.danger, `f${i}`, i)
              )}
            </View>
            {result.done.length > 0 && <Text style={caption}>Riusciti</Text>}
            <View style={{ gap: 8 }}>
              {result.done.map((r, i) =>
                itemRow(r.item.title, "checkmark", describe(r).text, t.success, `d${i}`, i)
              )}
            </View>
          </>
        ) : (
          <>
            <Text style={caption}>{mustChoose || picking ? "Quale lista della spesa?" : "Lista"}</Text>
            <View style={{ gap: 8 }}>
              {mustChoose || picking
                ? choice.candidates.map((l) =>
                    listCard(
                      l,
                      l.name,
                      l.is_owner === false ? `di ${l.shared_by?.full_name || l.shared_by?.username || "un amico"}` : "",
                      () => choose(l),
                      String(l.id)
                    )
                  )
                : listCard(
                    list,
                    list ? list.name : "Nuova lista «Spesa»",
                    choice.candidates.length > 1 && progress === null ? "Cambia" : "",
                    choice.candidates.length > 1 && progress === null ? () => setPicking(true) : undefined
                  )}
            </View>

            {!picking && (
              <>
                <Text style={caption}>{count(items.length)}</Text>
                <View style={{ gap: 8 }}>
                  {rows
                    ? rows.map((r, i) => {
                        const d = describe(r);
                        return itemRow(r.item.title, d.icon, d.text, r.action === "same" ? t.sub : t.accent, r.item.title, i);
                      })
                    : list
                      ? <ActivityIndicator color={t.ink} style={{ marginTop: 12 }} />
                      : items.map((it, i) =>
                          itemRow(it.title, "plus", amount(it.quantity, it.unit) || "Nuovo", t.accent, it.title, i)
                        )}
                </View>
              </>
            )}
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
        {result ? (
          <>
            <SheetButton
              label={progress !== null ? "Riprovo…" : "Riprova i non riusciti"}
              disabled={progress !== null}
              onPress={() => confirm(result.failed.map((r) => r.item))}
            />
            <Pressable onPress={() => list && openList(list.id)} style={{ alignItems: "center", paddingVertical: 12 }}>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 15, color: t.ink }}>Vai alla lista</Text>
            </Pressable>
          </>
        ) : (
          <>
            {items.length > 0 && !error && (
              <SheetButton
                label={
                  progress !== null
                    ? `Aggiungo… ${progress}/${items.length}`
                    : rows && pending === 0
                      ? "Apri la lista"
                      : `Aggiungi ${count(rows ? pending : items.length)}`
                }
                disabled={!canConfirm}
                onPress={() => (rows && pending === 0 && list ? (clearPendingImport(stamp.current), openList(list.id)) : confirm(items))}
              />
            )}
            <Pressable onPress={close} disabled={progress !== null} style={{ alignItems: "center", paddingVertical: 12 }}>
              <Text style={{ fontFamily: FONT.extrabold, fontSize: 15, color: t.sub }}>Annulla</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}
