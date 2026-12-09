// Estado de la interfaz. Los datos viven en Rust (copia local + sync con Mongo); acá se piden y se editan.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { todayIso } from "./calc";
import { balance, byOrder, byPriority, canResolve, closeTargets, dateLabel, extendPlan, isClosed, retargetGoals } from "./calc";
import type { Account, AccountKind, Currency, Goal, Movement, MovementKind, Settings, Snapshot, SyncStatus } from "./model";
import { configOf } from "./model";

export const [data, setData] = createStore<Snapshot>({ accounts: [], movements: [], goals: [], settings: [] });
/** Fondo de emergencia y piso vigentes (viajan con los datos). */
export const config = () => configOf(data);
export const [status, setStatus] = createSignal<SyncStatus>({ state: "idle", at: 0, reason: null });
export const [ready, setReady] = createSignal(false);
export const [page, setPage] = createSignal<"home" | "settings">("home");
export const [now, setNow] = createSignal(Date.now());
export const today = () => todayIso(new Date(now()));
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

/** Plazos vencidos que se dejaron para «Después»: solo hasta cerrar la app. */
const [snoozedList, setSnoozed] = createSignal<string[]>([]);
export const snoozed = (id: string) => snoozedList().includes(id);
export const snooze = (id: string) => setSnoozed([...snoozedList(), id]);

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

async function put(coll: "cuentas" | "movimientos" | "metas" | "ajustes", item: Account | Movement | Goal | Settings) {
  try {
    const s = await invoke<Snapshot>("put", { coll, item });
    setData(reconcile(s));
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

/** El interés de un plazo vencido pasa a ser capital: una corrección (no es plata nueva, ya contaba en el total). */
async function capitalizeInterest(a: Account): Promise<void> {
  const { interest } = extendPlan(a, data.movements, today());
  if (interest > 0.005) await addMovement(a.id, "SET", Math.round(interest * 100) / 100, `Interés del plazo fijo (venció el ${dateLabel(a.endDate)})`);
}

/** Si el plazo ya no está vencido como cuando se abrió el diálogo (otro dispositivo lo resolvió), avisa y no hace nada. */
function stillDue(id: string, expectedEnd: string): Account | null {
  if (canResolve(data, id, expectedEnd, today())) return data.accounts.find((x) => x.id === id) ?? null;
  toast("Este plazo fijo ya se resolvió (quizás desde otro dispositivo).", "error");
  return null;
}

/**
 * Extiende un plazo vencido: suma el interés al capital y arranca de nuevo desde que venció.
 * `expectedEnd` es el vencimiento que mostraba el diálogo. Devuelve si lo hizo.
 */
export async function extendTerm(id: string, rate: number, end: string, expectedEnd: string): Promise<boolean> {
  const a = stillDue(id, expectedEnd);
  if (!a || !a.endDate) return false;
  const start = a.endDate;
  await capitalizeInterest(a);
  await put("cuentas", { ...JSON.parse(JSON.stringify(a)), startDate: start, endDate: end, rate, updatedAt: stamp() });
  return true;
}

/**
 * Cierra un plazo vencido: suma el interés, pasa todo a `targetId` (o a una caja nueva del mismo banco),
 * mueve ahí las metas atadas al plazo y lo marca cerrado. Devuelve si lo hizo.
 */
export async function closeTerm(id: string, targetId: string | "new", expectedEnd: string): Promise<boolean> {
  const a = stillDue(id, expectedEnd);
  if (!a) return false;
  let to = targetId;
  if (to === "new") {
    to = await saveAccount(null, { bank: a.bank.trim(), number: "", currency: a.currency, kind: "SAVINGS", rate: 0, startDate: null, endDate: null });
  } else if (!closeTargets(data, a).options.some((x) => x.id === to)) {
    toast("Esa cuenta ya no está disponible.", "error");
    return false;
  }
  await capitalizeInterest(a);
  const amount = Math.round(balance(a.id, data.movements) * 100) / 100;
  if (amount > 0.005) {
    const t = stamp();
    const transferId = uuid();
    await put("movimientos", { id: uuid(), accountId: a.id, amount: -amount, kind: "OUT", at: t, note: "Cierre del plazo fijo", updatedAt: t, deleted: false, transferId });
    await put("movimientos", { id: uuid(), accountId: to, amount, kind: "IN", at: t, note: `Desde el plazo fijo ${a.bank.trim()}`, updatedAt: t, deleted: false, transferId });
  }
  for (const g of retargetGoals(data.goals, a.id, to)) await put("metas", { ...JSON.parse(JSON.stringify(g)), updatedAt: stamp() });
  const fresh = data.accounts.find((x) => x.id === id) ?? a;
  await put("cuentas", { ...JSON.parse(JSON.stringify(fresh)), closedAt: stamp(), updatedAt: stamp() });
  return true;
}

/** Corrige un movimiento ya cargado (monto o nota) sin agregar otro. */
export async function editMovement(id: string, amount: number, note: string) {
  const m = data.movements.find((x) => x.id === id);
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

/** Fondo de emergencia (% del total) y su piso (% del objetivo). Se sincroniza con Mongo. */
export async function saveSettings(emergencyPct: number, floorPct: number) {
  await put("ajustes", { ...JSON.parse(JSON.stringify(config())), id: "app", emergencyPct, floorPct, updatedAt: stamp() });
}

/** Cuentas abiertas, en el orden de la lista. Las cerradas van aparte. */
export const sortedAccounts = () => byOrder(data.accounts).filter((a) => !isClosed(a));
/** Cerradas, la más reciente primero. */
export const closedAccounts = () => byOrder(data.accounts).filter(isClosed).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
export const sortedGoals = () => byPriority(data.goals);

export async function deleteMovement(id: string) {
  const m = data.movements.find((x) => x.id === id);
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
}

/** Guarda la meta en la prioridad elegida (1 = la primera) y corre a las demás, como el celular. */
export async function saveGoal(id: string | null, f: GoalForm, priority: number) {
  const old = id ? data.goals.find((g) => g.id === id) : undefined;
  const t = stamp();
  const g: Goal = old ? { ...JSON.parse(JSON.stringify(old)), ...f, updatedAt: t } : { id: uuid(), createdAt: t, updatedAt: t, deleted: false, ...f };
  if (g.percent == null) delete g.percent;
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

export async function syncNow() {
  setStatus(await invoke<SyncStatus>("sync_now"));
}

export async function start() {
  // Primero escuchar y después leer: la sync del arranque puede terminar antes de que la página esté lista.
  await listen<Snapshot>("snapshot", (e) => setData(reconcile(e.payload)));
  await listen<SyncStatus>("sync", (e) => setStatus(e.payload));
  setData(reconcile(await invoke<Snapshot>("load")));
  setStatus(await invoke<SyncStatus>("sync_status"));
  setReady(true);
  setInterval(() => setNow(Date.now()), 30_000);
  refreshRate();
  setInterval(() => refreshRate(), 10 * 60_000);
}
