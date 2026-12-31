import { describe, expect, it } from "vitest";
import * as x from "./expenses";
import type { Expense, Payment, Snapshot } from "./model";

const exp = (o: Partial<Expense>): Expense => ({
  id: "e", name: "Gasto", category: "Servicios", amount: 100, currency: "UYU", approx: false, auto: true, paidWith: "", day: "",
  freq: "MONTHLY", months: [], from: "2026-01", until: null, prices: [], note: "", createdAt: 0, updatedAt: 0, deleted: false, ...o,
});
const pay = (o: Partial<Payment>): Payment => ({ id: "e:2026-12", expenseId: "e", month: "2026-12", status: "PAID", amount: 0, currency: "UYU", at: 0, note: "", updatedAt: 1, deleted: false, ...o });
const snap = (expenses: Expense[], payments: Payment[] = []): Snapshot => ({ accounts: [], movements: [], goals: [], settings: [], expenses, payments });
const T = "2026-12-09";

describe("meses", () => {
  it("suma meses y cruza el año", () => {
    expect(x.addMonths("2026-12", 1)).toBe("2027-01");
    expect(x.addMonths("2026-01", -1)).toBe("2025-12");
    expect(x.monthsBetween("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(x.monthLabel("2026-03")).toBe("marzo 2026");
  });
  it("el día de cobro es el último número", () => {
    expect(x.dueDay("10")).toBe(10);
    expect(x.dueDay("18-20")).toBe(20);
    expect(x.dueDay("30-31-07")).toBe(7);
    expect(x.dueDay("")).toBeNull();
  });
});

describe("en qué meses toca", () => {
  it("mensual: todos o los elegidos, dentro de desde/hasta", () => {
    const e = exp({ from: "2026-03", until: "2026-10" });
    expect(x.applies(e, "2026-02")).toBe(false);
    expect(x.applies(e, "2026-03")).toBe(true);
    expect(x.applies(e, "2026-11")).toBe(false);
    const some = exp({ months: [1, 7] });
    expect(x.applies(some, "2026-07")).toBe(true);
    expect(x.applies(some, "2026-08")).toBe(false);
  });
  it("eventual y una sola vez", () => {
    expect(x.applies(exp({ freq: "EVENTUAL", months: [3] }), "2027-03")).toBe(true);
    expect(x.applies(exp({ freq: "EVENTUAL", months: [] }), "2027-03")).toBe(false);
    const once = exp({ freq: "ONCE", from: "2027-05" });
    expect(x.applies(once, "2027-05")).toBe(true);
    expect(x.applies(once, "2028-05")).toBe(false);
  });
  it("textos de frecuencia", () => {
    expect(x.freqLabel(exp({}))).toBe("Todos los meses");
    expect(x.freqLabel(exp({ months: [7, 1] }))).toBe("Mensual: ene, jul");
    expect(x.freqLabel(exp({ freq: "EVENTUAL", months: [3] }))).toBe("Una vez al año, en marzo");
    expect(x.freqLabel(exp({ freq: "ONCE", from: "2027-03" }))).toBe("Una vez, marzo 2027");
  });
});

describe("precios", () => {
  it("cada mes usa el precio que regía", () => {
    const e = exp({ amount: 600, prices: [{ from: "2026-01", amount: 500, currency: "UYU" }, { from: "2026-09", amount: 600, currency: "UYU" }] });
    expect(x.priceAt(e, "2026-08").amount).toBe(500);
    expect(x.priceAt(e, "2026-09").amount).toBe(600);
    expect(x.priceAt(e, "2025-01").amount).toBe(500);
  });
  it("sin historial vale el monto actual", () => {
    expect(x.priceAt(exp({ amount: 42, currency: "USD" }), "2026-05")).toEqual({ from: "2026-01", amount: 42, currency: "USD" });
  });
  it("un precio nuevo deja lo anterior y pisa lo posterior", () => {
    const e = exp({ prices: [{ from: "2026-01", amount: 500, currency: "UYU" }, { from: "2026-12", amount: 700, currency: "UYU" }] });
    expect(x.withPrice(e, 650, "UYU", "2026-09")).toEqual([{ from: "2026-01", amount: 500, currency: "UYU" }, { from: "2026-09", amount: 650, currency: "UYU" }]);
    // Desde el principio (o antes): un solo precio.
    expect(x.withPrice(e, 9, "USD", "2025-06")).toEqual([{ from: "2025-06", amount: 9, currency: "USD" }]);
  });
});

describe("estado de cada mes", () => {
  it("automático: cobrado si ya pasó el día, si no, próximo", () => {
    const s = snap([]);
    expect(x.entryOf(s, exp({ day: "5" }), "2026-12", T).state).toBe("auto");
    expect(x.entryOf(s, exp({ day: "20" }), "2026-12", T).state).toBe("upcoming");
    expect(x.entryOf(s, exp({ day: "" }), "2026-12", T).state).toBe("auto");
    expect(x.entryOf(s, exp({ day: "20" }), "2026-11", T).state).toBe("auto");
  });
  it("manual: pendiente, atrasado o pagado con el monto real", () => {
    const m = exp({ auto: false, day: "20" });
    expect(x.entryOf(snap([]), m, "2026-12", T).state).toBe("due");
    expect(x.entryOf(snap([]), exp({ auto: false, day: "3" }), "2026-12", T).state).toBe("late");
    expect(x.entryOf(snap([]), m, "2026-11", T).state).toBe("late");
    const paid = x.entryOf(snap([], [pay({ amount: 123.5 })]), m, "2026-12", T);
    expect([paid.state, paid.amount]).toEqual(["paid", 123.5]);
    const skipped = x.entryOf(snap([], [pay({ status: "SKIPPED" })]), m, "2026-12", T);
    expect([skipped.state, skipped.amount]).toEqual(["skipped", 0]);
    // Un registro borrado vuelve a lo previsto.
    expect(x.entryOf(snap([], [pay({ deleted: true, amount: 1 })]), m, "2026-12", T).state).toBe("due");
  });
});

describe("totales", () => {
  it("separa monedas, convierte a las dos y divide pagado/falta", () => {
    const s = snap([
      exp({ id: "a", amount: 1000, day: "1" }),
      exp({ id: "b", amount: 10, currency: "USD", day: "25" }),
      exp({ id: "c", amount: 500, auto: false, day: "20" }),
      exp({ id: "d", amount: 99, auto: false }),
    ], [pay({ id: "d:2026-12", expenseId: "d", status: "SKIPPED" })]);
    const t = x.totals(x.entries(s, "2026-12", T), 40);
    expect(t.uyu).toBe(1500);
    expect(t.usd).toBe(10);
    expect(t.inUYU).toBe(1900);
    expect(t.inUSD).toBeCloseTo(47.5);
    expect(t.paid).toBe(1000);
    expect(t.pending).toBe(900);
    expect(t.count).toBe(3);
  });
  it("ordena por día y agrupa por tipo", () => {
    const s = snap([
      exp({ id: "a", name: "A", day: "20", category: "IA", amount: 10, currency: "USD" }),
      exp({ id: "b", name: "B", day: "2", category: "Servicios", amount: 100 }),
    ]);
    const list = x.entries(s, "2026-12", T);
    expect(list.map((e) => e.expense.id)).toEqual(["b", "a"]);
    const g = x.groupBy(list, (e) => x.categoryOf(e.expense), 40);
    expect(g.map((s) => [s.key, s.value])).toEqual([["IA", 400], ["Servicios", 100]]);
    expect(g[0].share).toBeCloseTo(0.8);
  });
  it("el histórico arranca en el primer mes con gastos", () => {
    const s = snap([exp({ from: "2026-11", amount: 10 }), exp({ id: "y", freq: "EVENTUAL", months: [12], from: "2026-01", amount: 5 })]);
    expect(x.firstMonth(s)).toBe("2026-01");
    expect(x.history(s, "2026-11", "2026-12", T, 40).map((r) => r.totals.uyu)).toEqual([10, 15]);
  });
  it("los colores por tipo siguen al tipo, no al mes", () => {
    const s = snap([exp({ id: "a", category: "IA", amount: 100, currency: "USD" }), exp({ id: "b", category: "Servicios", amount: 100 })]);
    const slots = x.categorySlots(s, 40);
    expect(slots.get("IA")).toBe(0);
    expect(slots.get("Servicios")).toBe(1);
  });
});

describe("listas de tipos y tarjetas", () => {
  it("sin guardar: los tipos de fábrica más lo usado; nunca falta algo en uso", () => {
    const s = snap([exp({ category: "Mascotas", paidWith: "Tarjeta OCA" }), exp({ id: "b", paidWith: " tarjeta oca " })]);
    const l = x.listsOf(s);
    expect(l.categories[0]).toBe("Servicios");
    expect(l.categories).toContain("Mascotas");
    expect(l.paidWith).toEqual(["Tarjeta OCA"]);
  });
  it("con lista guardada manda la lista (y suma lo usado)", () => {
    const s = { ...snap([exp({ category: "IA" })]), expenseLists: [{ id: "listas", categories: ["Hogar"], paidWith: ["PayPal"], updatedAt: 1, deleted: false }] };
    expect(x.listsOf(s)).toEqual({ categories: ["Hogar", "IA"], paidWith: ["PayPal"] });
  });
  it("el histórico de las tarjetas pesa por su promedio de un año al repartir los colores", () => {
    const old = Array.from({ length: 24 }, (_, i) => exp({ id: `t${i}`, source: "tarjetas", freq: "ONCE", category: "Súper", amount: 100, from: x.addMonths("2024-01", i) }));
    // 24 compras de 100 en dos años = 1200 por año, menos que un gasto mensual de 150 (1800 por año).
    expect(x.categorySlots(snap([...old, exp({ amount: 150 })]), 40).get("Servicios")).toBe(0);
    expect(x.categorySlots(snap([...old, exp({ amount: 90 })]), 40).get("Súper")).toBe(0);
    expect(old.map(x.howOf)[0]).toBe("Compra");
    expect(x.howOf(exp({ auto: false }))).toBe("Manual");
  });
  it("quién usa cada uno y agregar o quitar sin repetir", () => {
    const s = snap([exp({ paidWith: "PayPal" }), exp({ id: "b", paidWith: "paypal", deleted: true })]);
    expect(x.usersOf(s, "paidWith", "PAYPAL").length).toBe(1);
    expect(x.listWith(["A", "B"], " a ", true)).toEqual(["A", "B"]);
    expect(x.listWith(["A", "B"], "C", true)).toEqual(["A", "B", "C"]);
    expect(x.listWith(["A", "B"], "a", false)).toEqual(["B"]);
  });
});

describe("precios al guardar", () => {
  const once = exp({ freq: "ONCE", from: "2026-03", until: "2026-03", amount: 500, prices: [{ from: "2026-03", amount: 500, currency: "UYU" }] });
  it("de una sola vez: el monto corregido rige en el mes de la compra", () => {
    const f = { ...once, amount: 450 };
    const saved = { ...f, prices: x.savedPrices(once, f, "2026-12") };
    expect(saved.prices).toEqual([{ from: "2026-03", amount: 450, currency: "UYU" }]);
    expect(x.priceAt(saved, "2026-03").amount).toBe(450);
  });
  it("mensual: rige desde el mes elegido, y sin cambios queda como estaba", () => {
    const m = exp({ prices: [{ from: "2026-01", amount: 100, currency: "UYU" }] });
    expect(x.savedPrices(m, { ...m, amount: 130 }, "2026-12")).toEqual([{ from: "2026-01", amount: 100, currency: "UYU" }, { from: "2026-12", amount: 130, currency: "UYU" }]);
    expect(x.savedPrices(m, { ...m }, "2026-12")).toEqual(m.prices);
  });
});
