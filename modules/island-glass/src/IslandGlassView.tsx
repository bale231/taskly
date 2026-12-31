import { requireNativeView } from "expo";
import type { ViewProps } from "react-native";

export type IslandGlassProps = ViewProps & {
  /** Raggio degli angoli in alto (e in basso quando non tocca il bordo). */
  maxRadius: number;
  /** Distanza dal bordo dello schermo: in basso il raggio è quello dello schermo meno questa. */
  screenGap: number;
  /** Falso quando l'isoletta è staccata dal fondo (tastiera aperta). */
  atScreenEdge: boolean;
  tint?: string;
  dark: boolean;
};

export default requireNativeView<IslandGlassProps>("IslandGlass");
