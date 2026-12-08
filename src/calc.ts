// Cuentas puras, iguales a Calc.kt del celular: todo lo que muestra la app sale de acá.
import type { Account, Currency, Goal, Movement, Snapshot } from "./model";
import { SYMBOL } from "./model";

export const DAYS_PER_MONTH = 365.25 / 12;
const DAY = 86_400_000;

export interface Change {
  movement: Movement;
  before: number;
  /** % sobre el saldo anterior; null si antes había 0. */
  pct: number | null;
}

function live(ms: Movement[], accountId: string): Movement[] {
  return ms.filter((m) => !m.deleted && m.accountId === accountId).sort((a, b) => a.at - b.at || a.updatedAt - b.updatedAt);
}

const pctOf = (amount: number, before: number) => (Math.abs(before) < 0.005 ? null : (amount / before) * 100);

export function balance(accountId: string, ms: Movement[]): number {
  return live(ms, accountId).reduce((s, m) => s + m.amount, 0);
}

export function lastChange(accountId: string, ms: Movement[]): Change | null {
  const list = live(ms, accountId);
  const last = list.at(-1);
  if (!last) return null;
  const before = list.slice(0, -1).reduce((s, m) => s + m.amount, 0);
  return { movement: last, before, pct: pctOf(last.amount, before) };
}

/** Del más nuevo al más viejo, cada uno con su %. */
export function history(accountId: string, ms: Movement[]): Change[] {
  let before = 0;
  return live(ms, accountId)
    .map((m) => {
      const c = { movement: m, before, pct: pctOf(m.amount, before) };
      before += m.amount;
      return c;
    })
    .reverse();
}

/** Fecha ISO → día (UTC a medianoche), o null. */
export function dayOf(s: string | null | undefined): number | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.round(t / DAY);
}

/** Hoy (fecha local) como ISO. */
export function todayIso(now = new Date()): string {
  return isoOf(now);
}

export function isoOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface Yield {
  capital: number;
  /** Lo que rindió hasta hoy. */
  earned: number;
  /** Plazo fijo: interés total al vencimiento. */
  atEnd: number | null;
  /** Plazo fijo: días hasta el vencimiento (negativo si ya venció). */
  daysToEnd: number | null;
  value: number;
}

/** Plazo fijo: interés simple hasta hoy, sin pasar del vencimiento. Inversión: compuesto anual. Caja: no rinde. */
export function yieldOf(a: Account, ms: Movement[], today: string): Yield {
  const capital = balance(a.id, ms);
  const now = dayOf(today)!;
  const start = dayOf(a.startDate) ?? dayOf(isoOf(new Date(a.createdAt || Date.now())))!;
  const r = (a.rate || 0) / 100;
  const y = (earned: number, atEnd: number | null = null, daysToEnd: number | null = null): Yield => ({ capital, earned, atEnd, daysToEnd, value: capital + earned });
  if (a.kind === "TERM") {
    const end = dayOf(a.endDate);
    const total = end === null ? null : Math.max(0, end - start);
    const d = Math.max(0, now - start);
    const elapsed = total === null ? d : Math.min(d, total);
    return y((capital * r * elapsed) / 365, total === null ? null : (capital * r * total) / 365, end === null ? null : end - now);
  }
  if (a.kind === "INVEST") {
    const days = Math.max(0, now - start);
    return y(capital * (Math.pow(1 + r, days / 365) - 1));
  }
  return y(0);
}

export const value = (a: Account, ms: Movement[], today: string) => yieldOf(a, ms, today).value;

/** `rate` = pesos por dólar. */
export function convert(amount: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return amount;
  return from === "USD" ? amount * rate : amount / rate;
}

export function total(snap: Snapshot, to: Currency, rate: number, today: string, accountId: string | null = null): number {
  return snap.accounts
    .filter((a) => !a.deleted && (accountId === null || a.id === accountId))
    .reduce((s, a) => s + convert(value(a, snap.movements, today), a.currency, to, rate), 0);
}

export interface GoalStatus {
  goal: Goal;
  saved: number;
  remaining: number;
  progress: number;
  daysLeft: number;
  perMonth: number;
  perWeek: number;
  reached: boolean;
  overdue: boolean;
}

/** Las cuotas se calculan desde hoy, así que se actualizan solas con el paso de los días. */
export function goal(g: Goal, snap: Snapshot, rate: number, today: string): GoalStatus {
  const saved = total(snap, g.currency, rate, today, g.accountId ?? null);
  const remaining = Math.max(0, g.target - saved);
  const now = dayOf(today)!;
  const days = (dayOf(g.deadline) ?? now) - now;
  const months = Math.max(1, days / DAYS_PER_MONTH);
  const weeks = Math.max(1, days / 7);
  return {
    goal: g,
    saved,
    remaining,
    progress: g.target <= 0 ? 1 : Math.min(1, Math.max(0, saved / g.target)),
    daysLeft: days,
    perMonth: remaining / months,
    perWeek: remaining / weeks,
    reached: remaining <= 0,
    overdue: days < 0 && remaining > 0,
  };
}

/** Acepta "1.234,5", "1,234.5", "1234,5", "1234.5" y "1.234" (miles). */
export function parseAmount(text: string): number | null {
  const s = text.replace(/[^0-9.,-]/g, "");
  if (!s || s === "-") return null;
  let n: string;
  if (s.includes(",") && s.includes(".")) n = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) n = /^-?\d{1,3}(,\d{3})+$/.test(s) && s.split(",").length > 2 ? s.replace(/,/g, "") : s.replace(",", ".");
  else if (s.includes(".")) n = /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  else n = s;
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

const group = (int: string) => int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** 1234.5 → "1.234,50"; 1000 → "1.000" (sin decimales si es entero). */
export function number(v: number): string {
  const a = Math.abs(v);
  const whole = Math.abs(a - Math.round(a)) < 0.005;
  const [i, d] = a.toFixed(whole ? 0 : 2).split(".");
  return d ? `${group(i)},${d}` : group(i);
}

export function money(v: number, c: Currency): string {
  return `${v < -0.004 ? "-" : ""}${SYMBOL[c]} ${number(v)}`;
}

export function signedMoney(v: number, c: Currency): string {
  return (v >= 0 ? "+" : "") + money(v, c);
}

export function percent(p: number): string {
  return `${p >= 0 ? "+" : "-"}${Math.abs(p).toFixed(1).replace(".", ",")} %`;
}

/** "6 meses y 3 semanas", "12 días", "vencida hace 5 días". */
export function timeLeft(days: number): string {
  if (days < 0) return `vencida hace ${-days} ${days === -1 ? "día" : "días"}`;
  if (days === 0) return "vence hoy";
  if (days < 14) return `${days} ${days === 1 ? "día" : "días"}`;
  const months = Math.floor(days / DAYS_PER_MONTH);
  const weeks = Math.floor((days - months * DAYS_PER_MONTH) / 7);
  const m = months === 0 ? "" : `${months} ${months === 1 ? "mes" : "meses"}`;
  const w = weeks === 0 ? "" : `${weeks} ${weeks === 1 ? "semana" : "semanas"}`;
  return [m, w].filter(Boolean).join(" y ");
}

/** "07/12/2026" desde ISO. */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso || !dayOf(iso)) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Enmascara la contraseña de una URI de Mongo. */
export function maskUri(uri: string): string {
  const m = /^([a-z+]+:\/\/[^:/@]+:)(.*)(@[^@]*)$/i.exec(uri);
  return m ? `${m[1]}••••••${m[3]}` : uri;
}
