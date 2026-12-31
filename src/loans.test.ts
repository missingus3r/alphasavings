import { describe, expect, it, vi } from "vitest";
import * as l from "./loans";
import * as x from "./expenses";
import type { Expense, Loan, Payment, Snapshot } from "./model";

// La tabla crece con cada versión: las pruebas usan siempre la misma parte (UI hasta el 5/1/2027, dólar hasta el 29/12/2026).
vi.mock("./cotizaciones.json", async (original) => {
  const { default: t } = await original<{ default: typeof import("./cotizaciones.json") }>();
  const cut = (s: { from: string; values: number[] }, to: string) => ({ from: s.from, to, values: s.values.slice(0, (Date.parse(to) - Date.parse(s.from)) / 86_400_000 + 1) });
  return { default: { ...t, ui: cut(t.ui, "2027-01-05"), usd: cut(t.usd, "2026-12-29") } };
});

const loan = (o: Partial<Loan> = {}): Loan => ({
  id: "p", purpose: "Moto", bank: "Banco Uno", currency: "UYU", taken: "2026-01", first: "2026-02", count: 12, installment: 1000, principal: 10_000,
  day: 5, auto: true, paidWith: "", alreadyPaid: 0, uiYearly: null, replaces: null, note: "", createdAt: 1, updatedAt: 1, deleted: false, ...o,
});
const exp = (o: Partial<Expense>): Expense => ({
  id: "e", name: "Gasto", category: "Servicios", amount: 100, currency: "UYU", approx: false, auto: true, paidWith: "", day: "",
  freq: "MONTHLY", months: [], from: "2026-01", until: null, prices: [], note: "", createdAt: 0, updatedAt: 0, deleted: false, ...o,
});
const pay = (month: string, o: Partial<Payment> = {}): Payment => ({ id: `prestamo:p:${month}`, expenseId: "prestamo:p", month, status: "PAID", amount: 0, currency: "UYU", at: 0, note: "", updatedAt: 1, deleted: false, ...o });
const snap = (loans: Loan[], payments: Payment[] = [], expenses: Expense[] = []): Snapshot => ({ accounts: [], movements: [], goals: [], settings: [], expenses, payments, loans });
const T = "2026-12-30";
const USD = 41;

describe("cotizaciones precargadas", () => {
  it("la UI de cada día es la del INE", () => {
    expect(l.uiAt("2024-01-01")).toEqual({ value: 5.8743, estimated: false });
    expect(l.uiAt("2026-12-30")).toEqual({ value: 6.7454, estimated: false });
    expect(l.uiAt("2027-01-05")).toEqual({ value: 6.7493, estimated: false });
    expect(l.UI_TO).toBe("2027-01-05");
  });
  it("después del último valor sube con el % por año", () => {
    const base = l.uiAt(l.UI_TO).value;
    const year = l.uiAt(l.addDays(l.UI_TO, 365), 10);
    expect(year.estimated).toBe(true);
    expect(year.value).toBeCloseTo(base * 1.1, 6);
    // Sin elegir: lo que subió en los últimos 12 meses.
    expect(l.uiYearly()).toBeGreaterThan(0);
    expect(l.uiAt(l.addDays(l.UI_TO, 365)).value).toBeCloseTo(base * (1 + l.uiYearly() / 100), 6);
    expect(l.uiAt("2028-12-31").value).toBeGreaterThan(l.uiAt("2028-01-01").value);
  });
  it("antes de la tabla baja con el mismo %", () => {
    const v = l.uiAt("2023-01-01", 10);
    expect(v.estimated).toBe(true);
    expect(v.value).toBeCloseTo(5.8743 / 1.1, 6);
  });
  it("el dólar: el de su día; el fin de semana, el anterior; lo que viene, el de hoy", () => {
    expect(l.usdAt("2026-12-28", T, USD)).toEqual({ value: 41.352, estimated: false });
    expect(l.usdAt("2026-12-26", T, USD).value).toBe(l.usdAt("2026-12-25", T, USD).value);
    expect(l.usdAt(T, T, USD)).toEqual({ value: 41, estimated: false });
    expect(l.usdAt("2027-06-01", T, USD)).toEqual({ value: 41, estimated: true });
  });
});

