// Préstamos: cuánto es cada cuota en pesos, cuántas van, cuántas quedan y cuánto cuesta en total. Todo puro (sin la
// tienda), para poder probarlo. En pesos y dólares la cuota es fija; en UI, la cuota en pesos depende de la UI del día
// que vence. La UI y el dólar de cada día vienen adentro de la app (`cotizaciones.json`, lo arma
// `scripts/cotizaciones.mjs`): la UI que todavía no se publicó se estima, y lo estimado se marca.
import { convert, isoOf } from "./calc";
import table from "./cotizaciones.json";
import { addMonths, entryOf, type EntryState, isMonth, isSettled, monthOf, monthsBetween } from "./expenses";
import type { Currency, Expense, Loan, LoanCurrency, PricePoint, Snapshot } from "./model";

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
export const addDays = (iso: string, n: number) => new Date(at(iso) + n * DAY).toISOString().slice(0, 10);
const days = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);

// ---- La UI y el dólar de cada día.

export interface Quote {
  value: number;
  estimated: boolean;
}

/** Último día con el valor oficial de la UI. */
export const UI_TO = table.ui.to;

/** Cuánto subió la UI en los últimos 12 meses de la tabla, en %. */
export function uiYearly(): number {
  const v = table.ui.values;
  return (v[v.length - 1] / v[v.length - 1 - 365] - 1) * 100;
}

/** La UI de un día. Fuera de la tabla se estima con `yearly` % por año (sin elegir: lo de los últimos 12 meses). */
export function uiAt(date: string, yearly: number | null = null): Quote {
  const { from, to, values } = table.ui;
  if (date >= from && date <= to) return { value: values[days(from, date)], estimated: false };
  const r = 1 + (yearly ?? uiYearly()) / 100;
  return date > to ? { value: values[values.length - 1] * r ** (days(to, date) / 365), estimated: true } : { value: values[0] * r ** (days(from, date) / 365), estimated: true };
}

/** El dólar de un día ya pasado; el de hoy (y para lo que viene) es `rate`. */
export function usdAt(date: string, today: string, rate: number): Quote {
  const { from, to, values } = table.usd;
  if (date === today) return { value: rate, estimated: false };
  if (date > today || date > to) return { value: rate, estimated: true };
  return date < from ? { value: values[0], estimated: true } : { value: values[days(from, date)], estimated: false };
}

// ---- Cuotas.

/** El día que vence en ese mes; si el mes no llega, el último. */
export function dueDate(month: string, day: number): string {
  const last = Number(isoOf(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).slice(8));
  return `${month}-${String(Math.min(Math.max(1, day), last)).padStart(2, "0")}`;
}

export const lastMonth = (p: Loan) => addMonths(p.first, p.count - 1);
export const monthsOf = (p: Loan) => monthsBetween(p.first, lastMonth(p));
export const loansOf = (snap: Snapshot) => (snap.loans ?? []).filter((p) => !p.deleted && isMonth(p.first) && p.count > 0);

const PREFIX = "prestamo:";
export const expenseId = (loanId: string) => PREFIX + loanId;
/** El préstamo de un gasto que en realidad es una cuota, o null. */
export const loanIdOf = (id: string) => (id.startsWith(PREFIX) ? id.slice(PREFIX.length) : null);

/** En pesos, dos decimales: es lo que cobra el banco. */
const cents = (v: number) => Math.round(v * 100) / 100;

/** Las cuotas del préstamo como un gasto más, para que Gastos las cuente. Se arma en el momento: nunca se guarda. */
export function asExpense(p: Loan, today: string): Expense {
  const months = monthsOf(p);
  const quotes = p.currency === "UI" ? months.map((m) => uiAt(dueDate(m, p.day), p.uiYearly)) : [];
  const currency: Currency = p.currency === "UI" ? "UYU" : p.currency;
  const prices: PricePoint[] = p.currency === "UI"
    ? months.map((from, i) => ({ from, amount: cents(p.installment * quotes[i].value), currency }))
    : [{ from: p.first, amount: p.installment, currency }];
  const now = monthOf(today);
  const current = prices.filter((x) => x.from <= now).at(-1) ?? prices[0];
  return {
    id: expenseId(p.id), name: `Préstamo: ${p.purpose || p.bank}`, category: "Préstamos y tarjetas", amount: current.amount, currency, approx: false,
    auto: p.auto, paidWith: p.paidWith || p.bank, day: String(p.day), freq: "MONTHLY", months: [], from: p.first, until: lastMonth(p), prices, note: p.note,
    loan: {
      id: p.id, count: p.count, estimated: months.filter((_, i) => quotes[i]?.estimated),
      settledUntil: p.alreadyPaid > 0 ? addMonths(p.first, Math.min(p.alreadyPaid, p.count) - 1) : null,
    },
    createdAt: p.createdAt, updatedAt: p.updatedAt, deleted: false,
  };
}

/** «cuota 27 de 36» (vacío si no es de un préstamo). */
export function numberIn(e: Expense, month: string): string {
  return e.loan ? `cuota ${monthsBetween(e.from, month).length} de ${e.loan.count}` : "";
}

