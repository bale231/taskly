import { View } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { useTheme } from "../context/ThemeContext";
import type { Tokens } from "../design/tokens";

/**
 * Aloni di colore sfumati dietro al contenuto: è ciò che il vetro (barra
 * schede, pulsanti, intestazioni) rifrange. Va messo DENTRO la lista che
 * scorre (come primo figlio, in posizione assoluta), mai come elemento
 * fratello della lista: iOS cerca lo ScrollView nella catena dei primi figli
 * della schermata per far funzionare titolo grande, ricerca nativa ed effetto
 * di bordo; un fratello davanti (anche con zIndex negativo, che in Fabric
 * riordina le view native) lo nasconde e il titolo smette di seguire lo
 * scorrimento. Lo sfondo pieno è il `contentStyle` dello stack.
 */
/** `tokens` forza un tema fisso (Login chiaro, Registrazione scura). */
export default function PaperBackdrop({ tint, tokens }: { tint?: string; tokens?: Tokens }) {
  const theme = useTheme();
  const t = tokens ?? theme.tokens;
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: -260, left: -20, right: -20, height: 1500 }}
    >
      <Blob id="b1" style={{ top: 90, right: -150 }} color={tint ? tint + "55" : t.blob1} />
      <Blob id="b2" style={{ top: 760, left: -190 }} color={t.blob2} />
      <Blob id="b3" style={{ top: 1180, right: -130 }} color={t.blob3} />
    </View>
  );
}

/** react-native-svg ignora l'alpha dentro `stopColor`: si separa colore e opacità
 * (accetta `rgba(r,g,b,a)` e `#RRGGBBAA`). */
function splitColor(c: string): { rgb: string; alpha: number } {
  const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (m) return { rgb: `rgb(${m[1]},${m[2]},${m[3]})`, alpha: m[4] === undefined ? 1 : parseFloat(m[4]) };
  if (/^#[0-9a-fA-F]{8}$/.test(c)) return { rgb: c.slice(0, 7), alpha: parseInt(c.slice(7, 9), 16) / 255 };
  return { rgb: c, alpha: 1 };
}

function Blob({ style, color, id }: { style: object; color: string; id: string }) {
  const { rgb, alpha } = splitColor(color);
  // Gradiente radiale vero (centro pieno → bordo trasparente): niente bordo netto.
  return (
    <Svg width={420} height={420} style={[{ position: "absolute" }, style]}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={rgb} stopOpacity={alpha} />
          <Stop offset="1" stopColor={rgb} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx="210" cy="210" r="210" fill={`url(#${id})`} />
    </Svg>
  );
}