describe("cuotas", () => {
  it("vencen el día elegido o el último del mes", () => {
    expect(l.dueDate("2027-02", 31)).toBe("2027-02-28");
    expect(l.dueDate("2028-02", 30)).toBe("2028-02-29");
    expect(l.dueDate("2027-01", 3)).toBe("2027-01-03");
  });
  it("en pesos, automático: pagas las que ya vencieron", () => {
    const s = l.summary(snap([loan()]), loan(), T, USD);
    expect([s.paid, s.left, s.last]).toEqual([11, 1, "2027-01"]);
    expect(s.next?.n).toBe(12);
    expect(s.next?.pesos).toBe(1000);
    expect([s.paidPesos, s.leftPesos, s.totalPesos]).toEqual([11_000, 1000, 12_000]);
    expect(s.interest).toBe(2000);
    expect([s.principalPesos, s.interestPesos, s.uiRise]).toEqual([10_000, 2000, null]);
    expect(s.leftEstimated).toBe(false);
  });
  it("la que vence hoy ya cuenta como paga; la de mañana no", () => {
    expect(l.summary(snap([]), loan({ day: 30 }), T, USD).paid).toBe(11);
    expect(l.summary(snap([]), loan({ day: 31 }), T, USD).paid).toBe(10);
    // Un mes sin día 31: vence el último.
    expect(l.summary(snap([]), loan({ day: 31 }), "2026-11-30", USD).paid).toBe(10);
  });
  it("en UI: cada cuota con la UI de su día, y lo que falta estimado", () => {
    // Las mismas cuentas a mano: 3.000 UI x la UI del día 3 de cada mes.
    const p = loan({ currency: "UI", installment: 3000, first: "2024-11", taken: "2024-10", count: 36, principal: 100_000, day: 3 });
    const rows = l.installments(snap([p]), p, T, USD);
    const at = (m: string) => rows.find((r) => r.month === m)!;
    expect(at("2025-01").pesos).toBeCloseTo(3000 * l.uiAt("2025-01-03").value, 2);
    expect(at("2027-01")).toMatchObject({ n: 27, estimated: false, state: "upcoming" });
    expect(at("2027-01").pesos).toBeCloseTo(3000 * 6.748, 2);
    expect(at("2027-02").estimated).toBe(true);
    const s = l.summary(snap([p]), p, T, USD);
    expect([s.paid, s.left, s.last, s.leftEstimated]).toEqual([26, 10, "2027-10", true]);
    expect(s.interest).toBe(8000);
    // Lo que se devuelve = lo pedido + intereses + lo que subió la UI.
    expect(s.principalPesos! + s.interestPesos! + s.uiRise!).toBeCloseTo(s.totalPesos, 4);
    expect(s.uiRise!).toBeGreaterThan(0);
  });
  it("en dólares: lo pago al dólar de su fecha, lo que viene al de hoy", () => {
    const p = loan({ currency: "USD", installment: 200, principal: 2000, first: "2026-12", day: 28 });
    const rows = l.installments(snap([p]), p, T, USD);
    expect(rows[0].pesos).toBeCloseTo(200 * 41.352, 6);
    expect(rows[1].pesos).toBe(8200);
    expect(l.summary(snap([p]), p, T, USD).interest).toBe(400);
  });
  it("en dólares, una atrasada va al dólar de hoy", () => {
    const p = loan({ currency: "USD", installment: 200, first: "2026-11", day: 10, auto: false });
    expect(l.installments(snap([p]), p, T, USD).slice(0, 2).map((r) => [r.state, r.pesos, r.estimated])).toEqual([["late", 8200, false], ["late", 8200, false]]);
  });
  it("sin el total pedido no se inventan los intereses", () => {
    const s = l.summary(snap([]), loan({ principal: null }), T, USD);
    expect([s.interest, s.principalPesos, s.interestPesos, s.uiRise]).toEqual([null, null, null, null]);
    expect(s.totalPesos).toBe(12_000);
  });
  it("manual: cuentan las que ya estaban pagas y las marcadas; las demás quedan atrasadas", () => {
    const p = loan({ auto: false, alreadyPaid: 8 });
    const s = l.summary(snap([p], [pay("2026-10", { amount: 1100 })]), p, T, USD);
    expect([s.paid, s.left, s.late]).toEqual([9, 3, 2]);
    expect(s.next?.month).toBe("2026-11");
    expect(s.next?.state).toBe("late");
    // La marcada vale lo que se pagó de verdad.
    expect(s.paidPesos).toBe(8 * 1000 + 1100);
  });
  it("una automática que se marcó como no pagada queda pendiente", () => {
    const s = l.summary(snap([loan()], [pay("2026-05", { status: "SKIPPED" })]), loan(), T, USD);
    expect([s.paid, s.left, s.next?.month]).toEqual([10, 2, "2026-05"]);
    expect(s.leftPesos).toBe(2000);
  });
  it("lo pagado en dólares de una cuota en pesos se pasa a pesos", () => {
    const rows = l.installments(snap([loan()], [pay("2026-12", { amount: 25, currency: "USD" })]), loan(), T, USD);
    expect(rows.find((r) => r.month === "2026-12")!.pesos).toBeCloseTo(25 * l.usdAt("2026-12-05", T, USD).value, 6);
  });
  it("terminado: no hay próxima", () => {
    const s = l.summary(snap([]), loan({ count: 3 }), T, USD);
    expect([s.paid, s.left, s.next]).toEqual([3, 0, null]);
  });
});

