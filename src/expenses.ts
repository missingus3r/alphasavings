// Gastos recurrentes: en qué meses toca cada uno, cuánto (con el precio que regía ese mes), si ya se pagó,
// totales por moneda y métricas. Todo puro (sin la tienda), para poder probarlo.
import { convert } from "./calc";
import type { Currency, Expense, ExpenseFreq, ExpenseLists, Payment, PricePoint, Snapshot } from "./model";

export const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Tipos de fábrica (se puede escribir otro). */
export const CATEGORIES = [
  "Servicios", "Suscripciones", "IA", "Nube y dominios", "Transporte", "Préstamos y tarjetas", "Seguros",
  "Educación", "Salud", "Vivienda", "Impuestos", "Bancos y comisiones", "Otros",
];

export const FREQ_LABEL: Record<ExpenseFreq, string> = { MONTHLY: "Mensual", EVENTUAL: "Eventual", ONCE: "Una sola vez" };

// ---- Listas de tipos y de tarjetas o cuentas.

export type ListKind = "categories" | "paidWith";
const FIELD: Record<ListKind, "category" | "paidWith"> = { categories: "category", paidWith: "paidWith" };
const uniq = (xs: string[]) => {
  const seen = new Set<string>();
  return xs.map((s) => s.trim()).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
};

export const listsDoc = (snap: Snapshot): ExpenseLists | null => (snap.expenseLists ?? []).find((l) => l.id === "listas" && !l.deleted) ?? null;

/**
 * Lo que se ofrece al cargar un gasto: la lista guardada (sin guardar todavía: los tipos de fábrica)
 * más lo que ya usa algún gasto, así nunca falta una opción que está en uso.
 */
export function listsOf(snap: Snapshot): Record<ListKind, string[]> {
  const doc = listsDoc(snap);
  const live = (snap.expenses ?? []).filter((e) => !e.deleted);
  return {
    categories: uniq([...(doc ? doc.categories : CATEGORIES), ...live.map((e) => e.category ?? "")]),
    paidWith: uniq([...(doc?.paidWith ?? []), ...live.map((e) => e.paidWith ?? "")]),
  };
}

/** Los gastos (no borrados) que usan ese tipo o esa tarjeta. */
export const usersOf = (snap: Snapshot, kind: ListKind, value: string) =>
  (snap.expenses ?? []).filter((e) => !e.deleted && (e[FIELD[kind]] ?? "").trim().toLowerCase() === value.trim().toLowerCase());

/** La lista con un elemento más (si no estaba) o uno menos. */
export function listWith(list: string[], value: string, add: boolean): string[] {
  const v = value.trim();
  return add ? uniq([...list, v]) : list.filter((x) => x.toLowerCase() !== v.toLowerCase());
}

// ---- Meses "AAAA-MM".

export const monthOf = (iso: string) => iso.slice(0, 7);
const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const ofIdx = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
export const addMonths = (m: string, n: number) => ofIdx(idx(m) + n);
export const monthNum = (m: string) => Number(m.slice(5, 7));
export const isMonth = (m: string | null | undefined): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
/** "diciembre 2026" o "dic 2026". */
export const monthLabel = (m: string, short = false) => `${(short ? MONTHS_SHORT : MONTHS)[monthNum(m) - 1]} ${m.slice(0, 4)}`;
/** Los meses de `from` a `to`, incluidos. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let i = idx(from); i <= idx(to); i++) out.push(ofIdx(i));
  return out;
}

/** El día en que se cobra, del texto del día: "10" → 10, "18-20" → 20 (el último). Sin número, null. */
export function dueDay(day: string | null | undefined): number | null {
  const ns = (day ?? "").match(/\d+/g)?.map(Number).filter((n) => n >= 1 && n <= 31) ?? [];
  return ns.length ? ns[ns.length - 1] : null;
}

// ---- Precios.

