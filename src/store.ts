// Estado de la interfaz. Los datos viven en Rust (copia local + sync con Mongo); acá se piden y se editan.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createMemo, createRoot, createSignal, createStore, reconcile } from "solid-js";
import { dateLabel, todayIso } from "./calc";
import { byOrder, byPriority, canEditMovement, isClosed, resolveWrites, type ResolveAction, type Write } from "./calc";
import { type ListKind, listsDoc, listsOf, listWith, monthOf, paymentId, usersOf, withPrice } from "./expenses";
import type { Account, AccountKind, Currency, Doc, Expense, ExpenseFreq, ExpenseLists, Goal, GoalSplit, Holding, Loan, Metric, Movement, MovementKind, Payment, PaymentStatus, Settings, Snapshot, SyncStatus } from "./model";
import { expenseId } from "./loans";
import { configOf } from "./model";

export const [data, setData] = createStore<Snapshot>({ accounts: [], movements: [], goals: [], settings: [], expenses: [], payments: [], expenseLists: [], loans: [] });
/**
 * Documentos y métricas: solo se leen, así que van en señales comunes y no en el store (son miles de campos, y
 * seguirlos uno por uno es el aviso HUGE_FAN_IN). Cambian solo si cambió la cantidad o algún `updatedAt`.
 */
const sameStamps = (a: { updatedAt: number }[], b: { updatedAt: number }[]) => a.length === b.length && a.every((x, i) => x.updatedAt === b[i].updatedAt);
export const [documents, setDocuments] = createSignal<Doc[]>([], { equals: sameStamps });
export const [metrics, setMetrics] = createSignal<Metric[]>([], { equals: sameStamps });
/** Los datos nuevos que manda Rust. */
function receive({ documents: docs, metrics: nums, ...rest }: Snapshot) {
  setData(reconcile(rest));
  setDocuments(docs ?? []);
  setMetrics(nums ?? []);
}
/** Fondo de emergencia y piso vigentes (viajan con los datos). */
export const config = () => configOf(data);
export const [status, setStatus] = createSignal<SyncStatus>({ state: "idle", at: 0, reason: null });
export const [ready, setReady] = createSignal(false);
export const [page, setPage] = createSignal<"home" | "expenses" | "loans" | "documents" | "settings">("home");
export const [now, setNow] = createSignal(Date.now());
/** Memo: `now` cambia cada 30 s, y lo que depende del día se recalcula recién al cambiar la fecha. */
export const today = createRoot(() => createMemo(() => todayIso(new Date(now()))));
// ---- Preferencias de esta PC (no viajan): ocultar montos, cuentas compactas y secciones plegadas.
const pref = (k: string) => localStorage.getItem(`alphasavings.${k}`) === "1";
function prefSignal(k: string) {
  const [get, set] = createSignal(pref(k));
  return [get, () => { const v = !get(); localStorage.setItem(`alphasavings.${k}`, v ? "1" : "0"); set(v); }] as const;
}
export const [hidden, toggleHidden] = prefSignal("hideAmounts");
export const [compact, toggleCompact] = prefSignal("compactAccounts");
export const [goalsFolded, toggleGoalsFolded] = prefSignal("goalsFolded");
export const [emergencyFolded, toggleEmergencyFolded] = prefSignal("emergencyFolded");
/** Pantalla de inicio: la moderna (libreta con la franja) o la clásica de la 0.2.0, igual al celular. */
export const [classicHome, toggleClassicHome] = prefSignal("classicHome");
/** «Cerradas» arranca plegada: se guarda si está abierta. */
export const [closedOpen, toggleClosedOpen] = prefSignal("closedOpen");

