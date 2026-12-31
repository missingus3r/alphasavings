import { describe, expect, it } from "vitest";
import * as c from "./calc";
import type { Account, Goal, Movement, Snapshot } from "./model";

const acc = (o: Partial<Account> = {}): Account => ({ id: "a", bank: "BROU", number: "001", currency: "UYU", createdAt: Date.parse("2026-01-01T12:00:00"), updatedAt: 1, deleted: false, kind: "SAVINGS", rate: 0, startDate: null, endDate: null, ...o });
let n = 0;
const mv = (amount: number, at: number, o: Partial<Movement> = {}): Movement => ({ id: `m${n++}`, accountId: "a", amount, kind: amount >= 0 ? "IN" : "OUT", at, note: "", updatedAt: at, deleted: false, ...o });
const goal = (o: Partial<Goal> = {}): Goal => ({ id: "g", name: "Viaje", target: 1000, currency: "USD", deadline: "2027-12-07", accountId: null, createdAt: 1, updatedAt: 1, deleted: false, ...o });

describe("saldo e historial", () => {
  const ms = [mv(1000, 1), mv(100, 2), mv(-50, 3), mv(999, 4, { deleted: true }), mv(7, 5, { accountId: "otra" })];
  it("suma solo lo no borrado de la cuenta", () => expect(c.balance("a", ms)).toBe(1050));
  it("% del último sobre el saldo anterior", () => {
    const l = c.lastChange("a", ms)!;
    expect(l.movement.amount).toBe(-50);
    expect(l.before).toBe(1100);
    expect(l.pct).toBeCloseTo(-4.545, 2);
  });
  it("sin saldo anterior no hay %", () => expect(c.lastChange("a", [mv(500, 1)])!.pct).toBeNull());
  it("sin movimientos no hay último", () => expect(c.lastChange("a", [])).toBeNull());
  it("historial del más nuevo al más viejo con su %", () => {
    const h = c.history("a", ms);
    expect(h.map((x) => x.movement.amount)).toEqual([-50, 100, 1000]);
    expect(h[1].pct).toBeCloseTo(10, 5);
    expect(h[2].pct).toBeNull();
  });
});

describe("acciones (celular 0.9.0)", () => {
  const holdings = [{ name: "Farmashop", invested: 1000, value: 1100 }, { name: "Apple", invested: 500, value: 450, ticker: "AAPL", shares: 2 }];
  it("el valor sale de las acciones, no de los movimientos", () => {
    const a = acc({ kind: "STOCKS", currency: "USD", holdings });
    const y = c.yieldOf(a, [{ id: "m", accountId: "a", amount: 9999, kind: "IN", at: 1, note: "", updatedAt: 1, deleted: false }], "2026-12-10");
    expect(y.capital).toBe(1500);
    expect(y.earned).toBe(50);
    expect(y.value).toBe(1550);
  });
  it("sin acciones vale 0", () => expect(c.value(acc({ kind: "STOCKS" }), [], "2026-12-10")).toBe(0));
});

