import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { useTheme } from "../context/ThemeContext";
import { FONT } from "../design/tokens";

/** Aspetto comune delle intestazioni native: titolo grande che si riduce
 * scorrendo. Senza `headerTransparent` e senza sfondi forzati iOS applica da
 * solo l'effetto di bordo di scorrimento (vetro sfumato sotto la barra) quando
 * il contenuto passa sotto: con la barra trasparente titolo e ricerca
 * restavano scritti sopra le card, illeggibili. */
export function useHeaderOptions(): NativeStackNavigationOptions {
  const { tokens } = useTheme();
  return {
    headerLargeTitleEnabled: true,
    headerShadowVisible: false,
    headerTintColor: tokens.ink,
    headerTitleStyle: { fontFamily: FONT.extrabold, color: tokens.ink },
    headerLargeTitleStyle: { fontFamily: FONT.black, color: tokens.ink, fontSize: 34 },
    contentStyle: { backgroundColor: tokens.bg },
  };
}
