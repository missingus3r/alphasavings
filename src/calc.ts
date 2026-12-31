// Cuentas puras, iguales a Calc.kt del celular: todo lo que muestra la app sale de acá.
import type { Account, Currency, Goal, Movement, Snapshot } from "./model";
import { configOf, SYMBOL } from "./model";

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

/** El último ingreso, retiro o transferencia: las correcciones (`SET`) no cuentan. */
export function lastChange(accountId: string, ms: Movement[]): Change | null {
  const list = live(ms, accountId);
  let idx = list.length - 1;
  while (idx >= 0 && list[idx].kind === "SET") idx--;
  if (idx < 0) return null;
  const last = list[idx];
  const before = list.slice(0, idx).reduce((s, m) => s + m.amount, 0);
  return { movement: last, before, pct: pctOf(last.amount, before) };
}

/** Del más nuevo al más viejo, cada uno con su % (las correcciones no llevan). */
export function history(accountId: string, ms: Movement[]): Change[] {
  let before = 0;
  return live(ms, accountId)
    .map((m) => {
      const c = { movement: m, before, pct: m.kind === "SET" ? null : pctOf(m.amount, before) };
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

/** Plazo fijo: interés simple hasta hoy, sin pasar del vencimiento. Inversión: compuesta (capitaliza cada día) o simple. Caja: no rinde. Acciones: lo invertido y lo que valen hoy. */
export function yieldOf(a: Account, ms: Movement[], today: string): Yield {
  const capital = balance(a.id, ms);
  const now = dayOf(today)!;
  const start = dayOf(a.startDate) ?? dayOf(isoOf(new Date(a.createdAt || Date.now())))!;
  const r = (a.rate || 0) / 100;
  const y = (earned: number, atEnd: number | null = null, daysToEnd: number | null = null): Yield => ({ capital, earned, atEnd, daysToEnd, value: capital + earned });
  if (isClosed(a)) return y(0);
  if (a.kind === "TERM") {
    const end = dayOf(a.endDate);
    const total = end === null ? null : Math.max(0, end - start);
    const d = Math.max(0, now - start);
    const elapsed = total === null ? d : Math.min(d, total);
    return y((capital * r * elapsed) / 365, total === null ? null : (capital * r * total) / 365, end === null ? null : end - now);
  }
  if (a.kind === "STOCKS") {
    // Acciones: el capital es lo invertido y la ganancia, lo que valen hoy menos eso. Los movimientos no cuentan.
    const hs = a.holdings ?? [];
    const invested = hs.reduce((s, h) => s + (h.invested || 0), 0);
    const val = hs.reduce((s, h) => s + (h.value || 0), 0);
    return { capital: invested, earned: val - invested, atEnd: null, daysToEnd: null, value: val };
  }
  if (a.kind === "INVEST") {
    const days = Math.max(0, now - start);
    return y(isCompound(a) ? capital * (Math.pow(1 + r / 365, days) - 1) : (capital * r * days) / 365);
  }
  return y(0);
}

export const value = (a: Account, ms: Movement[], today: string) => yieldOf(a, ms, today).value;

export const isClosed = (a: Account) => a.closedAt != null;

/** Plazos fijos que vencieron y todavía tienen plata: vivos, sin cerrar, con vencimiento hasta hoy. */
export function expiredTerms(snap: Snapshot, today: string): Account[] {
  const now = dayOf(today)!;
  return byOrder(snap.accounts).filter((a) => {
    const end = dayOf(a.endDate);
    return a.kind === "TERM" && !isClosed(a) && end !== null && end <= now && balance(a.id, snap.movements) > 0.005;
  });
}

/**
 * El plazo sigue vencido igual que cuando se abrió el diálogo (mismo vencimiento, sin cerrar, con plata).
 * Evita resolverlo dos veces con datos viejos (la otra PC o el celular ya lo extendió o lo cerró).
 */
export function canResolve(snap: Snapshot, id: string, expectedEnd: string, today: string): boolean {
  return expiredTerms(snap, today).some((a) => a.id === id && a.endDate === expectedEnd);
}

/** Metas atadas a una cuenta que se cierra: pasan a la cuenta a la que fue la plata. Devuelve solo las que cambian. */
export function retargetGoals(goals: Goal[], fromId: string, toId: string): Goal[] {
  return goals.filter((g) => !g.deleted && g.accountId === fromId).map((g) => ({ ...g, accountId: toId }));
}

/** Una copia de la lista con el elemento `from` movido a `to` (fuera de rango: igual que antes). */
export function moveIn<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const l = [...list];
  l.splice(to, 0, l.splice(from, 1)[0]);
  return l;
}

/** El orden a guardar al ordenar por bancos: banco por banco, cada uno con sus cuentas en el orden elegido. */
export const flatOrder = (banks: string[][]): string[] => banks.flat();

/** Nombre de banco comparable: sin espacios de más ni mayúsculas. */
export const bankKey = (bank: string) => bank.trim().replace(/\s+/g, " ").toLowerCase();

export interface BankGroup {
  key: string;
  /** Como está escrito en la primera cuenta del grupo. */
  bank: string;
  accounts: Account[];
}

/** Agrupa cuentas ya ordenadas por banco, en el orden en que aparece cada banco. */
export function groupByBank(accounts: Account[]): BankGroup[] {
  const map = new Map<string, BankGroup>();
  for (const a of accounts) {
    const key = bankKey(a.bank);
    const g = map.get(key);
    if (g) g.accounts.push(a);
    else map.set(key, { key, bank: a.bank.trim(), accounts: [a] });
  }
  return [...map.values()];
}

/** Extender un plazo vencido: arranca el día que venció, con el mismo plazo, sumando el interés que generó. */
// Si se resuelve tarde, el vencimiento propuesto salta de a plazos enteros hasta quedar después de hoy
// (si no, al extender volvería a estar vencido y preguntaría de nuevo).
export function extendPlan(a: Account, ms: Movement[], today: string): { interest: number; start: string; end: string; days: number } {
  const start = a.endDate ?? today;
  const s = dayOf(start)!;
  // Sin fecha de inicio el plazo se cuenta desde que se creó la cuenta, igual que el interés (yieldOf).
  const from = dayOf(a.startDate) ?? dayOf(isoOf(new Date(a.createdAt || Date.now()))) ?? s;
  const days = Math.max(1, s - from);
  const now = dayOf(today) ?? s;
  let e = s + days;
  if (e <= now) e += Math.ceil((now - e + 1) / days) * days;
  const end = new Date(e * DAY).toISOString().slice(0, 10);
  return { interest: yieldOf(a, ms, start).earned, start, end, days };
}

/** Los movimientos de una transferencia (el otro lado quedaría descuadrado) o de una cuenta cerrada no se tocan. */
export const canEditMovement = (m: Movement, a: Account) => !m.transferId && !isClosed(a);

export type Write = { coll: "cuentas"; item: Account } | { coll: "movimientos"; item: Movement } | { coll: "metas"; item: Goal };
export type ResolveAction = { type: "extend"; rate: number; end: string } | { type: "close"; target: string | "new" };

const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Todo lo que se graba al extender o cerrar un plazo vencido, para guardarlo de una sola vez.
 * Error «resolved» si ya no está vencido como lo mostró el diálogo; «target» si el destino no sirve.
 */
export function resolveWrites(
  snap: Snapshot, id: string, expectedEnd: string, today: string, action: ResolveAction, newId: () => string, now: number,
): { writes: Write[] } | { error: "resolved" | "target" } {
  if (!canResolve(snap, id, expectedEnd, today)) return { error: "resolved" };
  const a = snap.accounts.find((x) => x.id === id)!;
  const bank = a.bank.trim();
  const writes: Write[] = [];
  let to = "";
  if (action.type === "close") {
    if (action.target === "new") {
      to = newId();
      writes.push({ coll: "cuentas", item: { id: to, bank, number: "", currency: a.currency, kind: "SAVINGS", rate: 0, startDate: null, endDate: null, createdAt: now, updatedAt: now, deleted: false } });
    } else {
      if (!closeTargets(snap, a).options.some((x) => x.id === action.target)) return { error: "target" };
      to = action.target;
    }
  }
  // El interés pasa a ser capital: una corrección (no es plata nueva, ya contaba en el total).
  const interest = cents(extendPlan(a, snap.movements, today).interest);
  if (interest > 0.005) {
    writes.push({ coll: "movimientos", item: { id: newId(), accountId: a.id, amount: interest, kind: "SET", at: now, note: `Interés del plazo fijo (venció el ${dateLabel(a.endDate)})`, updatedAt: now, deleted: false } });
  }
  if (action.type === "extend") {
    writes.push({ coll: "cuentas", item: { ...plain(a), startDate: a.endDate, endDate: action.end, rate: action.rate, updatedAt: now } });
    return { writes };
  }
  const amount = cents(balance(a.id, snap.movements) + (interest > 0.005 ? interest : 0));
  if (amount > 0.005) {
    const transferId = newId();
    writes.push({ coll: "movimientos", item: { id: newId(), accountId: a.id, amount: -amount, kind: "OUT", at: now, note: `Cierre del plazo fijo ${bank}`, updatedAt: now, deleted: false, transferId } });
    writes.push({ coll: "movimientos", item: { id: newId(), accountId: to, amount, kind: "IN", at: now, note: `Desde el plazo fijo ${bank}`, updatedAt: now, deleted: false, transferId } });
  }
  for (const g of retargetGoals(snap.goals, a.id, to)) writes.push({ coll: "metas", item: { ...plain(g), updatedAt: now } });
  writes.push({ coll: "cuentas", item: { ...plain(a), closedAt: now, updatedAt: now } });
  return { writes };
}

/** A dónde puede ir la plata al cerrar un plazo: misma moneda; la caja del mismo banco va primero. */
export function closeTargets(snap: Snapshot, term: Account): { preferred: Account | null; options: Account[] } {
  // Solo cajas: en un plazo fijo o una inversión la plata «rendiría» desde su fecha de inicio, de golpe.
  const options = byOrder(snap.accounts).filter((a) => a.id !== term.id && !isClosed(a) && a.currency === term.currency && a.kind === "SAVINGS");
  const preferred = options.find((a) => a.kind === "SAVINGS" && bankKey(a.bank) === bankKey(term.bank)) ?? null;
  return { preferred, options };
}

/** Inversión con interés compuesto: sin el dato (cuentas de antes o del celular) cuenta como compuesta. */
export const isCompound = (a: Account) => a.compound !== false;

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
  /** En el reparto secuencial: es la meta que se está llenando ahora (la primera sin cumplir). */
  filling: boolean;
}

// ---- Fondo de emergencia y reparto inteligente (igual que Calc.allocate del celular).

/** Cómo se repartió un ingreso, en pesos. */
export interface Split {
  toGoals: number;
  toFund: number;
}

export interface Allocation {
  /** El fondo, en pesos. */
  fund: number;
  /** Lo de cada meta con %, en pesos. */
  goals: Record<string, number>;
  /** Por id de movimiento (solo ingresos). */
  splits: Record<string, Split>;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Metas por prioridad (sin prioridad, al final, por fecha). */
/** Modo de reparto del saldo entre metas (Ajustes). Datos viejos sin el campo: "NONE". */
export const goalSplit = (snap: Snapshot) => configOf(snap).goalSplit ?? "NONE";

/**
 * Metas que entran en el reparto por porcentaje: con "PERCENT", todas; con "NONE", las que tienen %;
 * con "SEQUENTIAL", ninguna (ese modo reparte aparte, en `sequential`).
 */
export function pooled(snap: Snapshot): Goal[] {
  const mode = goalSplit(snap);
  if (mode === "SEQUENTIAL") return [];
  const all = byPriority(snap.goals);
  return mode === "PERCENT" ? all : all.filter((g) => g.percent != null);
}

/**
 * Peso de cada meta en el reparto por porcentaje: las que tienen % usan el suyo; las que no, se
 * reparten en partes iguales lo que falta para 100. Si nada suma, todas por igual.
 */
export function goalWeights(goals: Goal[]): number[] {
  const assigned = goals.reduce((s, g) => s + (g.percent ?? 0), 0);
  const without = goals.filter((g) => g.percent == null).length;
  const share = without > 0 ? Math.max(0, 100 - assigned) / without : 0;
  const w = goals.map((g) => g.percent ?? share);
  return w.reduce((s, v) => s + v, 0) <= 0 ? goals.map(() => 1) : w;
}

/**
 * Reparto secuencial: lo disponible (el total menos el fondo de emergencia) llena las metas por
 * prioridad, cada una hasta su objetivo, y lo que sobra pasa a la siguiente. En pesos.
 * `filling` es la que se está llenando (la primera que no llegó; null si todas llegaron).
 */
export function sequential(snap: Snapshot, rate: number, today: string, emergencyPct = 0, floor = 50): { goals: Record<string, number>; filling: string | null } {
  let r = Math.max(0, available(snap, "UYU", rate, today, emergencyPct, floor));
  const goals: Record<string, number> = {};
  let filling: string | null = null;
  for (const g of byPriority(snap.goals)) {
    const tgt = Math.max(0, convert(g.target, g.currency, "UYU", rate));
    const x = Math.min(r, tgt);
    goals[g.id] = x;
    r -= x;
    if (filling == null && x < tgt - 0.005) filling = g.id;
  }
  return { goals, filling };
}

export function byPriority(goals: Goal[]): Goal[] {
  return goals.filter((g) => !g.deleted).sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.deadline.localeCompare(b.deadline));
}

/** Cuentas en el orden elegido (sin orden, por fecha de creación). */
export function byOrder(accounts: Account[]): Account[] {
  return accounts.filter((a) => !a.deleted).sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.createdAt - b.createdAt);
}