describe("plazo fijo e inversión", () => {
  const ms = [mv(100_000, 1)];
  const term = acc({ kind: "TERM", rate: 10, startDate: "2026-01-01", endDate: "2026-12-31" });
  it("plazo fijo: interés simple hasta hoy", () => {
    const y = c.yieldOf(term, ms, "2026-07-01"); // 181 días
    expect(y.earned).toBeCloseTo((100_000 * 0.1 * 181) / 365, 6);
    expect(y.atEnd).toBeCloseTo((100_000 * 0.1 * 364) / 365, 6);
    expect(y.daysToEnd).toBe(183);
    expect(y.value).toBeCloseTo(100_000 + y.earned, 6);
  });
  it("plazo fijo: no rinde más allá del vencimiento ni antes del inicio", () => {
    expect(c.yieldOf(term, ms, "2027-06-01").earned).toBeCloseTo(c.yieldOf(term, ms, "2026-12-31").earned, 6);
    expect(c.yieldOf(term, ms, "2027-06-01").daysToEnd).toBeLessThan(0);
    expect(c.yieldOf(term, ms, "2025-06-01").earned).toBe(0);
  });
  it("inversión compuesta (sin el dato o marcada): capitaliza cada día", () => {
    for (const inv of [acc({ kind: "INVEST", rate: 8, startDate: "2025-12-07" }), acc({ kind: "INVEST", rate: 8, startDate: "2025-12-07", compound: true })]) {
      expect(c.yieldOf(inv, ms, "2026-12-07").earned).toBeCloseTo(100_000 * (Math.pow(1 + 0.08 / 365, 365) - 1), 6);
      expect(c.yieldOf(inv, ms, "2026-06-07").earned).toBeCloseTo(100_000 * (Math.pow(1 + 0.08 / 365, 182) - 1), 6);
    }
  });
  it("inversión con interés simple", () => {
    const inv = acc({ kind: "INVEST", rate: 8, startDate: "2025-12-07", compound: false });
    expect(c.yieldOf(inv, ms, "2026-12-07").earned).toBeCloseTo(8000, 6);
    expect(c.yieldOf(inv, ms, "2026-06-07").earned).toBeCloseTo((100_000 * 0.08 * 182) / 365, 6);
  });
  it("compuesta rinde más que simple", () => {
    const base = { kind: "INVEST" as const, rate: 8, startDate: "2025-12-07" };
    expect(c.yieldOf(acc({ ...base, compound: true }), ms, "2026-06-07").earned).toBeGreaterThan(c.yieldOf(acc({ ...base, compound: false }), ms, "2026-06-07").earned);
  });
  it("caja de ahorro no rinde", () => expect(c.yieldOf(acc({ rate: 50 }), ms, "2026-12-07").earned).toBe(0));
});

describe("totales y metas", () => {
  const snap: Snapshot = {
    accounts: [acc(), acc({ id: "b", currency: "USD" }), acc({ id: "x", deleted: true })],
    movements: [mv(40_000, 1), mv(500, 2, { accountId: "b" }), mv(9999, 3, { accountId: "x" })],
    goals: [],
    settings: [],
  };
  it("convierte todo a cada moneda", () => {
    expect(c.total(snap, "UYU", 40, "2026-12-07")).toBe(60_000);
    expect(c.total(snap, "USD", 40, "2026-12-07")).toBe(1500);
    expect(c.total(snap, "USD", 40, "2026-12-07", "b")).toBe(500);
  });
  it("meta: falta, % y cuotas por mes y semana", () => {
    const g = c.goal(goal({ target: 2000, deadline: "2027-12-07" }), snap, 40, "2026-12-07");
    expect(g.saved).toBe(1500);
    expect(g.remaining).toBe(500);
    expect(g.progress).toBe(0.75);
    expect(g.daysLeft).toBe(365);
    expect(g.perMonth).toBeCloseTo(500 / (365 / c.DAYS_PER_MONTH), 6);
    expect(g.perWeek).toBeCloseTo(500 / (365 / 7), 6);
    expect(g.reached || g.overdue).toBe(false);
  });
  it("meta con menos de un mes pide todo lo que falta; vencida y cumplida", () => {
    const soon = c.goal(goal({ target: 2000, deadline: "2026-12-10" }), snap, 40, "2026-12-07");
    expect(soon.perMonth).toBe(500);
    expect(soon.perWeek).toBe(500);
    expect(c.goal(goal({ target: 2000, deadline: "2026-12-01" }), snap, 40, "2026-12-07").overdue).toBe(true);
    const done = c.goal(goal({ target: 1000 }), snap, 40, "2026-12-07");
    expect(done.reached).toBe(true);
    expect(done.progress).toBe(1);
  });
  it("meta de una sola cuenta en pesos", () => {
    const g = c.goal(goal({ target: 80_000, currency: "UYU", accountId: "a" }), snap, 40, "2026-12-07");
    expect(g.saved).toBe(40_000);
    expect(g.progress).toBe(0.5);
  });
});

