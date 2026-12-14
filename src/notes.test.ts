import { describe, expect, it } from "vitest";
import { notePreview, parseInline, parseNote } from "./notes";

describe("parseInline", () => {
  it("negrita, cursiva y código", () => {
    expect(parseInline("**Entrada del 10%:** USD 15.000")).toEqual([{ b: ["Entrada del 10%:"] }, " USD 15.000"]);
    expect(parseInline("un *poco* y `x`")).toEqual(["un ", { i: ["poco"] }, " y ", { code: "x" }]);
    expect(parseInline("__fuerte__ y _suave_")).toEqual([{ b: ["fuerte"] }, " y ", { i: ["suave"] }]);
  });
  it("cursiva con negrita adentro", () => {
    expect(parseInline("*hola **mundo** chau*")).toEqual([{ i: ["hola ", { b: ["mundo"] }, " chau"] }]);
  });
  it("lo que no cierra o va con espacios queda como texto", () => {
    expect(parseInline("5 * 3 * 2")).toEqual(["5 * 3 * 2"]);
    expect(parseInline("**sin cerrar")).toEqual(["**sin cerrar"]);
    expect(parseInline("nombre_con_guiones_bajos")).toEqual(["nombre_con_guiones_bajos"]);
    expect(parseInline("\\*literal\\*")).toEqual(["*literal*"]);
  });
});

describe("parseNote", () => {
  const note = [
    "## PARA UNA CASA DE USD 150.000:",
    "",
    "Necesitaría tener **unos USD 28.500**.",
    "Se reparte así:",
    "",
    "- **Entrada:** USD 15.000",
    "- **ITP:** hasta USD 3.000. Usé el",
    "  precio de la casa",
    "  - detalle",
    "",
    "1. uno",
    "2. dos",
    "---",
    "Fin",
  ].join("\n");

  it("arma títulos, párrafos con renglones, listas y líneas", () => {
    const b = parseNote(note);
    expect(b.map((x) => x.kind)).toEqual(["h", "p", "ul", "ol", "hr", "p"]);
    expect(b[0]).toEqual({ kind: "h", level: 2, text: ["PARA UNA CASA DE USD 150.000:"] });
    expect(b[1]).toEqual({ kind: "p", lines: [["Necesitaría tener ", { b: ["unos USD 28.500"] }, "."], ["Se reparte así:"]] });
    const ul = b[2] as Extract<(typeof b)[number], { kind: "ul" }>;
    expect(ul.items).toHaveLength(3);
    expect(ul.items[1].text).toEqual([{ b: ["ITP:"] }, " hasta USD 3.000. Usé el", " ", "precio de la casa"]);
    expect(ul.items[2]).toEqual({ depth: 1, text: ["detalle"] });
    expect(b[3]).toMatchObject({ kind: "ol", start: 1 });
  });

  it("texto sin formato es un párrafo; vacío no da nada", () => {
    expect(parseNote("hola\r\nchau")).toEqual([{ kind: "p", lines: [["hola"], ["chau"]] }]);
    expect(parseNote("  \n\n")).toEqual([]);
  });
});

describe("notePreview", () => {
  it("un renglón sin marcas", () => {
    expect(notePreview("## Casa\n\n**Entrada:** 10%\n- uno\n- *dos*")).toBe("Casa · Entrada: 10% · uno · dos");
  });
});