/**
 * Los datos con las cuotas de los préstamos entre los gastos. El gasto fijo que un préstamo reemplaza cuenta solo
 * hasta el mes anterior a la primera cuota (en la copia: lo guardado no se toca).
 */
export function withLoans(snap: Snapshot, today: string): Snapshot {
  const loans = loansOf(snap);
  if (!loans.length) return snap;
  const replaced = new Map<string, string>();
  for (const p of loans) if (p.replaces) replaced.set(p.replaces, [p.first, replaced.get(p.replaces) ?? p.first].sort()[0]);
  const expenses = (snap.expenses ?? []).flatMap((e) => {
    const first = replaced.get(e.id);
    if (!first) return [e];
    const until = addMonths(first, -1);
    return e.from && e.from <= until ? [{ ...e, until: isMonth(e.until) && e.until < until ? e.until : until }] : [];
  });
  return { ...snap, expenses: [...expenses, ...loans.map((p) => asExpense(p, today))] };
}

export interface Installment {
  /** 1, 2, 3… */
  n: number;
  month: string;
  date: string;
  /** En pesos: lo que se pagó de verdad si está anotado; si no, lo que corresponde ese día. */
  pesos: number;
  /** El valor de la UI o del dólar que se usó (null en pesos, o si se anotó lo pagado). */
  quote: number | null;
  estimated: boolean;
  state: EntryState;
}

export function installments(snap: Snapshot, p: Loan, today: string, rate: number): Installment[] {
  const e = asExpense(p, today);
  return monthsOf(p).map((month, i) => {
    const date = dueDate(month, p.day);
    const x = entryOf(snap, e, month, today);
    // Una que venció y no se pagó, se va a pagar al dólar de hoy.
    const dollar = usdAt(isSettled(x.state) ? date : date < today ? today : date, today, rate);
    const base = { n: i + 1, month, date, state: x.state };
    if (x.state === "paid") return { ...base, pesos: convert(x.amount, x.currency, "UYU", dollar.value), quote: null, estimated: false };
    if (p.currency === "USD") return { ...base, pesos: p.installment * dollar.value, quote: dollar.value, estimated: dollar.estimated };
    if (p.currency === "UI") return { ...base, pesos: x.expected.amount, quote: uiAt(date, p.uiYearly).value, estimated: x.approx };
    return { ...base, pesos: p.installment, quote: null, estimated: false };
  });
}

export interface LoanSummary {
  rows: Installment[];
  paid: number;
  left: number;
  /** De las que faltan, las que ya vencieron. */
  late: number;
  /** La próxima a pagar (la más vieja sin pagar), o null si se terminó. */
  next: Installment | null;
  /** Mes de la última cuota. */
  last: string;
  paidPesos: number;
  leftPesos: number;
  totalPesos: number;
  leftEstimated: boolean;
  /** Lo que se devuelve de más, en la moneda del préstamo (null si no se sabe cuánto se pidió). */
  interest: number | null;
  /** Lo pedido y los intereses en pesos: en UI, con la UI de cuando se pidió; en dólares, al dólar de hoy. */
  principalPesos: number | null;
  interestPesos: number | null;
  /** Solo en UI: lo que se paga de más porque la UI fue subiendo (no lo cobra el banco como interés). */
  uiRise: number | null;
}

const sum = (rows: Installment[]) => rows.reduce((s, r) => s + r.pesos, 0);

export function summary(snap: Snapshot, p: Loan, today: string, rate: number): LoanSummary {
  const rows = installments(snap, p, today, rate);
  const paid = rows.filter((r) => isSettled(r.state));
  const left = rows.filter((r) => !isSettled(r.state));
  const totalPesos = sum(rows);
  const interest = p.principal === null ? null : p.installment * p.count - p.principal;
  const toPesos = p.currency === "UI" ? uiAt(`${p.taken}-15`, p.uiYearly).value : p.currency === "USD" ? rate : 1;
  const principalPesos = p.principal === null ? null : p.principal * toPesos;
  const interestPesos = interest === null ? null : interest * toPesos;
  return {
    rows, paid: paid.length, left: left.length, late: left.filter((r) => r.date < today).length, next: left[0] ?? null, last: lastMonth(p),
    paidPesos: sum(paid), leftPesos: sum(left), totalPesos, leftEstimated: left.some((r) => r.estimated),
    interest, principalPesos, interestPesos,
    uiRise: p.currency === "UI" && principalPesos !== null ? totalPesos - principalPesos - interestPesos! : null,
  };
}

// ---- Ayudas del formulario.

/** Cuántas cuotas ya vencieron. */
export function elapsed(first: string, count: number, day: number, today: string): number {
  let n = 0;
  while (n < count && dueDate(addMonths(first, n), day) <= today) n++;
  return n;
}

/** Un monto pasado a la moneda del préstamo: de pesos a UI, con la UI de mitad del mes en que se pidió. */
export const toLoanCurrency = (v: number, from: LoanCurrency, to: LoanCurrency, taken: string) =>
  from === "UYU" && to === "UI" ? v / uiAt(`${taken}-15`).value : v;