describe("formato uruguayo", () => {
  it("plata", () => {
    expect(c.money(1234.5, "UYU")).toBe("$ 1.234,50");
    expect(c.money(1000, "USD")).toBe("US$ 1.000");
    expect(c.money(-1234567.891, "UYU")).toBe("-$ 1.234.567,89");
    expect(c.money(0, "UYU")).toBe("$ 0");
    expect(c.signedMoney(50, "USD")).toBe("+US$ 50");
  });
  it("porcentaje", () => {
    expect(c.percent(10)).toBe("+10,0 %");
    expect(c.percent(-4.545)).toBe("-4,5 %");
  });
  it("lee montos escritos de cualquier forma", () => {
    expect(c.parseAmount("1.234,5")).toBe(1234.5);
    expect(c.parseAmount("1,234.5")).toBe(1234.5);
    expect(c.parseAmount("1234,5")).toBe(1234.5);
    expect(c.parseAmount("1234.5")).toBe(1234.5);
    expect(c.parseAmount("1.234")).toBe(1234);
    expect(c.parseAmount("1.234.567")).toBe(1234567);
    expect(c.parseAmount("1,234,567")).toBe(1234567);
    expect(c.parseAmount("$ 500")).toBe(500);
    expect(c.parseAmount("-250,5")).toBe(-250.5);
    expect(c.parseAmount("")).toBeNull();
    expect(c.parseAmount("abc")).toBeNull();
    expect(c.parseAmount("1.2.3")).toBeNull();
  });
  it("tiempo que falta", () => {
    expect(c.timeLeft(-1)).toBe("vencida hace 1 día");
    expect(c.timeLeft(0)).toBe("vence hoy");
    expect(c.timeLeft(12)).toBe("12 días");
    expect(c.timeLeft(365)).toBe("11 meses y 4 semanas"); // igual que el celular
    expect(c.timeLeft(366)).toBe("12 meses");
    expect(c.timeLeft(52)).toBe("1 mes y 3 semanas");
  });
  it("fecha y URI enmascarada", () => {
    expect(c.dateLabel("2027-06-30")).toBe("30/06/2027");
    expect(c.maskUri("mongodb+srv://<usuario>:p@ss@<cluster>.ejemplo.net/ahorros?w=majority")).toBe("mongodb+srv://<usuario>:••••••@<cluster>.ejemplo.net/ahorros?w=majority");
    expect(c.maskUri("mongodb://h:27017/x")).toBe("mongodb://h:27017/x");
  });
});