/** Los precios, del más viejo al más nuevo (sin historial: el monto actual desde siempre). */
export function pricesOf(e: Expense): PricePoint[] {
  const ps = (e.prices ?? []).filter((p) => isMonth(p.from)).slice().sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  return ps.length ? ps : [{ from: e.from, amount: e.amount, currency: e.currency }];
}

/** El precio que regía en el mes. */
export function priceAt(e: Expense, month: string): PricePoint {
  const ps = pricesOf(e);
  let p = ps[0];
  for (const x of ps) if (x.from <= month) p = x;
  return p;
}

/** Historial con un precio nuevo que rige desde `from` (lo de antes queda igual). */
export function withPrice(e: Expense, amount: number, currency: Currency, from: string): PricePoint[] {
  const before = pricesOf(e).filter((p) => p.from < from);
  return before.length ? [...before, { from, amount, currency }] : [{ from: e.from && e.from < from ? e.from : from, amount, currency }];
}

/**
 * El historial al guardar un gasto editado. El de una sola vez tiene un solo precio, el del mes de la compra; en los
 * demás, si cambió el monto o la moneda, el nuevo rige desde `priceFrom`.
 */
export function savedPrices(old: Expense, f: Pick<Expense, "amount" | "currency" | "freq" | "from">, priceFrom: string): PricePoint[] {
  if (f.freq === "ONCE") return [{ from: f.from, amount: f.amount, currency: f.currency }];
  if (old.amount === f.amount && old.currency === f.currency) return (old.prices ?? []).map((p) => ({ ...p }));
  return withPrice({ ...old, from: f.from }, f.amount, f.currency, priceFrom);
}

// ---- En qué meses toca.

export function applies(e: Expense, month: string): boolean {
  if (e.deleted) return false;
  if (isMonth(e.from) && month < e.from) return false;
  if (isMonth(e.until) && month > e.until) return false;
  const months = e.months ?? [];
  switch (e.freq) {
    case "ONCE":
      return month === e.from;
    case "EVENTUAL":
      return months.includes(monthNum(month));
    default:
      return months.length === 0 || months.includes(monthNum(month));
  }
}

/** «Todos los meses», «ene, abr, jul, oct», «Una vez: marzo 2027»… */
export function freqLabel(e: Expense): string {
  const months = [...(e.months ?? [])].sort((a, b) => a - b);
  const names = months.map((m) => MONTHS_SHORT[m - 1]).join(", ");
  if (e.freq === "ONCE") return `Una vez, ${isMonth(e.from) ? monthLabel(e.from) : "sin mes"}`;
  if (e.freq === "EVENTUAL") return months.length === 1 ? `Una vez al año, en ${MONTHS[months[0] - 1]}` : months.length ? `Eventual: ${names}` : "Eventual, sin meses";
  return months.length === 0 || months.length === 12 ? "Todos los meses" : `Mensual: ${names}`;
}

/** Cuántas veces se paga en un año (para pasarlo a «por mes»). */
export const timesPerYear = (e: Expense) => (e.freq === "ONCE" ? 0 : e.freq === "MONTHLY" && !(e.months ?? []).length ? 12 : (e.months ?? []).length);

/** Un movimiento viejo de las tarjetas: cuenta en su mes, pero no es algo que se pague siempre (no va en «Todos los gastos»). */
export const fromCards = (e: Expense) => e.source === "tarjetas";
/** «Compra» (histórico de las tarjetas), «Automático» o «Manual». */
export const howOf = (e: Expense) => (fromCards(e) ? "Compra" : e.auto ? "Automático" : "Manual");

/** Dado de baja: tenía fin y ya pasó. */
export const isEnded = (e: Expense, month: string) => isMonth(e.until) && e.until < month;

// ---- Cada gasto en un mes.

export const paymentId = (expenseId: string, month: string) => `${expenseId}:${month}`;

