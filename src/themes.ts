// Temas: colores planos. Cada uno define las mismas variables CSS.
export interface Theme {
  id: string;
  name: string;
  light?: boolean;
  vars: { bg: string; surface: string; surface2: string; line: string; text: string; text2: string; dim: string; accent: string; up: string; down: string };
}

export const THEMES: Theme[] = [
  { id: "oscuro", name: "Oscuro", vars: { bg: "#121212", surface: "#1c1c1e", surface2: "#26262a", line: "#323238", text: "#f2f2f4", text2: "#b4b4bc", dim: "#7a7a84", accent: "#3ddc97", up: "#3ddc97", down: "#ff6b6b" } },
  { id: "claro", name: "Claro", light: true, vars: { bg: "#f3f4f6", surface: "#ffffff", surface2: "#eef0f3", line: "#dde0e6", text: "#16181d", text2: "#4a505a", dim: "#8a909a", accent: "#0f9d6b", up: "#0f9d6b", down: "#d64545" } },
  { id: "noche", name: "Noche", vars: { bg: "#0b1020", surface: "#121a30", surface2: "#1a2440", line: "#25314f", text: "#e6ecff", text2: "#a6b2d6", dim: "#6c789e", accent: "#6ea8ff", up: "#4ade80", down: "#fb7185" } },
  { id: "arena", name: "Arena", light: true, vars: { bg: "#efe7d8", surface: "#faf5ea", surface2: "#f1e8d6", line: "#dccfb6", text: "#2d2618", text2: "#5e523b", dim: "#94876b", accent: "#c0702a", up: "#3f8f4f", down: "#c2453a" } },
  { id: "menta", name: "Menta", light: true, vars: { bg: "#e4f3ec", surface: "#f6fcf9", surface2: "#e9f6f0", line: "#c6e3d6", text: "#10291f", text2: "#3c5a4d", dim: "#7a978a", accent: "#12a37a", up: "#12a37a", down: "#d4534b" } },
  { id: "lila", name: "Lila", vars: { bg: "#17121f", surface: "#211a2d", surface2: "#2b2239", line: "#3a2f4d", text: "#f0e9ff", text2: "#c2b4dc", dim: "#8a7ca6", accent: "#b48cff", up: "#5fe0a8", down: "#ff7a9a" } },
  { id: "grafito", name: "Grafito", vars: { bg: "#101318", surface: "#161a21", surface2: "#1d222b", line: "#262c37", text: "#e7eaf0", text2: "#aab2c0", dim: "#6f7889", accent: "#d4a84f", up: "#3ccf91", down: "#ff5d6c" } },
  { id: "papel", name: "Papel", light: true, vars: { bg: "#eeece6", surface: "#ffffff", surface2: "#f5f3ee", line: "#dedad0", text: "#1b1e23", text2: "#4b515a", dim: "#878c94", accent: "#1f5fbf", up: "#0f8a5f", down: "#c8323f" } },
];

const KEY = "alphasavings.theme";
export const themeOf = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];
export const savedTheme = () => localStorage.getItem(KEY) ?? "oscuro";

export function applyTheme(id: string) {
  const t = themeOf(id);
  localStorage.setItem(KEY, t.id);
  const r = document.documentElement.style;
  for (const [k, v] of Object.entries(t.vars)) r.setProperty(`--${k}`, v);
  document.documentElement.style.colorScheme = t.light ? "light" : "dark";
}