// Los mismos casos que CalcTest.kt del celular (0.6.1).
describe("correcciones, fondo de emergencia y reparto", () => {
  const T = "2026-12-08";
  const a1 = acc({ id: "a", createdAt: 0, updatedAt: 0 });
  const snapOf = (movements: Movement[], goals: Goal[] = []): Snapshot => ({ accounts: [a1], movements, goals, settings: [] });

  it("una corrección no es el último movimiento ni lleva %", () => {
    const ms = [mv(100, 1, { id: "1" }), mv(50, 2, { id: "2" }), mv(-20, 3, { id: "3", kind: "SET" })];
    expect(c.lastChange("a", ms)!.movement.id).toBe("2");
    expect(c.balance("a", ms)).toBeCloseTo(130, 9);
    expect(c.history("a", ms)[0].pct).toBeNull();
  });

  it("una meta con % recibe su parte después del fondo", () => {
    const s = snapOf([mv(1000, 1, { id: "1" })], [goal({ id: "g", target: 1000, currency: "UYU", deadline: "2030-01-01", percent: 25 })]);
    expect(c.emergency(s, "UYU", 40, T, 20)).toBeCloseTo(200, 6);
    expect(c.goal(s.goals[0], s, 40, T, 20).saved).toBeCloseTo(800, 6);
    expect(c.assignedPercent(s.goals)).toBeCloseTo(25, 9);
  });

  it("un retiro del fondo baja solo el fondo, y el próximo ingreso lo repone primero", () => {
    const dep = mv(1000, 1, { id: "1" });
    const fromFund = mv(-100, 2, { id: "2", fromEmergency: true });
    const s1 = snapOf([dep, fromFund]);
    expect(c.emergency(s1, "UYU", 40, T, 20)).toBeCloseTo(100, 9);
    expect(c.available(s1, "UYU", 40, T, 20)).toBeCloseTo(800, 9);
    expect(c.emergencyMissing(s1, "UYU", 40, T, 20)).toBeCloseTo(80, 9); // objetivo: 20 % de 900
    const s2 = snapOf([dep, fromFund, mv(100, 3, { id: "3" })]);
    expect(c.emergency(s2, "UYU", 40, T, 20)).toBeCloseTo(200, 9);
    expect(c.emergencyMissing(s2, "UYU", 40, T, 20)).toBeCloseTo(0, 9);
  });

  it("un retiro general baja todo en proporción", () => {
    const s = snapOf([mv(1000, 1, { id: "1" }), mv(-100, 2, { id: "2" })]);
    expect(c.emergency(s, "UYU", 40, T, 20)).toBeCloseTo(180, 9);
    expect(c.available(s, "UYU", 40, T, 20)).toBeCloseTo(720, 9);
  });

  it("la cuota de la meta va antes que completar el fondo por encima del piso", () => {
    const jan = new Date(2026, 0, 1).getTime();
    const s = snapOf([mv(1000, jan, { id: "1" })], [goal({ id: "g", name: "Auto", target: 12000, currency: "UYU", deadline: "2027-01-01", order: 1, percent: 100 })]);
    // Objetivo del fondo 200, piso 100: el ingreso pone 100 en el fondo y el resto en la cuota de la meta (~1.000/mes).
    const r = c.allocate(s, 40, 20, 50);
    expect(r.fund).toBeCloseTo(100, 6);
    expect(r.goals.g).toBeCloseTo(900, 6);
    expect(r.splits["1"].toGoals).toBeCloseTo(900, 6);
    expect(r.splits["1"].toFund).toBeCloseTo(100, 6);
  });

  it("con fecha, los intereses también se reparten: fondo + metas = total", () => {
    const jan = new Date(2026, 0, 1).getTime();
    const g = goal({ id: "g", name: "Auto", target: 12000, currency: "UYU", deadline: "2027-01-01", order: 1, percent: 100 });
    // Una corrección hacia arriba (no es ingreso) hace de interés: antes quedaba sin repartir.
    const s = snapOf([mv(1000, jan, { id: "1" }), mv(500, jan + 1, { id: "2", kind: "SET" })], [g]);
    const r = c.allocate(s, 40, 20, 50, T);
    expect(r.fund + r.goals.g).toBeCloseTo(c.total(s, "UYU", 40, T), 6);
    expect(r.fund).toBeCloseTo(300, 6); // el fondo llega a su 20 % del total (1.500)
    expect(c.goal(g, s, 40, T, 20).saved).toBeCloseTo(1200, 6);
  });

  it("prioridad y orden: sin número van al final", () => {
    const gs = [goal({ id: "x", deadline: "2027-01-01" }), goal({ id: "y", order: 2 }), goal({ id: "z", order: 1 })];
    expect(c.byPriority(gs).map((g) => g.id)).toEqual(["z", "y", "x"]);
    const as = [acc({ id: "p", createdAt: 1 }), acc({ id: "q", createdAt: 2, order: 0 })];
    expect(c.byOrder(as).map((a) => a.id)).toEqual(["q", "p"]);
  });
});

