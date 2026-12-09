import AsyncStorage from "@react-native-async-storage/async-storage";
import { createMMKV } from "react-native-mmkv";

/**
 * Storage chiave/valore SINCRONO (MMKV, mappato in memoria).
 *
 * Perché esiste: AsyncStorage è asincrono, quindi ogni lettura all'avvio
 * (token, tema, cache di liste e categorie) costringeva a renderizzare prima
 * uno stato vuoto/di caricamento e poi quello vero. Con una lettura
 * sincrona il primo render ha già tutto: la Home compare completa al primo
 * frame, come nelle app native.
 */
const mmkv = createMMKV({ id: "taskly" });

export const kv = {
  getString(key: string): string | null {
    return mmkv.getString(key) ?? null;
  },
  setString(key: string, value: string): void {
    mmkv.set(key, value);
  },
  getJSON<T>(key: string): T | null {
    const raw = mmkv.getString(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
  setJSON(key: string, value: unknown): void {
    mmkv.set(key, JSON.stringify(value));
  },
  remove(key: string): void {
    mmkv.remove(key);
  },
  removeMany(keys: readonly string[]): void {
    for (const key of keys) mmkv.remove(key);
  },
};

const MIGRATION_FLAG = "kv:migratedFromAsyncStorage:v1";

/** True se i dati della versione precedente (AsyncStorage) sono già stati
 * copiati: in quel caso l'avvio può proseguire senza alcuna attesa. */
export function isMigrated(): boolean {
  return mmkv.contains(MIGRATION_FLAG);
}

/**
 * Copia UNA VOLTA SOLA tutto ciò che la versione precedente aveva in
 * AsyncStorage (token, tema, cache, coda di sync, tour). Senza, chi aggiorna
 * l'app verrebbe sloggato e perderebbe le ToDo non ancora sincronizzate.
 * Va chiamata solo se `isMigrated()` è false; dal secondo avvio in poi non
 * costa nulla.
 */
export async function migrateFromAsyncStorage(): Promise<void> {
  if (isMigrated()) return;
  try {
    const keys = await AsyncStorage.getAllKeys();
    if (keys.length > 0) {
      const pairs = await AsyncStorage.multiGet(keys as string[]);
      for (const [key, value] of pairs) {
        if (value !== null && !mmkv.contains(key)) mmkv.set(key, value);
      }
    }
  } catch (err) {
    // Se la copia fallisce non si blocca l'avvio: peggio che andare in
    // login non può succedere, e il flag evita di ritentare a ogni avvio.
    console.warn("Migrazione da AsyncStorage non riuscita:", err);
  }
  mmkv.set(MIGRATION_FLAG, "1");
}
