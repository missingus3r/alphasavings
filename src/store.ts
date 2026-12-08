// Estado de la interfaz. Los datos viven en Rust (copia local + sync con Mongo); acá se piden y se editan.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { todayIso } from "./calc";
import type { Account, AccountKind, Currency, Goal, Movement, MovementKind, Snapshot, SyncStatus } from "./model";

export const [data, setData] = createStore<Snapshot>({ accounts: [], movements: [], goals: [] });
export const [status, setStatus] = createSignal<SyncStatus>({ state: "idle", at: 0, reason: null });
export const [ready, setReady] = createSignal(false);
export const [page, setPage] = createSignal<"home" | "settings">("home");
export const [now, setNow] = createSignal(Date.now());
export const today = () => todayIso(new Date(now()));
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

async function put(coll: "cuentas" | "movimientos" | "metas", item: Account | Movement | Goal) {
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

export async function addMovement(accountId: string, kind: MovementKind, amount: number, note: string) {
  const t = stamp();
  await put("movimientos", { id: uuid(), accountId, amount, kind, at: t, note, updatedAt: t, deleted: false });
}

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
}

export async function saveGoal(id: string | null, f: GoalForm) {
  const old = id ? data.goals.find((g) => g.id === id) : undefined;
  const t = stamp();
  await put("metas", old ? { ...JSON.parse(JSON.stringify(old)), ...f, updatedAt: t } : { id: uuid(), createdAt: t, updatedAt: t, deleted: false, ...f });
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