export function paymentOf(snap: Snapshot, expenseId: string, month: string): Payment | null {
  return (snap.payments ?? []).find((p) => p.id === paymentId(expenseId, month) && !p.deleted) ?? null;
}

/**
 * paid: marcado como pagado (con el monto real). auto: débito automático que ya se cobró (o se supone).
 * due: manual de este mes, sin pagar. late: manual sin pagar y ya pasó el día (o el mes).
 * upcoming: todavía no toca. skipped: no se pagó ese mes (no cuenta).
 */
export type EntryState = "paid" | "auto" | "due" | "late" | "upcoming" | "skipped";

export interface Entry {
  expense: Expense;
  month: string;
  /** Lo que cuenta: lo pagado o, si no hay registro, lo previsto. */
  amount: number;
  currency: Currency;
  /** El precio previsto ese mes. */
  expected: PricePoint;
  state: EntryState;
  payment: Payment | null;
  /** El monto es aproximado (el gasto lo dice, o es una cuota con la UI estimada) y todavía no se anotó el real. */
  approx: boolean;
}

export const isSettled = (s: EntryState) => s === "paid" || s === "auto";

export function entryOf(snap: Snapshot, e: Expense, month: string, today: string): Entry {
  const expected = priceAt(e, month);
  const payment = paymentOf(snap, e.id, month);
  const base = { expense: e, month, expected, payment, approx: payment?.status !== "PAID" && (e.approx || !!e.loan?.estimated.includes(month)) };
  if (payment?.status === "PAID") return { ...base, amount: payment.amount, currency: payment.currency, state: "paid" };
  if (payment?.status === "SKIPPED") return { ...base, amount: 0, currency: expected.currency, state: "skipped" };
  const cur = monthOf(today);
  const day = Number(today.slice(8, 10));
  if (e.loan?.settledUntil && month <= e.loan.settledUntil) return { ...base, amount: expected.amount, currency: expected.currency, state: "auto" };
  const d = dueDay(e.day);
  // El 31 en un mes de 30 días es el último día.
  const due = d === null ? null : Math.min(d, new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate());
  let state: EntryState;
  if (month < cur) state = e.auto ? "auto" : "late";
  else if (month > cur) state = "upcoming";
  else if (e.auto) state = due === null || due <= day ? "auto" : "upcoming";
  else state = due !== null && due < day ? "late" : "due";
  return { ...base, amount: expected.amount, currency: expected.currency, state };
}

const byDay = (a: Entry, b: Entry) => (dueDay(a.expense.day) ?? 99) - (dueDay(b.expense.day) ?? 99) || a.expense.name.localeCompare(b.expense.name, "es");

/** Los gastos que tocan en el mes, por día. */
export function entries(snap: Snapshot, month: string, today: string): Entry[] {
  return (snap.expenses ?? []).filter((e) => applies(e, month)).map((e) => entryOf(snap, e, month, today)).sort(byDay);
}

export function entriesBetween(snap: Snapshot, from: string, to: string, today: string): Entry[] {
  return monthsBetween(from, to).flatMap((m) => entries(snap, m, today));
}

// ---- Totales.

export interface Totals {
  /** Lo que está en pesos y lo que está en dólares, cada uno en su moneda. */
  uyu: number;
  usd: number;
  /** Todo pasado a pesos y todo pasado a dólares. */
  inUYU: number;
  inUSD: number;
  /** En pesos: lo ya pagado (o cobrado) y lo que falta. */
  paid: number;
  pending: number;
  /** En pesos: lo manual que ya se tendría que haber pagado (parte de `pending`). */
  late: number;
  count: number;
}