/**
 * Reparto inteligente, recorriendo la historia en orden. Cada ingreso:
 *  1. si el fondo está por debajo del piso (`floor` % de su objetivo), lo repone hasta el piso;
 *  2. cubre la cuota del mes de cada meta con %, por prioridad (#1 primero);
 *  3. lo que sobra repone el fondo hasta su objetivo (`pct` % del total);
 *  4. el resto adelanta las metas, según su % (o en partes iguales si ninguna tiene).
 * Un retiro general baja fondo y metas en proporción; uno «del fondo», solo el fondo.
 * Una corrección hacia abajo es como un retiro general; hacia arriba no es un ingreso.
 * Con `today`, al final se cuadra con el total de las cuentas: lo que los movimientos no explican
 * (intereses, rendimientos, correcciones hacia arriba) completa el fondo hasta su objetivo y el resto
 * va a las metas según su %; si el total es menor, baja todo en proporción. Con metas con %, no queda nada sin repartir.
 * Todo en pesos al dólar de hoy.
 */
export function allocate(snap: Snapshot, rate: number, pct: number, floor = 50, today?: string): Allocation {
  const cur = new Map(snap.accounts.filter((a) => !a.deleted).map((a) => [a.id, a.currency] as const));
  const goals = pooled(snap);
  const pctF = clamp(pct, 0, 100) / 100;
  const floorF = clamp(floor, 0, 100) / 100;
  let fund = 0;
  const g: Record<string, number> = Object.fromEntries(goals.map((x) => [x.id, 0]));
  let loose = 0; // plata que no es del fondo ni de ninguna meta
  let tot = 0;
  let given: Record<string, number> = {}; // cuota ya cubierta este mes, por meta
  let month = "";
  const splits: Record<string, Split> = {};
  const weights = goalWeights(goals);
  const wSum = weights.reduce((s, v) => s + v, 0);
  const goalSum = () => Object.values(g).reduce((s, v) => s + v, 0);

  const takeProportional = (x: number) => {
    const pool = fund + goalSum() + loose;
    if (pool <= 0) return;
    const f = Math.min(1, x / pool);
    fund -= fund * f;
    loose -= loose * f;
    for (const k of Object.keys(g)) g[k] *= 1 - f;
  };

  const ms = snap.movements.filter((m) => !m.deleted && !m.transferId && cur.has(m.accountId)).sort((a, b) => a.at - b.at || a.updatedAt - b.updatedAt);
  for (const m of ms) {
    const v = convert(m.amount, cur.get(m.accountId)!, "UYU", rate);
    const dayIso = isoOf(new Date(m.at));
    const day = dayOf(dayIso)!;
    const ym = dayIso.slice(0, 7);
    if (ym !== month) {
      month = ym;
      given = {};
    }
    if (m.kind === "IN" && v > 0) {
      tot += v;
      let r = v;
      const target = tot * pctF;
      let toFund = 0;
      let toGoals = 0;
      // 1. piso del fondo
      const toFloor = Math.min(r, Math.max(0, target * floorF - fund));
      fund += toFloor;
      toFund += toFloor;
      r -= toFloor;
      // 2. cuota del mes por prioridad
      for (const goal of goals) {
        if (r <= 0) break;
        const tgt = convert(goal.target, goal.currency, "UYU", rate);
        const months = Math.max(1, ((dayOf(goal.deadline) ?? day) - day) / DAYS_PER_MONTH);
        const quota = Math.max(0, tgt - g[goal.id]) / months;
        const need = Math.max(0, quota - (given[goal.id] ?? 0));
        const x = Math.min(r, need);
        g[goal.id] += x;
        given[goal.id] = (given[goal.id] ?? 0) + x;
        toGoals += x;
        r -= x;
      }
      // 3. completar el fondo
      const toTarget = Math.min(r, Math.max(0, target - fund));
      fund += toTarget;
      toFund += toTarget;
      r -= toTarget;
      // 4. adelantar metas
      if (r > 0) {
        if (goals.length === 0) loose += r;
        else {
          goals.forEach((goal, i) => (g[goal.id] += (r * weights[i]) / wSum));
          toGoals += r;
        }
      }
      splits[m.id] = { toGoals, toFund };
    } else if (m.kind === "OUT" && m.fromEmergency) {
      const x = -v;
      tot -= x;
      const fromFund = Math.min(x, fund);
      fund -= fromFund;
      if (x > fromFund) takeProportional(x - fromFund);
    } else if (v < 0) {
      tot += v;
      takeProportional(-v);
    } else if (v > 0) {
      tot += v;
      loose += v;
    }
  }
  if (today !== undefined) {
    const tu = total(snap, "UYU", rate, today);
    // Lo que los movimientos no explican (intereses, rendimientos); con metas, también lo suelto.
    const extra = tu - (fund + goalSum() + loose);
    const diff = goals.length ? extra + loose : extra;
    if (diff > 0) {
      // Sin metas con %, el fondo no pasa de su objetivo: lo demás queda libre (no hay a quién dárselo).
      const toFund = Math.min(diff, Math.max(0, tu * pctF - fund));
      fund += toFund;
      const rest = diff - toFund;
      if (rest > 0) goals.forEach((goal, i) => (g[goal.id] += (rest * weights[i]) / wSum));
    } else if (diff < 0) {
      const pool = fund + goalSum();
      const f = pool > 0 ? Math.max(0, Math.min(1, (pool + diff) / pool)) : 0;
      fund *= f;
      for (const k of Object.keys(g)) g[k] *= f;
    }
  }
  return { fund: Math.max(0, fund), goals: g, splits };
}

