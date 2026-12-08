// El mismo modelo que la app del celular (mismos nombres de campo que en Mongo).
export type Currency = "UYU" | "USD";
export type AccountKind = "SAVINGS" | "TERM" | "INVEST";
export type MovementKind = "IN" | "OUT" | "SET";

export interface Account {
  id: string;
  bank: string;
  number: string;
  currency: Currency;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  kind: AccountKind;
  /** % anual. */
  rate: number;
  startDate: string | null;
  endDate: string | null;
  [extra: string]: unknown;
}

export interface Movement {
  id: string;
  accountId: string;
  /** Con signo: positivo ingresa, negativo saca. */
  amount: number;
  kind: MovementKind;
  at: number;
  note: string;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  currency: Currency;
  /** ISO 2027-06-30. */
  deadline: string;
  /** null = todas las cuentas. */
  accountId: string | null;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

export interface Snapshot {
  accounts: Account[];
  movements: Movement[];
  goals: Goal[];
}

export interface SyncStatus {
  state: "idle" | "running" | "ok" | "failed";
  at: number;
  reason: string | null;
}

export const KIND_LABEL: Record<AccountKind, string> = { SAVINGS: "Caja de ahorro", TERM: "Plazo fijo", INVEST: "Inversión" };
export const SYMBOL: Record<Currency, string> = { UYU: "$", USD: "US$" };
export const BANKS = ["BROU", "Itaú", "Santander", "Scotiabank", "BBVA", "HSBC", "Heritage", "Bandes", "BHU", "Prex", "Mercado Pago", "Midinero", "OCA Blue", "Ripio"];
