// Qué ventana (modal) está abierta.
import { createSignal } from "solid-js";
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
  | { type: "confirm"; text: string; ok: string; run: () => void | Promise<void> };

export const [dialog, setDialog] = createSignal<Dialog | null>(null);
/** Al cerrar un diálogo encima del detalle se vuelve al detalle. */
export const [back, setBack] = createSignal<Dialog | null>(null);

export function open(d: Dialog, returnTo: Dialog | null = null) {
  setBack(returnTo);
  setDialog(d);
}

export function close() {
  const b = back();
  setBack(null);
  setDialog(b);
}