/** Fondo de emergencia hoy (no más que el total), en `to`. */
export function emergency(snap: Snapshot, to: Currency, rate: number, today: string, pct: number, floor = 50): number {
  if (pct <= 0) return 0;
  const fundUyu = Math.min(allocate(snap, rate, pct, floor, today).fund, total(snap, "UYU", rate, today));
  return convert(fundUyu, "UYU", to, rate);
}

/** Cuánto le falta al fondo para llegar a su objetivo (`pct` % del total). */
export function emergencyMissing(snap: Snapshot, to: Currency, rate: number, today: string, pct: number, floor = 50): number {
  if (pct <= 0) return 0;
  const target = (total(snap, to, rate, today) * clamp(pct, 0, 100)) / 100;
  return Math.max(0, target - emergency(snap, to, rate, today, pct, floor));
}

/** Lo que queda para las metas después de apartar el fondo de emergencia. */
export function available(snap: Snapshot, to: Currency, rate: number, today: string, pct: number, floor = 50): number {
  return total(snap, to, rate, today) - emergency(snap, to, rate, today, pct, floor);
}

/** Suma de los % asignados a metas vivas (para avisar si pasa de 100). */
export function assignedPercent(goals: Goal[]): number {
  return goals.filter((g) => !g.deleted).reduce((s, g) => s + (g.percent ?? 0), 0);
}