describe("vencimientos, transferencias y bancos", () => {
  const T = "2026-12-08";
  const jan = new Date(2026, 0, 1).getTime();
  const g = goal({ id: "g", name: "Auto", target: 12000, currency: "UYU", deadline: "2027-01-01", order: 1, percent: 100 });
  const a1 = acc({ id: "a1", createdAt: 0 });
  const a2 = acc({ id: "a2", createdAt: 1, bank: "Itaú" });
  const snap = (movements: Movement[], accounts: Account[] = [a1, a2]): Snapshot => ({ accounts, movements, goals: [g], settings: [] });

  it("una transferencia no cambia el reparto", () => {
    const base = [mv(1000, jan, { id: "1", accountId: "a1" })];
    const r0 = c.allocate(snap(base), 40, 20, 50, T);
    const moved = [...base, mv(-400, jan + 5, { id: "2", accountId: "a1", transferId: "t" }), mv(400, jan + 5, { id: "3", accountId: "a2", transferId: "t" })];
    const r1 = c.allocate(snap(moved), 40, 20, 50, T);
    expect(r1.fund).toBeCloseTo(r0.fund, 6);
    expect(r1.goals.g).toBeCloseTo(r0.goals.g, 6);
  });

  it("una transferencia sin su otro lado se ignora sin romper", () => {
    const ms = [mv(1000, jan, { id: "1", accountId: "a1" }), mv(-400, jan + 5, { id: "2", accountId: "a1", transferId: "t" })];
    const r = c.allocate(snap(ms), 40, 20, 50, T);
    expect(r.fund + r.goals.g).toBeCloseTo(c.total(snap(ms), "UYU", 40, T), 6);
  });

  it("una cuenta cerrada no rinde", () => {
    const term = acc({ id: "t", kind: "TERM", rate: 10, startDate: "2026-01-01", endDate: "2026-12-31", closedAt: 5 });
    const y = c.yieldOf(term, [mv(100_000, 1, { accountId: "t" })], "2026-07-01");
    expect(y.earned).toBe(0);
    expect(y.atEnd).toBeNull();
    expect(y.daysToEnd).toBeNull();
    expect(c.isClosed(term)).toBe(true);
    expect(c.isClosed(acc())).toBe(false);
  });

  it("«Último» cuenta las transferencias (la caja que recibe el cierre no queda «sin movimientos»)", () => {
    const ms = [mv(500, 1, { id: "1", accountId: "a1" }), mv(-100, 2, { id: "2", accountId: "a1", transferId: "t" })];
    expect(c.lastChange("a1", ms)!.movement.id).toBe("2");
  });

  it("plazos vencidos: solo vivos, sin cerrar, con fecha ≤ hoy y con plata", () => {
    const t = (id: string, o: Partial<Account> = {}) => acc({ id, kind: "TERM", rate: 5, startDate: "2026-06-01", endDate: T, ...o });
    const accounts = [t("hoy"), t("sinFecha", { endDate: null }), t("vacio"), t("cerrado", { closedAt: 1 }), t("borrado", { deleted: true }), t("manana", { endDate: "2026-12-09" }), acc({ id: "caja" })];
    const ms = accounts.filter((a) => a.id !== "vacio").map((a) => mv(1000, 1, { id: `m-${a.id}`, accountId: a.id }));
    expect(c.expiredTerms({ accounts, movements: ms, goals: [], settings: [] }, T).map((a) => a.id)).toEqual(["hoy"]);
  });

  it("bancos: mismo nombre sin mayúsculas ni espacios de más, en orden de aparición", () => {
    expect(c.bankKey("  BROU ")).toBe(c.bankKey("brou"));
    expect(c.bankKey("Banco   Itaú")).toBe("banco itaú");
    const list = [acc({ id: "1", bank: "BROU" }), acc({ id: "2", bank: "Itaú" }), acc({ id: "3", bank: "brou " })];
    const gs = c.groupByBank(list);
    expect(gs.map((x) => x.bank)).toEqual(["BROU", "Itaú"]);
    expect(gs[0].accounts.map((a) => a.id)).toEqual(["1", "3"]);
  });

  it("extender: arranca al vencer, con el mismo plazo y el interés del plazo", () => {
    const term = acc({ id: "t", kind: "TERM", rate: 10, startDate: "2026-01-01", endDate: "2026-07-01" });
    const p = c.extendPlan(term, [mv(100_000, 1, { accountId: "t" })], T);
    expect(p.start).toBe("2026-07-01");
    expect(p.days).toBe(181);
    expect(p.end).toBe("2026-12-29");
    expect(p.interest).toBeCloseTo((100_000 * 0.1 * 181) / 365, 6);
  });

  it("cerrar: la caja del mismo banco y moneda; si no, otras de la misma moneda", () => {
    const term = acc({ id: "t", bank: "Itaú", currency: "USD", kind: "TERM" });
    const cajaUyuItau = acc({ id: "c1", bank: "Itaú", currency: "UYU" });
    const cajaUsdBrou = acc({ id: "c2", bank: "BROU", currency: "USD" });
    const s1: Snapshot = { accounts: [term, cajaUyuItau, cajaUsdBrou], movements: [], goals: [], settings: [] };
    const r1 = c.closeTargets(s1, term);
    expect(r1.preferred).toBeNull();
    expect(r1.options.map((a) => a.id)).toEqual(["c2"]);
    const cajaUsdItau = acc({ id: "c3", bank: " itaú", currency: "USD", createdAt: Date.parse("2026-02-01T12:00:00") });
    const r2 = c.closeTargets({ ...s1, accounts: [...s1.accounts, cajaUsdItau, acc({ id: "x", currency: "USD", closedAt: 1 })] }, term);
    expect(r2.preferred?.id).toBe("c3");
    expect(r2.options.map((a) => a.id)).toEqual(["c2", "c3"]);
  });

  it("cerrar: no ofrece plazos fijos ni inversiones (rendirían interés con fecha atrasada)", () => {
    const term = acc({ id: "t", bank: "Itaú", kind: "TERM" });
    const otroPf = acc({ id: "p", bank: "Itaú", kind: "TERM" });
    const inv = acc({ id: "i", bank: "Itaú", kind: "INVEST" });
    const caja = acc({ id: "c", bank: "BROU" });
    const r = c.closeTargets({ accounts: [term, otroPf, inv, caja], movements: [], goals: [], settings: [] }, term);
    expect(r.options.map((a) => a.id)).toEqual(["c"]);
  });

  it("solo se resuelve un plazo que sigue vencido igual que cuando se abrió el diálogo", () => {
    const term = acc({ id: "t", kind: "TERM", rate: 10, startDate: "2026-01-01", endDate: "2026-07-01" });
    const ms = [mv(100_000, 1, { accountId: "t" })];
    const snap = (a: Account, m = ms): Snapshot => ({ accounts: [a], movements: m, goals: [], settings: [] });
    expect(c.canResolve(snap(term), "t", "2026-07-01", T)).toBe(true);
    expect(c.canResolve(snap({ ...term, closedAt: 5 }), "t", "2026-07-01", T)).toBe(false);
    expect(c.canResolve(snap({ ...term, startDate: "2026-07-01", endDate: "2027-01-01" }), "t", "2026-07-01", T)).toBe(false);
    expect(c.canResolve(snap(term, []), "t", "2026-07-01", T)).toBe(false);
    expect(c.canResolve(snap({ ...term, deleted: true }), "t", "2026-07-01", T)).toBe(false);
    expect(c.canResolve(snap(term), "otro", "2026-07-01", T)).toBe(false);
  });

  it("al cerrar, las metas atadas al plazo pasan a la cuenta destino", () => {
    const goals = [goal({ id: "g1", accountId: "t" }), goal({ id: "g2", accountId: "x" }), goal({ id: "g3", accountId: "t", deleted: true })];
    const moved = c.retargetGoals(goals, "t", "caja");
    expect(moved.map((g) => [g.id, g.accountId])).toEqual([["g1", "caja"]]);
  });

  it("extender tarde: el vencimiento propuesto cae después de hoy (se suman plazos enteros)", () => {
    const term = acc({ id: "t", kind: "TERM", rate: 10, startDate: "2026-01-01", endDate: "2026-01-31" });
    const p = c.extendPlan(term, [mv(1000, 1, { accountId: "t" })], "2026-04-15");
    expect(p.start).toBe("2026-01-31");
    expect(p.days).toBe(30);
    expect(p.end).toBe("2026-05-01");
    expect(c.extendPlan(term, [], "2026-05-01").end).toBe("2026-05-31");
  });

  it("extender sin fecha de inicio: el plazo se cuenta desde que se creó la cuenta", () => {
    const term = acc({ id: "t", kind: "TERM", rate: 10, startDate: null, endDate: "2026-07-01" });
    expect(c.extendPlan(term, [], T).days).toBe(181);
  });

  it("los movimientos de una transferencia o de una cuenta cerrada no se editan", () => {
    expect(c.canEditMovement(mv(1, 1), acc())).toBe(true);
    expect(c.canEditMovement(mv(1, 1, { transferId: "x" }), acc())).toBe(false);
    expect(c.canEditMovement(mv(1, 1), acc({ closedAt: 5 }))).toBe(false);
  });

  it("ordenar por bancos: mover dentro de una lista y guardar banco por banco", () => {
    expect(c.moveIn(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(c.moveIn(["a", "b"], 0, 5)).toEqual(["a", "b"]);
    const accs = [acc({ id: "1", bank: "BROU" }), acc({ id: "2", bank: "Itaú" }), acc({ id: "3", bank: "brou " }), acc({ id: "4", bank: "Itaú" })];
    const chosen = [["4", "2"], ["3", "1"]]; // Itaú primero; en BROU, la 3 antes que la 1
    const flat = c.flatOrder(chosen);
    expect(flat).toEqual(["4", "2", "3", "1"]);
    const reordered = accs.map((a) => ({ ...a, order: flat.indexOf(a.id) }));
    expect(c.groupByBank(c.byOrder(reordered)).map((g) => g.accounts.map((a) => a.id))).toEqual(chosen);
  });

  describe("lo que se graba al resolver un plazo (todo junto)", () => {
    const term = acc({ id: "t", bank: "Itaú ", kind: "TERM", rate: 10, startDate: "2026-01-01", endDate: "2026-07-01" });
    const caja = acc({ id: "c", bank: "BROU" });
    const base: Snapshot = { accounts: [term, caja], movements: [mv(100_000, 1, { accountId: "t" })], goals: [goal({ id: "g1", accountId: "t" })], settings: [] };
    const ids = () => { let i = 0; return () => `n${++i}`; };
    const interest = Math.round(((100_000 * 0.1 * 181) / 365) * 100) / 100;

    it("extender: el interés como corrección y las fechas nuevas", () => {
      const r = c.resolveWrites(base, "t", "2026-07-01", T, { type: "extend", rate: 12, end: "2027-01-01" }, ids(), 99);
      if (!("writes" in r)) throw new Error(r.error);
      expect(r.writes.map((w) => w.coll)).toEqual(["movimientos", "cuentas"]);
      expect(r.writes[0].item).toMatchObject({ id: "n1", accountId: "t", kind: "SET", amount: interest, note: "Interés del plazo fijo (venció el 01/07/2026)" });
      expect(r.writes[1].item).toMatchObject({ id: "t", startDate: "2026-07-01", endDate: "2027-01-01", rate: 12, updatedAt: 99 });
    });

    it("cerrar a una caja: interés, transferencia de ida y vuelta, metas y cerrada", () => {
      const r = c.resolveWrites(base, "t", "2026-07-01", T, { type: "close", target: "c" }, ids(), 99);
      if (!("writes" in r)) throw new Error(r.error);
      const [set, out, inn, g, t] = r.writes.map((w) => w.item as any);
      expect(r.writes.map((w) => w.coll)).toEqual(["movimientos", "movimientos", "movimientos", "metas", "cuentas"]);
      expect(set).toMatchObject({ kind: "SET", amount: interest });
      expect(out).toMatchObject({ accountId: "t", kind: "OUT", amount: -(100_000 + interest), note: "Cierre del plazo fijo Itaú", transferId: "n2" });
      expect(inn).toMatchObject({ accountId: "c", kind: "IN", amount: 100_000 + interest, note: "Desde el plazo fijo Itaú", transferId: "n2" });
      expect(g).toMatchObject({ id: "g1", accountId: "c", updatedAt: 99 });
      expect(t).toMatchObject({ id: "t", closedAt: 99 });
    });

    it("cerrar a una caja nueva: la caja va primero, en el mismo banco y moneda", () => {
      const r = c.resolveWrites(base, "t", "2026-07-01", T, { type: "close", target: "new" }, ids(), 99);
      if (!("writes" in r)) throw new Error(r.error);
      expect(r.writes[0]).toMatchObject({ coll: "cuentas", item: { id: "n1", bank: "Itaú", currency: "UYU", kind: "SAVINGS", createdAt: 99 } });
      expect(r.writes.find((w) => w.coll === "movimientos" && (w.item as Movement).kind === "IN")?.item).toMatchObject({ accountId: "n1" });
    });

    it("no graba nada si ya se resolvió o si el destino no sirve", () => {
      expect(c.resolveWrites(base, "t", "2026-01-01", T, { type: "close", target: "c" }, ids(), 99)).toEqual({ error: "resolved" });
      expect(c.resolveWrites(base, "t", "2026-07-01", T, { type: "close", target: "t" }, ids(), 99)).toEqual({ error: "target" });
    });
  });
});

describe("inicio del ahorro", () => {
  it("timeSince cuenta desde la fecha hasta hoy", () => {
    expect(c.timeSince("2026-05-21", "2026-05-21")).toBe("hoy");
    expect(c.timeSince("2026-12-14", "2026-12-19")).toBe("5 días");
    expect(c.timeSince("2026-05-21", "2026-12-19")).toBe("6 meses y 4 semanas");
    expect(c.timeSince("2026-12-20", "2026-12-19")).toBeNull();
    expect(c.timeSince("", "2026-12-19")).toBeNull();
  });
  it("monthlyAverage divide el total por los meses, con al menos un mes", () => {
    expect(c.monthlyAverage(1000, "2026-12-10", "2026-12-19")).toBeNull();
    expect(c.monthlyAverage(1000, null, "2026-12-19")).toBeNull();
    expect(c.monthlyAverage(6000, "2026-06-19", "2026-12-19")).toBeCloseTo(6000 / (183 / c.DAYS_PER_MONTH), 6);
  });
});

describe("reparto entre metas (Ajustes, 0.6.0)", () => {
  const today = "2026-12-24";
  const base = (mode: "NONE" | "SEQUENTIAL" | "PERCENT", goals: Goal[]): Snapshot => ({
    accounts: [acc()],
    movements: [mv(1000, 1, { id: "dep" })],
    goals,
    settings: [{ id: "app", emergencyPct: 0, floorPct: 50, goalSplit: mode, updatedAt: 1, deleted: false }],
  });
  const g = (id: string, target: number, order: number, percent?: number) =>
    goal({ id, name: id, target, currency: "UYU", deadline: "2030-01-01", order, ...(percent != null ? { percent } : {}) });

  it("sin reparto cada meta ve todo el saldo", () => {
    const s = base("NONE", [g("a", 600, 1), g("b", 300, 2)]);
    expect(c.goal(s.goals[0], s, 40, today).saved).toBeCloseTo(1000, 6);
    expect(c.goal(s.goals[1], s, 40, today).saved).toBeCloseTo(1000, 6);
  });

  it("secuencial llena por prioridad y pasa lo que sobra", () => {
    const s = base("SEQUENTIAL", [g("a", 600, 1), g("b", 300, 2), g("c", 500, 3)]);
    const [a, b, cc] = s.goals.map((x) => c.goal(x, s, 40, today));
    expect(a.saved).toBeCloseTo(600, 6);
    expect(a.reached).toBe(true);
    expect(b.saved).toBeCloseTo(300, 6);
    expect(cc.saved).toBeCloseTo(100, 6);
    expect(cc.filling).toBe(true);
    expect(a.filling).toBe(false);
  });

  it("secuencial respeta el fondo de emergencia", () => {
    const s = base("SEQUENTIAL", [g("a", 2000, 1), g("b", 300, 2)]);
    expect(c.goal(s.goals[0], s, 40, today, 20).saved).toBeCloseTo(800, 6);
    expect(c.goal(s.goals[1], s, 40, today, 20).saved).toBeCloseTo(0, 6);
  });

  it("por % reparte todo el saldo y la de mayor % recibe más", () => {
    const s = base("PERCENT", [g("a", 5000, 1, 60), g("b", 5000, 2, 40)]);
    const a = c.goal(s.goals[0], s, 40, today).saved;
    const b = c.goal(s.goals[1], s, 40, today).saved;
    expect(a + b).toBeCloseTo(1000, 6);
    expect(a).toBeGreaterThan(b);
  });

  it("las metas sin % se reparten lo que falta para 100", () => {
    expect(c.goalWeights([g("a", 1, 1, 50), g("b", 1, 2), g("c", 1, 3)])).toEqual([50, 25, 25]);
    expect(c.goalWeights([g("a", 1, 1, 0), g("b", 1, 2, 0)])).toEqual([1, 1]);
  });

  it("datos viejos sin el campo se comportan como antes", () => {
    const s: Snapshot = { ...base("NONE", [g("a", 600, 1)]), settings: [] };
    expect(c.goalSplit(s)).toBe("NONE");
    expect(c.goal(s.goals[0], s, 40, today).saved).toBeCloseTo(1000, 6);
  });
});

describe("monto en un campo", () => {
  it("conserva el signo: una devolución vuelve igual al guardar", () => {
    for (const v of [-250, -1234.5, 250, 0, 1000000]) expect(c.parseAmount(c.amountText(v))).toBe(v);
    expect(c.amountText(-1234.5)).toBe("-1.234,50");
  });
});
