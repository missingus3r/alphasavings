// Qué ventana (modal) está abierta.
import { createSignal, snapshot, untrack } from "solid-js";
import type { MovementKind } from "./model";

export type Dialog =
  | { type: "account"; id: string | null }
  | { type: "movement"; accountId: string; kind: MovementKind }
  | { type: "detail"; id: string }
  | { type: "goal"; id: string | null }
  | { type: "editMovement"; accountId: string; movementId: string }
  | { type: "emergency" }
  | { type: "expired"; id: string }
  | { type: "reorder"; what: "accounts" | "goals" }
  | { type: "expense"; id: string | null }
  | { type: "expenseMonth"; id: string; month: string }
  | { type: "expenseLists" }
  | { type: "loan"; id: string | null }
  | { type: "note"; title: string; text: string; edit: Dialog }
  | { type: "confirm"; text: string; ok: string; run: () => void | Promise<void> };

export const [dialog, setDialog] = createSignal<Dialog | null>(null);
/** Al cerrar un diálogo encima del detalle se vuelve al detalle. */
export const [back, setBack] = createSignal<Dialog | null>(null);

export function open(d: Dialog, returnTo: Dialog | null = null) {
  setBack(returnTo);
  setDialog(d);
}

/**
 * Foto de los datos al abrir un diálogo: los campos arrancan con eso y la sync de cada 2 minutos no pisa lo que se
 * está escribiendo. Solid 2 avisa (STRICT_READ_UNTRACKED) cuando el cuerpo de un componente lee datos reactivos,
 * porque esa lectura no se actualiza; en los diálogos es a propósito y `atOpen` lo deja dicho. Solo para datos
 * que no vienen de algo asíncrono (los de la tienda llegan ya resueltos desde Rust).
 */
export const atOpen = <T>(fn: () => T): T => untrack(fn);
/** Copia plana (sin seguimiento) de algo de la tienda, para la foto de `atOpen`. Solo para leer: no modificarla. */
export const plain = <T>(v: T | undefined): T | undefined => (v === undefined ? undefined : snapshot(v));

export function close() {
  const b = back();
  setBack(null);
  setDialog(b);
}