/**
 * Las cuotas se calculan desde hoy, así que se actualizan solas con el paso de los días. Con %, lo
 * ahorrado es lo que le tocó en el reparto; sin %, todo lo de su cuenta (o de todas).
 */
export function goal(g: Goal, snap: Snapshot, rate: number, today: string, emergencyPct = 0, floor = 50): GoalStatus {
  const mode = goalSplit(snap);
  let filling = false;
  let saved: number;
  if (mode === "SEQUENTIAL") {
    const s = sequential(snap, rate, today, emergencyPct, floor);
    filling = s.filling === g.id;
    saved = convert(s.goals[g.id] ?? 0, "UYU", g.currency, rate);
  } else if (mode === "PERCENT" || g.percent != null) {
    saved = convert(allocate(snap, rate, emergencyPct, floor, today).goals[g.id] ?? 0, "UYU", g.currency, rate);
  } else {
    saved = total(snap, g.currency, rate, today, g.accountId ?? null);
  }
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
    filling,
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

/** Un monto para un campo que se edita: con su signo, así una devolución vuelve igual al guardar. */
export function amountText(v: number): string {
  return `${v < -0.004 ? "-" : ""}${number(v)}`;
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

/** Tiempo desde una fecha pasada: «3 meses y 2 semanas», «5 días», «hoy». */
export function timeSince(fromIso: string, todayIso: string): string | null {
  const a = dayOf(fromIso);
  const b = dayOf(todayIso);
  if (a === null || b === null) return null;
  const days = b - a;
  if (days < 0) return null;
  if (days === 0) return "hoy";
  return timeLeft(days);
}

/** «hace 3 meses y 2 semanas» o «hoy». */
export function agoLabel(fromIso: string, todayIso: string): string {
  const t = timeSince(fromIso, todayIso);
  return t === null ? "" : t === "hoy" ? "hoy" : `hace ${t}`;
}

/** Promedio ahorrado por mes desde `fromIso` (total / meses). Null con menos de un mes o sin fecha. */
export function monthlyAverage(total: number, fromIso: string | null | undefined, todayIso: string): number | null {
  const a = dayOf(fromIso);
  const b = dayOf(todayIso);
  if (a === null || b === null) return null;
  const months = (b - a) / DAYS_PER_MONTH;
  return months >= 1 ? total / months : null;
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
