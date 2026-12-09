// Temas: colores planos, los mismos 17 que el celular (Themes.kt). Cada tema elige solo el fondo, las
// tarjetas, el acento y los colores de sube/baja; las letras salen solas en negro o blanco, el que más
// contraste tenga (relación de contraste WCAG). Si cambia uno, cambiar el otro.

export interface Palette {
  id: string;
  name: string;
  bg: string;
  card: string;
  accent: string;
  up: string;
  down: string;
}

export const PALETTES: Palette[] = [
  // claros
  { id: "claro", name: "Claro", bg: "#F5F5F2", card: "#FFFFFF", accent: "#1F8A5B", up: "#1F8A5B", down: "#D64545" },
  { id: "papel", name: "Papel", bg: "#EFEDE6", card: "#FAF9F5", accent: "#2457C5", up: "#2E7D32", down: "#C62828" },
  { id: "arena", name: "Arena", bg: "#F3EBDD", card: "#FBF6EE", accent: "#C0602A", up: "#4E8B3A", down: "#C0392B" },
  { id: "menta", name: "Menta", bg: "#E3F4EE", card: "#F7FCFA", accent: "#0F766E", up: "#0F766E", down: "#D0453F" },
  { id: "cielo", name: "Cielo", bg: "#E6F1FB", card: "#F7FBFF", accent: "#1E88E5", up: "#2E7D32", down: "#D84343" },
  { id: "rosa", name: "Rosa", bg: "#FBE9EF", card: "#FFF7FA", accent: "#D6336C", up: "#2F855A", down: "#C53030" },
  { id: "limon", name: "Limón", bg: "#F7F6DC", card: "#FFFEF2", accent: "#F2D024", up: "#3A7D2C", down: "#C0392B" },
  // oscuros
  { id: "oscuro", name: "Oscuro", bg: "#121212", card: "#1E1E1E", accent: "#3DDC97", up: "#3DDC97", down: "#FF6B6B" },
  { id: "grafito", name: "Grafito", bg: "#14171C", card: "#1D2128", accent: "#D4A94A", up: "#5BD6A0", down: "#FF7A7A" },
  { id: "noche", name: "Noche", bg: "#0F1A2B", card: "#17263D", accent: "#4EA8FF", up: "#5BD6A0", down: "#FF7A7A" },
  { id: "oceano", name: "Océano", bg: "#062A30", card: "#0B3A42", accent: "#2EC4B6", up: "#7EE0B0", down: "#FF8A80" },
  { id: "bosque", name: "Bosque", bg: "#102117", card: "#182D20", accent: "#8BC34A", up: "#8BC34A", down: "#FF8A65" },
  { id: "lila", name: "Lila", bg: "#1C1530", card: "#2A2145", accent: "#B794F6", up: "#7EE0B0", down: "#FF8A9A" },
  { id: "vino", name: "Vino", bg: "#240E16", card: "#351822", accent: "#E85D75", up: "#7EE0B0", down: "#FF8A80" },
  { id: "atardecer", name: "Atardecer", bg: "#1F1410", card: "#2D1D16", accent: "#FF8A3D", up: "#9BD67E", down: "#FF6B6B" },
  { id: "contraste", name: "Alto contraste", bg: "#000000", card: "#0D0D0D", accent: "#FFE600", up: "#00E676", down: "#FF5252" },
  // negro total (OLED): fondo y tarjetas negro puro, las tarjetas se distinguen por el borde
  { id: "negro", name: "Negro total", bg: "#000000", card: "#000000", accent: "#FFFFFF", up: "#00E676", down: "#FF5252" },
];

// ---- Color: luminancia y contraste WCAG.
type Rgb = [number, number, number];

const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hexOf = ([r, g, b]: Rgb) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Negro o blanco: el que más contraste tenga sobre `hex`. */
export function onColor(hex: string): string {
  const l = luminance(hex);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? "#000000" : "#FFFFFF";
}

/** `top` con opacidad `alpha` encima de `base`, ya mezclado (sin transparencia). */
export function mix(base: string, top: string, alpha: number): string {
  const a = rgb(base);
  const b = rgb(top);
  return hexOf([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * alpha) as Rgb);
}

/** Todas las variables CSS de un tema. */
export function varsOf(p: Palette) {
  const text = onColor(p.card);
  // El acento usado como letra: si no contrasta con las tarjetas o el fondo (un amarillo sobre crema), negro o blanco.
  const accentText = contrast(p.accent, p.card) >= 3 && contrast(p.accent, p.bg) >= 3 ? p.accent : text;
  return {
    bg: p.bg,
    surface: p.card,
    surface2: mix(p.card, text, 0.06),
    // En negro total las tarjetas son del color del fondo: el borde tiene que verse más.
    line: mix(p.card, text, p.card === p.bg ? 0.32 : 0.14),
    text,
    text2: mix(p.card, text, 0.72),
    dim: mix(p.card, text, 0.62),
    accent: p.accent,
    "accent-text": accentText,
    "on-accent": onColor(p.accent),
    up: p.up,
    "on-up": onColor(p.up),
    down: p.down,
    "on-down": onColor(p.down),
  };
}

export const isDark = (p: Palette) => luminance(p.bg) < 0.4;

/**
 * Colores de los tipos de gasto (paleta categórica validada para daltonismo, en orden fijo): una versión
 * para fondos claros y otra para oscuros. El octavo lugar es «Otros», en gris.
 */
export const CAT_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
export const CAT_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"];

const KEY = "alphasavings.theme";
export const themeOf = (id: string) => PALETTES.find((t) => t.id === id) ?? PALETTES.find((t) => t.id === "oscuro")!;
export const savedTheme = () => localStorage.getItem(KEY) ?? "oscuro";

export function applyTheme(id: string) {
  const t = themeOf(id);
  localStorage.setItem(KEY, t.id);
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(varsOf(t))) r.setProperty(`--${k}`, v);
  r.colorScheme = isDark(t) ? "dark" : "light";
  (isDark(t) ? CAT_DARK : CAT_LIGHT).forEach((c, i) => r.setProperty(`--cat-${i}`, c));
}