export function totals(list: Entry[], rate: number): Totals {
  const t: Totals = { uyu: 0, usd: 0, inUYU: 0, inUSD: 0, paid: 0, pending: 0, late: 0, count: 0 };
  for (const x of list) {
    if (x.state === "skipped") continue;
    if (x.currency === "USD") t.usd += x.amount;
    else t.uyu += x.amount;
    const pesos = convert(x.amount, x.currency, "UYU", rate);
    if (isSettled(x.state)) t.paid += pesos;
    else t.pending += pesos;
    if (x.state === "late") t.late += pesos;
    t.count++;
  }
  t.inUYU = t.uyu + convert(t.usd, "USD", "UYU", rate);
  t.inUSD = t.usd + convert(t.uyu, "UYU", "USD", rate);
  return t;
}

/** El primer mes con gastos (para el histórico). */
export function firstMonth(snap: Snapshot): string | null {
  const ms = (snap.expenses ?? []).filter((e) => !e.deleted && isMonth(e.from)).map((e) => e.from).sort();
  return ms[0] ?? null;
}

export interface MonthRow {
  month: string;
  totals: Totals;
}

export function history(snap: Snapshot, from: string, to: string, today: string, rate: number): MonthRow[] {
  return monthsBetween(from, to).map((month) => ({ month, totals: totals(entries(snap, month, today), rate) }));
}

export interface Share {
  key: string;
  /** En pesos. */
  value: number;
  count: number;
  /** 0-1. */
  share: number;
}

/** Suma en pesos agrupada (por tipo, por tarjeta…), de mayor a menor. */
export function groupBy(list: Entry[], key: (x: Entry) => string, rate: number): Share[] {
  const m = new Map<string, { value: number; ids: Set<string> }>();
  for (const x of list) {
    if (x.state === "skipped") continue;
    const k = key(x);
    const g = m.get(k) ?? { value: 0, ids: new Set<string>() };
    g.value += convert(x.amount, x.currency, "UYU", rate);
    g.ids.add(x.expense.id);
    m.set(k, g);
  }
  const sum = [...m.values()].reduce((s, g) => s + g.value, 0);
  return [...m.entries()]
    .map(([k, g]) => ({ key: k, value: g.value, count: g.ids.size, share: sum > 0 ? g.value / sum : 0 }))
    .sort((a, b) => b.value - a.value || a.key.localeCompare(b.key, "es"));
}

export const categoryOf = (e: Expense) => e.category?.trim() || "Sin tipo";
export const paidWithOf = (e: Expense) => e.paidWith?.trim() || "Sin definir";

/**
 * Lugar fijo de cada tipo en la paleta (los 7 que más pesan en un año, el resto va a «Otros»).
 * Depende de los gastos y no del mes que se mira: así un tipo no cambia de color al moverse.
 * El histórico de las tarjetas son varios años: cuenta por su promedio de un año.
 */
export function categorySlots(snap: Snapshot, rate: number, slots = 7): Map<string, number> {
  const year = new Map<string, number>();
  const old = new Set((snap.expenses ?? []).filter((e) => !e.deleted && fromCards(e)).map((e) => e.from)).size;
  for (const e of snap.expenses ?? []) {
    if (e.deleted) continue;
    const per = fromCards(e) ? 12 / Math.max(12, old) : e.freq === "ONCE" ? 1 : timesPerYear(e);
    year.set(categoryOf(e), (year.get(categoryOf(e)) ?? 0) + convert(e.amount, e.currency, "UYU", rate) * per);
  }
  const order = [...year.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([k]) => k);
  return new Map(order.slice(0, slots).map((k, i) => [k, i]));
}

/** Lo que pesa cada gasto en el período, en pesos, de mayor a menor. */
export function topExpenses(list: Entry[], rate: number, n = 5): { expense: Expense; value: number }[] {
  const m = new Map<string, { expense: Expense; value: number }>();
  for (const x of list) {
    if (x.state === "skipped") continue;
    const g = m.get(x.expense.id) ?? { expense: x.expense, value: 0 };
    g.value += convert(x.amount, x.currency, "UYU", rate);
    m.set(x.expense.id, g);
  }
  return [...m.values()].sort((a, b) => b.value - a.value).slice(0, n);
}
