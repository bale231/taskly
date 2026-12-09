/**
 * Design "Carta + Vetro": carta calda (#F6F4F0) con superfici di vetro.
 * Una sola fonte per colori, font e palette delle liste: gli schermi leggono
 * i token con `useTokens()` invece di scrivere esadecimali a mano.
 */
export type ListColor = "blue" | "green" | "yellow" | "red" | "purple";

export type Tokens = {
  dark: boolean;
  bg: string;
  surface: string;
  ink: string;
  sub: string;
  tileSub: string;
  line: string;
  bar: string;
  /** Bottone/chip "selezionato" (inchiostro su carta, carta su inchiostro). */
  selBg: string;
  selInk: string;
  dotInk: string;
  /** Vetro di ripiego (iOS < 26) e bordo luce. */
  glass: string;
  glassBorder: string;
  shadow: string;
  tileShadow: string;
  blob1: string;
  blob2: string;
  blob3: string;
  /** Alpha (esadecimale) applicato alle tinte pastello delle card. */
  tileAlpha: string;
  danger: string;
  success: string;
  warning: string;
  accent: string;
};

export const LIGHT: Tokens = {
  dark: false,
  bg: "#F6F4F0",
  surface: "#FFFFFF",
  ink: "#17171A",
  sub: "#5E5A53",
  tileSub: "#4F4B45",
  line: "rgba(23,23,26,0.08)",
  bar: "rgba(23,23,26,0.12)",
  selBg: "#17171A",
  selInk: "#FFFFFF",
  dotInk: "#FFFFFF",
  glass: "rgba(255,255,255,0.58)",
  glassBorder: "rgba(255,255,255,0.85)",
  shadow: "rgba(23,23,26,0.14)",
  tileShadow: "rgba(23,23,26,0.08)",
  blob1: "rgba(47,95,227,0.22)",
  blob2: "rgba(106,67,212,0.16)",
  blob3: "rgba(21,127,122,0.16)",
  tileAlpha: "B8",
  danger: "#E5484D",
  success: "#1E8449",
  warning: "#A86A00",
  accent: "#2F5FE3",
};

export const DARK: Tokens = {
  dark: true,
  bg: "#0E0E10",
  surface: "#1B1B1E",
  ink: "#F4F2EE",
  sub: "#A8A49C",
  tileSub: "#C4C0B8",
  line: "rgba(255,255,255,0.10)",
  bar: "rgba(255,255,255,0.16)",
  selBg: "#F4F2EE",
  selInk: "#0E0E10",
  dotInk: "#0E0E10",
  glass: "rgba(255,255,255,0.07)",
  glassBorder: "rgba(255,255,255,0.14)",
  shadow: "rgba(0,0,0,0.5)",
  tileShadow: "rgba(0,0,0,0.30)",
  blob1: "rgba(124,92,255,0.50)",
  blob2: "rgba(47,95,227,0.40)",
  blob3: "rgba(31,200,190,0.26)",
  tileAlpha: "CC",
  danger: "#FF6369",
  success: "#5FD08B",
  warning: "#F0C45A",
  accent: "#7FA2FF",
};

/** [tinta pastello della card, colore pieno] per ogni colore di lista. */
const PALETTE_LIGHT: Record<ListColor, [string, string]> = {
  blue: ["#E2EAFD", "#2F5FE3"],
  purple: ["#ECE5FA", "#6A43D4"],
  green: ["#DDF1E4", "#1E8449"],
  yellow: ["#FCEFC8", "#A86A00"],
  red: ["#FADDE0", "#C93A4B"],
};
const PALETTE_DARK: Record<ListColor, [string, string]> = {
  blue: ["#1D2A47", "#7FA2FF"],
  purple: ["#2A2142", "#B497FF"],
  green: ["#172E22", "#5FD08B"],
  yellow: ["#3A2F12", "#F0C45A"],
  red: ["#3C1D22", "#FF8A96"],
};

export function listPalette(t: Tokens, color: ListColor | string | undefined) {
  const pal = t.dark ? PALETTE_DARK : PALETTE_LIGHT;
  const key = (color && color in pal ? color : "blue") as ListColor;
  const [tint, dot] = pal[key];
  return { tint, dot, tile: tint + t.tileAlpha };
}

/** Font Nunito incorporati nell'app (plugin expo-font): disponibili al primo
 * frame, nessun caricamento. NON abbinare `fontWeight`: il peso è nel nome. */
export const FONT = {
  medium: "Nunito-Medium",
  semibold: "Nunito-SemiBold",
  bold: "Nunito-Bold",
  extrabold: "Nunito-ExtraBold",
  black: "Nunito-Black",
} as const;

export const LOGO = {
  light: require("../../assets/logo-theme-light.png"),
  dark: require("../../assets/logo-theme-dark.png"),
};
