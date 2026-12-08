// Igual que ThemesTest.kt del celular: todos los temas tienen que leerse bien.
import { describe, expect, it } from "vitest";
import { contrast, onColor, PALETTES, varsOf } from "./themes";

describe("temas", () => {
  it("negro sobre claro, blanco sobre oscuro", () => {
    expect(onColor("#F2D024")).toBe("#000000"); // amarillo
    expect(onColor("#3DDC97")).toBe("#000000"); // verde claro
    expect(onColor("#0B4D32")).toBe("#FFFFFF"); // verde oscuro
    expect(onColor("#121212")).toBe("#FFFFFF");
  });

  it("son los 17 del celular, sin ids repetidos", () => {
    expect(PALETTES.length).toBe(17);
    expect(new Set(PALETTES.map((p) => p.id)).size).toBe(PALETTES.length);
  });

  for (const p of PALETTES) {
    it(`${p.name} se lee bien`, () => {
      const v = varsOf(p);
      const ok = (a: string, b: string, min: number, what: string) => expect(contrast(a, b), `${p.name}: ${what}`).toBeGreaterThanOrEqual(min);
      ok(v.text, p.card, 7, "texto/tarjeta");
      ok(v.text, p.bg, 7, "texto/fondo");
      ok(v.text, v.surface2, 7, "texto/campos");
      ok(v.text2, p.card, 4.5, "secundarias");
      ok(v.dim, p.card, 3, "tenues");
      ok(v.dim, v.surface2, 3, "tenues/campos");
      ok(v["on-accent"], p.accent, 4.5, "letras/acento");
      ok(v["accent-text"], p.card, 3, "acento como letra/tarjeta");
      ok(v["accent-text"], p.bg, 3, "acento como letra/fondo");
      ok(p.up, p.card, 3, "sube sobre tarjeta");
      ok(p.down, p.card, 3, "baja sobre tarjeta");
      ok(v["on-up"], p.up, 3, "botón Ingresar");
      ok(v["on-down"], p.down, 3, "botón Sacar");
    });
  }

  it("los temas que ya existían en el escritorio siguen existiendo", () => {
    for (const id of ["oscuro", "claro", "noche", "arena", "menta", "lila", "grafito", "papel"]) expect(PALETTES.some((p) => p.id === id)).toBe(true);
  });
});
