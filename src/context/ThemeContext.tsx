import { colorScheme } from "nativewind";
import { Appearance } from "react-native";
import { DARK, LIGHT, type Tokens } from "../design/tokens";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { updateTheme } from "../api/auth";
import { getCurrentUserJWT } from "../api/auth";
import { getStoredTheme, setStoredTheme } from "../services/storage";

type Theme = "light" | "dark";

interface ThemeContextProps {
  theme: Theme;
  /** Colori del design per il tema corrente. */
  tokens: Tokens;
  setTheme: (theme: Theme) => Promise<void>;
  themeLoaded: boolean;
  /**
   * Ricarica il tema dal backend. La webapp lo faceva con un MutationObserver
   * su data-access-token; qui la schermata di login lo chiama dopo il login.
   */
  reloadTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextProps>({
  theme: "light",
  tokens: LIGHT,
  setTheme: async () => {},
  themeLoaded: false,
  reloadTheme: async () => {},
});

// Letto UNA volta, in modo sincrono, prima del primo render: il tema salvato
// è già applicato (anche a NativeWind) al primo frame, senza lampeggiare dal
// chiaro allo scuro mentre si aspetta lo storage o il backend.
const initialTheme: Theme = getStoredTheme() ?? "light";
colorScheme.set(initialTheme);
// Anche i componenti NATIVI (barra schede, intestazioni, menu in vetro)
// seguono il tema scelto nell'app e non solo quello di sistema.
Appearance.setColorScheme(initialTheme);

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [themeLoaded, setThemeLoaded] = useState(true);

  /** Applica il tema a NativeWind (equivale alla classe su <html>). */
  const applyTheme = useCallback((next: Theme) => {
    setThemeState(next);
    colorScheme.set(next);
    Appearance.setColorScheme(next);
  }, []);

  const reloadTheme = useCallback(async () => {
    const user = await getCurrentUserJWT();
    if (user?.theme === "light" || user?.theme === "dark") {
      applyTheme(user.theme);
      setStoredTheme(user.theme);
    }
    setThemeLoaded(true);
  }, [applyTheme]);

  useEffect(() => {
    const init = async () => {
      // Il tema locale è già applicato (vedi sopra): qui il backend, che è
      // la fonte di verità, lo riallinea in background se è cambiato.
      await reloadTheme();
    };

    init();
  }, [applyTheme, reloadTheme]);

  const setTheme = useCallback(
    async (newTheme: Theme) => {
      applyTheme(newTheme);
      setStoredTheme(newTheme);
      await updateTheme(newTheme);
    },
    [applyTheme]
  );

  return (
    <ThemeContext.Provider
      value={{ theme, tokens: theme === "dark" ? DARK : LIGHT, setTheme, themeLoaded, reloadTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