/** Bancos con la tarjeta abierta (por `bankKey`). Cerrados por defecto. */
const BANKS_KEY = "alphasavings.banksOpen";
const [banksOpen, setBanksOpen] = createSignal<string[]>((() => {
  try {
    const v = JSON.parse(localStorage.getItem(BANKS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
})());
export const bankOpen = (key: string) => banksOpen().includes(key);
export function toggleBank(key: string) {
  const next = bankOpen(key) ? banksOpen().filter((k) => k !== key) : [...banksOpen(), key];
  localStorage.setItem(BANKS_KEY, JSON.stringify(next));
  setBanksOpen(next);
}

/**
 * Plazos vencidos que se dejaron para «Después»: solo hasta cerrar la app. Un Set común y no una señal: se lee
 * enseguida después de escribirlo (`askNextExpired`) y en Solid 2 una señal recién toma el valor nuevo al
 * terminar el lote; no se muestra en pantalla, así que no hace falta que sea reactivo.
 */
const snoozedIds = new Set<string>();
export const snoozed = (id: string) => snoozedIds.has(id);
export const snooze = (id: string) => void snoozedIds.add(id);

export const [toasts, setToasts] = createSignal<{ id: number; text: string; kind: string }[]>([]);

export function toast(text: string, kind = "info") {
  const id = Math.random();
  setToasts((l) => [...l, { id, text, kind }]);
  setTimeout(() => setToasts((l) => l.filter((t) => t.id !== id)), 3200);
}

// ---- Dólar: open.er-api.com (vía Rust), guardado para usarlo sin conexión, se renueva cada 6 h.
const RATE_KEY = "alphasavings.rate";
const RATE_EVERY = 6 * 3600_000;
const cached = (() => {
  try {
    return JSON.parse(localStorage.getItem(RATE_KEY) ?? "null") as { rate: number; at: number } | null;
  } catch {
    return null;
  }
})();
export const [rate, setRate] = createSignal<{ rate: number; at: number } | null>(cached);
/** Pesos por dólar (si nunca se pudo bajar, 40 para no romper las cuentas, y se avisa). */
export const usd = () => rate()?.rate ?? 40;

async function refreshRate(force = false) {
  const r = rate();
  if (!force && r && Date.now() - r.at < RATE_EVERY) return;
  try {
    const v = await invoke<number>("usd_rate");
    const next = { rate: v, at: Date.now() };
    setRate(next);
    localStorage.setItem(RATE_KEY, JSON.stringify(next));
  } catch (e) {
    console.warn("cotización", e);
  }
}

// ---- Ediciones (siempre locales; Rust sincroniza a los 1,5 s).
const uuid = () => crypto.randomUUID();
const stamp = () => Date.now();

async function put(coll: "cuentas" | "movimientos" | "metas" | "ajustes" | "gastos" | "gastos_pagos" | "gastos_listas" | "prestamos", item: Account | Movement | Goal | Settings | Expense | Payment | ExpenseLists | Loan) {
  try {
    const s = await invoke<Snapshot>("put", { coll, item });
    receive(s);
  } catch (e) {
    toast(`No se pudo guardar: ${e}`, "error");
  }
}

export interface AccountForm {
  bank: string;
  number: string;
  currency: Currency;
  kind: AccountKind;
  rate: number;
  startDate: string | null;
  endDate: string | null;
  /** Solo inversiones. */
  compound?: boolean;
  /** Solo acciones (en los otros tipos va vacío). */
  holdings?: Holding[];
}

export async function saveAccount(id: string | null, f: AccountForm): Promise<string> {
  const old = id ? data.accounts.find((a) => a.id === id) : undefined;
  const t = stamp();
  const a: Account = old
    ? { ...JSON.parse(JSON.stringify(old)), ...f, updatedAt: t }
    : { id: uuid(), createdAt: t, updatedAt: t, deleted: false, ...f };
  await put("cuentas", a);
  return a.id;
}

/** Borra la cuenta y sus movimientos (marcados como borrados, para que el borrado viaje). */
export async function deleteAccount(id: string) {
  const a = data.accounts.find((x) => x.id === id);
  if (!a) return;
  const t = stamp();
  for (const m of data.movements.filter((m) => m.accountId === id && !m.deleted)) await put("movimientos", { ...JSON.parse(JSON.stringify(m)), deleted: true, updatedAt: t });
  await put("cuentas", { ...JSON.parse(JSON.stringify(a)), deleted: true, updatedAt: t });
}

export async function addMovement(accountId: string, kind: MovementKind, amount: number, note: string, fromEmergency = false) {
  const t = stamp();
  const m: Movement = { id: uuid(), accountId, amount, kind, at: t, note, updatedAt: t, deleted: false };
  if (fromEmergency && kind === "OUT") m.fromEmergency = true;
  await put("movimientos", m);
}

/** Varias ediciones juntas: se guardan todas o ninguna. Devuelve si se guardó. */
async function putMany(writes: Write[]): Promise<boolean> {
  try {
    receive(await invoke<Snapshot>("put_many", { items: writes }));
    return true;
  } catch (e) {
    toast(`No se pudo guardar: ${e}`, "error");
    return false;
  }
}

/**
 * Extiende o cierra un plazo vencido, todo de una vez (ver `resolveWrites`). `expectedEnd` es el vencimiento
 * que mostraba el diálogo: si cambió (otro dispositivo lo resolvió), no hace nada. Devuelve si lo hizo.
 */
async function resolveTerm(id: string, expectedEnd: string, action: ResolveAction): Promise<boolean> {
  const r = resolveWrites(data, id, expectedEnd, today(), action, uuid, stamp());
  if ("error" in r) {
    toast(r.error === "resolved" ? "Este plazo fijo ya se resolvió (quizás desde otro dispositivo)." : "Esa cuenta ya no está disponible.", "error");
    return false;
  }
  return putMany(r.writes);
}

/** Extiende un plazo vencido: el interés pasa a ser capital y arranca de nuevo desde que venció. */
export const extendTerm = (id: string, rate: number, end: string, expectedEnd: string) => resolveTerm(id, expectedEnd, { type: "extend", rate, end });

/** Cierra un plazo vencido: la plata pasa a `targetId` (o a una caja nueva del mismo banco), con sus metas. */
export const closeTerm = (id: string, targetId: string | "new", expectedEnd: string) => resolveTerm(id, expectedEnd, { type: "close", target: targetId });

/** El movimiento, si se puede tocar (no es parte de una transferencia ni de una cuenta cerrada). */
function editable(id: string): Movement | null {
  const m = data.movements.find((x) => x.id === id);
  const a = m && data.accounts.find((x) => x.id === m.accountId);
  if (!m || !a) return m ?? null;
  if (canEditMovement(m, a)) return m;
  toast("Es parte de una transferencia: no se puede cambiar.", "error");
  return null;
}

/** Corrige un movimiento ya cargado (monto o nota) sin agregar otro. */
export async function editMovement(id: string, amount: number, note: string) {
  const m = editable(id);
  if (m) await put("movimientos", { ...JSON.parse(JSON.stringify(m)), amount, note: note.trim(), updatedAt: stamp() });
}

/** Guarda el orden de las cuentas (0, 1, 2…) tal como quedó. */
export async function reorderAccounts(ids: string[]) {
  const t = stamp();
  for (const [i, id] of ids.entries()) {
    const a = data.accounts.find((x) => x.id === id);
    if (a && a.order !== i) await put("cuentas", { ...JSON.parse(JSON.stringify(a)), order: i, updatedAt: t });
  }
}

/** Orden de las metas = prioridad (1 la primera). */
export async function reorderGoals(ids: string[]) {
  const t = stamp();
  for (const [i, id] of ids.entries()) {
    const g = data.goals.find((x) => x.id === id);
    if (g && g.order !== i + 1) await put("metas", { ...JSON.parse(JSON.stringify(g)), order: i + 1, updatedAt: t });
  }
}

/** Modo de reparto del saldo entre metas. Se sincroniza con Mongo (el mismo campo que el celular). */
export async function saveGoalSplit(goalSplit: GoalSplit) {
  await put("ajustes", { ...JSON.parse(JSON.stringify(config())), id: "app", goalSplit, updatedAt: stamp() });
}

/** Fondo de emergencia (% del total) y su piso (% del objetivo). Se sincroniza con Mongo. */
export async function saveSettings(emergencyPct: number, floorPct: number) {
  await put("ajustes", { ...JSON.parse(JSON.stringify(config())), id: "app", emergencyPct, floorPct, updatedAt: stamp() });
}

/** Fecha de inicio del ahorro ("AAAA-MM-DD"), o null para sacarla. Viaja en `ajustes/app` como `savingsStart`. */
export async function saveSavingsStart(date: string | null): Promise<boolean> {
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  if (d === (config().savingsStart ?? null)) return true;
  if (d && d > today()) {
    toast("La fecha de inicio no puede ser después de hoy", "error");
    return false;
  }
  await put("ajustes", { ...JSON.parse(JSON.stringify(config())), id: "app", savingsStart: d, updatedAt: stamp() });
  toast(d ? `Ahorrando desde el ${dateLabel(d)}` : "Se sacó la fecha de inicio");
  return true;
}

/** Abre un archivo de un documento con el programa de siempre (Rust lo baja la primera vez). */
export const [openingFile, setOpeningFile] = createSignal<string | null>(null);
export async function openFile(id: string) {
  setOpeningFile(id);
  try {
    await invoke("open_document", { id });
  } catch (e) {
    toast(`No se pudo abrir: ${e}`, "error");
  } finally {
    setOpeningFile(null);
  }
}

/** Cuentas abiertas, en el orden de la lista. Las cerradas van aparte. */
export const sortedAccounts = () => byOrder(data.accounts).filter((a) => !isClosed(a));
/** Cerradas, la más reciente primero. */
export const closedAccounts = () => byOrder(data.accounts).filter(isClosed).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
export const sortedGoals = () => byPriority(data.goals);

export async function deleteMovement(id: string) {
  const m = editable(id);
  if (m) await put("movimientos", { ...JSON.parse(JSON.stringify(m)), deleted: true, updatedAt: stamp() });
}

export interface GoalForm {
  name: string;
  target: number;
  currency: Currency;
  deadline: string;
  accountId: string | null;
  /** null = cuenta todo lo de su cuenta (o de todas). */
  percent: number | null;
  /** Vacía = sin notas (no se escribe). */
  note: string;
}

/** Guarda la meta en la prioridad elegida (1 = la primera) y corre a las demás, como el celular. */
export async function saveGoal(id: string | null, f: GoalForm, priority: number) {
  const old = id ? data.goals.find((g) => g.id === id) : undefined;
  const t = stamp();
  const g: Goal = old ? { ...JSON.parse(JSON.stringify(old)), ...f, updatedAt: t } : { id: uuid(), createdAt: t, updatedAt: t, deleted: false, ...f };
  if (g.percent == null) delete g.percent;
  if (!g.note) delete g.note;
  const ordered: Goal[] = byPriority(data.goals.filter((x) => x.id !== g.id)).map((x) => JSON.parse(JSON.stringify(x)));
  ordered.splice(Math.min(Math.max(priority - 1, 0), ordered.length), 0, g);
  for (const [i, x] of ordered.entries()) {
    if (x === g) await put("metas", { ...g, order: i + 1 });
    else if (x.order !== i + 1) await put("metas", { ...x, order: i + 1, updatedAt: t });
  }
}

export async function deleteGoal(id: string) {
  const g = data.goals.find((x) => x.id === id);
  if (g) await put("metas", { ...JSON.parse(JSON.stringify(g)), deleted: true, updatedAt: stamp() });
}

// ---- Gastos recurrentes.

/** Mes que se mira en Gastos ("AAAA-MM"). Arranca en el actual. */
export const [expMonth, setExpMonth] = createSignal(monthOf(todayIso()));
/** Plegados en Gastos (preferencias de esta PC). */
export const [endedOpen, toggleEndedOpen] = prefSignal("endedExpensesOpen");

/** Secciones de Gastos plegadas ("month", "all", "metrics", "history" y cada tipo "cat:<nombre>"). Solo esta PC. */
const EXP_FOLD_KEY = "alphasavings.expensesFolded";
const [expFoldedList, setExpFoldedList] = createSignal<string[]>((() => {
  try {
    const v = JSON.parse(localStorage.getItem(EXP_FOLD_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
})());
export const expFolded = (key: string) => expFoldedList().includes(key);
export function toggleExpFolded(key: string) {
  const next = expFolded(key) ? expFoldedList().filter((k) => k !== key) : [...expFoldedList(), key];
  localStorage.setItem(EXP_FOLD_KEY, JSON.stringify(next));
  setExpFoldedList(next);
}

export interface ExpenseForm {
  name: string;
  category: string;
  amount: number;
  currency: Currency;
  approx: boolean;
  auto: boolean;
  paidWith: string;
  day: string;
  freq: ExpenseFreq;
  months: number[];
  from: string;
  until: string | null;
  note: string;
}

/**
 * Guarda un gasto. Si cambió el monto o la moneda, el precio nuevo rige desde `priceFrom` y los meses
 * de antes quedan con el que tenían (así el histórico no cambia).
 */
export async function saveExpense(id: string | null, f: ExpenseForm, priceFrom: string): Promise<string> {
  const old = id ? data.expenses?.find((e) => e.id === id) : undefined;
  const t = stamp();
  if (old) {
    const e: Expense = { ...JSON.parse(JSON.stringify(old)), ...f, updatedAt: t };
    const changed = old.amount !== f.amount || old.currency !== f.currency;
    e.prices = changed ? withPrice({ ...old, from: f.from }, f.amount, f.currency, priceFrom) : JSON.parse(JSON.stringify(old.prices ?? []));
    await put("gastos", e);
    return e.id;
  }
  const e: Expense = { id: uuid(), createdAt: t, updatedAt: t, deleted: false, ...f, prices: [{ from: f.from, amount: f.amount, currency: f.currency }] };
  await put("gastos", e);
  return e.id;
}

export async function deleteExpense(id: string) {
  const e = data.expenses?.find((x) => x.id === id);
  if (!e) return;
  const t = stamp();
  for (const p of (data.payments ?? []).filter((p) => p.expenseId === id && !p.deleted)) await put("gastos_pagos", { ...JSON.parse(JSON.stringify(p)), deleted: true, updatedAt: t });
  await put("gastos", { ...JSON.parse(JSON.stringify(e)), deleted: true, updatedAt: t });
}

/** Dar de baja (o volver a dar de alta con null): deja de contar después de `until`. */
export async function endExpense(id: string, until: string | null) {
  const e = data.expenses?.find((x) => x.id === id);
  if (e) await put("gastos", { ...JSON.parse(JSON.stringify(e)), until, updatedAt: stamp() });
}

// ---- Préstamos (sus cuotas aparecen solas en Gastos: ver `withLoans` en `loans.ts`).

export type LoanForm = Omit<Loan, "id" | "createdAt" | "updatedAt" | "deleted">;

export async function saveLoan(id: string | null, f: LoanForm) {
  const old = id ? data.loans?.find((p) => p.id === id) : undefined;
  const t = stamp();
  await put("prestamos", { ...(old ? JSON.parse(JSON.stringify(old)) : { id: uuid(), createdAt: t, deleted: false }), ...f, updatedAt: t } as Loan);
}

/** Borra el préstamo y lo marcado en sus cuotas, todo de una vez. */
export async function deleteLoan(id: string) {
  const p = data.loans?.find((x) => x.id === id);
  if (!p) return;
  const t = stamp();
  const gone = (x: object) => ({ ...JSON.parse(JSON.stringify(x)), deleted: true, updatedAt: t });
  const items = [
    ...(data.payments ?? []).filter((x) => x.expenseId === expenseId(id) && !x.deleted).map((x) => ({ coll: "gastos_pagos", item: gone(x) })),
    { coll: "prestamos", item: gone(p) },
  ];
  try {
    receive(await invoke<Snapshot>("put_many", { items }));
  } catch (e) {
    toast(`No se pudo guardar: ${e}`, "error");
  }
}

/** Marca lo que pasó con un gasto en un mes: pagado (con el monto real) o que no se pagó. */
export async function setPayment(expenseId: string, month: string, status: PaymentStatus, amount: number, currency: Currency, note = "") {
  const id = paymentId(expenseId, month);
  const old = data.payments?.find((p) => p.id === id);
  const t = stamp();
  const p: Payment = { ...(old ? JSON.parse(JSON.stringify(old)) : {}), id, expenseId, month, status, amount, currency, at: t, note: note.trim(), updatedAt: t, deleted: false };
  await put("gastos_pagos", p);
}

/** Tipos y tarjetas o cuentas que se ofrecen al cargar un gasto. */
export const expenseLists = () => listsOf(data);

function listsItem(kind: ListKind, list: string[]): ExpenseLists {
  const cur = listsOf(data);
  const old = listsDoc(data);
  return { ...(old ? JSON.parse(JSON.stringify(old)) : {}), id: "listas", categories: cur.categories, paidWith: cur.paidWith, [kind]: list, updatedAt: stamp(), deleted: false };
}

/** Agrega un tipo o una tarjeta a su lista. */
export async function addListItem(kind: ListKind, value: string) {
  if (!value.trim()) return;
  await put("gastos_listas", listsItem(kind, listWith(listsOf(data)[kind], value, true)));
}

/**
 * Quita un tipo o una tarjeta de su lista. Los gastos que lo usaban quedan «Sin tipo» o «Sin definir»;
 * todo se guarda de una vez.
 */
export async function removeListItem(kind: ListKind, value: string) {
  const t = stamp();
  const field = kind === "categories" ? "category" : "paidWith";
  const items = [
    ...usersOf(data, kind, value).map((e) => ({ coll: "gastos", item: { ...JSON.parse(JSON.stringify(e)), [field]: "", updatedAt: t } })),
    { coll: "gastos_listas", item: listsItem(kind, listWith(listsOf(data)[kind], value, false)) },
  ];
  try {
    receive(await invoke<Snapshot>("put_many", { items }));
  } catch (e) {
    toast(`No se pudo guardar: ${e}`, "error");
  }
}

/** Vuelve a lo previsto (borra lo marcado en ese mes). */
export async function clearPayment(expenseId: string, month: string) {
  const old = data.payments?.find((p) => p.id === paymentId(expenseId, month) && !p.deleted);
  if (old) await put("gastos_pagos", { ...JSON.parse(JSON.stringify(old)), deleted: true, updatedAt: stamp() });
}

export async function syncNow() {
  setStatus(await invoke<SyncStatus>("sync_now"));
}

export async function start() {
  // Primero escuchar y después leer: la sync del arranque puede terminar antes de que la página esté lista.
  await listen<Snapshot>("snapshot", (e) => receive(e.payload));
  await listen<SyncStatus>("sync", (e) => setStatus(e.payload));
  receive(await invoke<Snapshot>("load"));
  setStatus(await invoke<SyncStatus>("sync_status"));
  setReady(true);
  setInterval(() => setNow(Date.now()), 30_000);
  refreshRate();
  setInterval(() => refreshRate(), 10 * 60_000);
}