describe("en Gastos", () => {
  const p = loan({ currency: "UI", installment: 3000, first: "2024-11", taken: "2024-10", count: 36, day: 3, purpose: "Auto" });
  it("aparece en cada mes del préstamo y en ninguno más", () => {
    const s = l.withLoans(snap([p]), T);
    expect(x.entries(s, "2024-10", T)).toHaveLength(0);
    expect(x.entries(s, "2027-11", T)).toHaveLength(0);
    const [jan] = x.entries(s, "2027-01", T);
    expect(jan).toMatchObject({ currency: "UYU", state: "upcoming", approx: false });
    expect(jan.amount).toBeCloseTo(3000 * 6.748, 2);
    expect([jan.expense.name, jan.expense.category, jan.expense.paidWith]).toEqual(["Préstamo: Auto", "Préstamos y tarjetas", "Banco Uno"]);
    expect(l.numberIn(jan.expense, "2027-01")).toBe("cuota 27 de 36");
    expect(x.entries(s, "2027-02", T)[0].approx).toBe(true);
    expect(x.entries(s, "2026-12", T)[0].state).toBe("auto");
  });
  it("en dólares queda en dólares", () => {
    const [e] = x.entries(l.withLoans(snap([loan({ currency: "USD", installment: 200 })]), T), "2026-12", T);
    expect([e.amount, e.currency, e.approx]).toEqual([200, "USD", false]);
  });
  it("el gasto que reemplaza deja de contar, sin tocarlo", () => {
    const old = exp({ id: "viejo", name: "Cuota fija", amount: 20_000, from: "2024-01" });
    const data = snap([{ ...p, replaces: "viejo" }], [], [old]);
    const s = l.withLoans(data, T);
    expect(x.entries(s, "2026-12", T).map((e) => e.expense.name)).toEqual(["Préstamo: Auto"]);
    expect(x.entries(s, "2028-03", T)).toHaveLength(0);
    // Los meses de antes del préstamo siguen con el gasto viejo.
    expect(x.entries(s, "2024-10", T).map((e) => e.expense.name)).toEqual(["Cuota fija"]);
    expect(data.expenses![0]).toEqual(old);
    // Uno que empezó después de la primera cuota no se ve más.
    expect(l.withLoans(snap([{ ...p, replaces: "viejo" }], [], [{ ...old, from: "2026-12" }]), T).expenses).toHaveLength(1);
  });
  it("si se borra el préstamo, el gasto viejo vuelve", () => {
    const s = l.withLoans(snap([{ ...p, replaces: "viejo", deleted: true }], [], [exp({ id: "viejo" })]), T);
    expect(s.expenses!.map((e) => e.id)).toEqual(["viejo"]);
  });
  it("las que ya estaban pagas no figuran atrasadas", () => {
    const s = l.withLoans(snap([loan({ auto: false, alreadyPaid: 8 })]), T);
    expect(x.entries(s, "2026-09", T)[0].state).toBe("auto");
    expect(x.entries(s, "2026-10", T)[0].state).toBe("late");
  });
});

describe("formulario", () => {
  it("propone cuántas cuotas ya pasaron", () => {
    expect(l.elapsed("2026-02", 12, 5, T)).toBe(11);
    expect(l.elapsed("2027-02", 12, 5, T)).toBe(0);
    expect(l.elapsed("2020-01", 12, 5, T)).toBe(12);
  });
  it("lo pedido en pesos se pasa a UI con la UI de ese mes", () => {
    expect(l.toLoanCurrency(600_000, "UYU", "UI", "2024-10")).toBeCloseTo(600_000 / l.uiAt("2024-10-15").value, 6);
    expect(l.toLoanCurrency(500, "UI", "UI", "2024-10")).toBe(500);
  });
});
