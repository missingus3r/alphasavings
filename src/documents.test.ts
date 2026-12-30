import { describe, expect, it } from "vitest";
import { afapTotals, amountGroups, byYear, cardOrder, cardShares, debtByMonth, fileLabel, findDocs, lastSalary, longDate, maskNumbers, missingLabel, monthTotal, salaryRows, shortDate, statementTag } from "./documents";
import type { CardMonth, CardStatement, Doc, DocFile } from "./model";

const file = (name: string, mime = "application/pdf"): DocFile => ({ id: name, name, mime, size: 1 });
const doc = (id: string, p: Partial<Doc> = {}): Doc => ({ id, kind: "SALARY", entity: "Empresa Azul", title: "Sueldo", month: "2026-01", date: null, amounts: [], files: [], note: "", updatedAt: 1, deleted: false, ...p });

describe("documentos", () => {
  const docs = [
    doc("a", { month: "2025-12", date: "2025-12-30", amounts: [{ label: "Líquido", value: 45678, currency: "UYU" }] }),
    doc("b", { month: "2026-02", title: "Aguinaldo", date: "2026-02-15" }),
    doc("c", { month: "2026-01", files: [file("Liquidación enero.pdf")] }),
    doc("d", { deleted: true }),
    doc("e", { kind: "CARD" }),
  ];
  const ids = (q: string) => findDocs(docs, "SALARY", q).map((d) => d.id);

  it("trae los de la sección, del más nuevo al más viejo, sin los borrados", () => {
    expect(ids("")).toEqual(["b", "c", "a"]);
    expect(byYear(findDocs(docs, "SALARY", "")).map((g) => [g.year, g.docs.length])).toEqual([["2026", 2], ["2025", 1]]);
  });
  it("busca por mes, empresa, archivo o monto, sin tildes y con todas las palabras", () => {
    expect(ids("diciembre de 2025")).toEqual(["a"]);
    expect(ids("AZUL aguinaldo")).toEqual(["b"]);
    expect(ids("liquidacion")).toEqual(["c"]);
    expect(ids("45.678")).toEqual(["a"]);
    expect(ids("45678")).toEqual(["a"]);
    expect(ids("azul nada")).toEqual([]);
  });
  it("el último sueldo no es el aguinaldo", () => {
    expect(lastSalary(docs)?.id).toBe("c");
    expect(lastSalary([])).toBeUndefined();
  });
  it("montos juntados por rótulo, en su orden", () => {
    const d = doc("x", { amounts: [{ label: "Total", value: 1, currency: "UYU" }, { label: "Total", value: 2, currency: "USD" }, { label: "Mínimo", value: 3, currency: "UYU" }] });
    expect(amountGroups(d).map((g) => [g.label, g.amounts.map((a) => a.value)])).toEqual([["Total", [1, 2]], ["Mínimo", [3]]]);
    expect(amountGroups(doc("y"))).toEqual([]);
  });
  it("nombres de los botones de archivo", () => {
    const fs = [file("a"), file("b", "image/jpeg"), file("c", "image/png"), file("d", "text/csv")];
    expect(fs.map((_, i) => fileLabel(fs, i))).toEqual(["PDF", "foto 1", "foto 2", "planilla"]);
  });
  it("con el ojito cerrado, los textos no muestran montos", () => {
    expect(maskNumbers("Ajuste: $33.229,50 en vez de 26437, más US$ 85 (3 de 12)")).toBe("Ajuste: $•••• en vez de ••••, más US$ •••• (3 de 12)");
  });
  it("fechas", () => {
    expect(longDate("2026-06-30")).toBe("30 de junio de 2026");
    expect(shortDate("2027-01-07")).toBe("7/1/2027");
  });
});

describe("métricas", () => {
  it("sueldo: promedio por mes y cambio solo contra el año anterior", () => {
    const r = salaryRows([{ year: 2026, months: 12, net: 2400 }, { year: 2025, months: 6, net: 600 }, { year: 2020, months: 12, net: 1200 }]);
    expect(r.map((y) => [y.year, y.avg, y.change])).toEqual([[2020, 100, null], [2025, 100, null], [2026, 200, 1]]);
  });
  const months: CardMonth[] = [
    { month: "2026-03", cards: [{ name: "Roja", uyu: 100, usd: 0 }, { name: "Gris", uyu: 0, usd: 10 }], categories: [{ name: "Súper", uyu: 120, usd: 10 }, { name: "Devoluciones", uyu: -20, usd: 0 }], financial: { uyu: 5, usd: 0 }, missing: [] },
    { month: "2026-04", cards: [{ name: "Roja", uyu: 50, usd: 0 }], categories: [{ name: "Súper", uyu: 50, usd: 0 }], financial: { uyu: 0, usd: 0 }, missing: ["Gris"] },
  ];
  it("tarjetas: total en pesos, orden fijo y reparto", () => {
    expect(months.map((m) => monthTotal(m, 40))).toEqual([500, 50]);
    expect(cardOrder(months, 40)).toEqual(["Gris", "Roja"]);
    const s = cardShares(months, "categories", 40);
    expect(s.map((x) => [x.key, x.value, x.share])).toEqual([["Súper", 570, 1], ["Devoluciones", -20, 0]]);
    expect(s.reduce((t, x) => t + x.value, 0)).toBe(550);
    expect(missingLabel(months)).toBe("Gris (abr)");
  });
  it("resúmenes: cuánto se pagó y cuánto quedó, por mes", () => {
    const st = (o: Partial<CardStatement>): CardStatement => ({
      month: "2026-01", card: "Roja", due: "2026-02-05", total: { uyu: 100, usd: 0 }, min: { uyu: 20, usd: 0 },
      paid: { uyu: 100, usd: 0 }, late: { uyu: 0, usd: 0 }, left: { uyu: 0, usd: 0 }, interest: null, status: "FULL", ...o,
    });
    const rows = debtByMonth([
      st({ month: "2026-02", status: "OPEN", paid: null, late: null, left: null }),
      st({}),
      st({ card: "Gris", total: { uyu: 50, usd: 3 }, paid: { uyu: 10, usd: 3 }, left: { uyu: 40, usd: 0 }, interest: { uyu: 2, usd: 0 }, status: "BELOW_MIN" }),
    ]);
    expect(rows.map((r) => r.month)).toEqual(["2026-01", "2026-02"]);
    expect(rows[0]).toMatchObject({ total: { uyu: 150, usd: 3 }, paid: { uyu: 110, usd: 3 }, left: { uyu: 40, usd: 0 }, interest: { uyu: 2, usd: 0 }, unknown: [] });
    expect(rows[0].bad.map((s) => s.card)).toEqual(["Gris"]);
    // Lo que no se sabe no cuenta como pagado ni como deuda: se avisa.
    expect(rows[1]).toMatchObject({ total: { uyu: 100, usd: 0 }, paid: null, left: null, interest: null, unknown: ["Roja"] });
    const open = st({ status: "OPEN" });
    expect(statementTag(open, "2026-02-05").label).toBe("Por pagar");
    expect(statementTag(open, "2026-02-06").label).toBe("Sin confirmar");
    expect(statementTag(st({ status: "LATE" }), "2026-03-01")).toMatchObject({ label: "Pagado tarde", tone: "bad" });
    expect(statementTag(st({ status: "UNKNOWN" }), "2026-03-01").label).toBe("No se sabe");
  });
  it("AFAP: totales", () => {
    expect(afapTotals([{ date: "2026-06-30", balance: 95, contributed: 100, gain: 5, fees: -10 }])).toEqual({ contributed: 100, gain: 5, fees: -10 });
  });
});
