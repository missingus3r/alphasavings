// El mismo modelo que la app del celular (mismos nombres de campo que en Mongo).
export type Currency = "UYU" | "USD";
export type AccountKind = "SAVINGS" | "TERM" | "INVEST" | "STOCKS";

/**
 * Una acción de una cuenta de tipo Acciones (celular 0.9.0): lo invertido y lo que vale hoy, en la moneda de la cuenta.
 * Con `ticker` (símbolo de Yahoo) y `shares`, el celular actualiza `value` con el precio en vivo; acá se muestra y se edita.
 */
export interface Holding {
  name: string;
  invested: number;
  value: number;
  ticker?: string | null;
  shares?: number | null;
}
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
  /** Lugar en la lista (se cambia arrastrando). Sin valor = por fecha de creación. */
  order?: number | null;
  /** Inversión: true = interés compuesto (se capitaliza cada día); false = simple. Sin valor = compuesto (como antes). */
  compound?: boolean;
  /** Cuenta cerrada (ms): no se borra, queda en «Cerradas» con su historial y saldo 0. */
  closedAt?: number | null;
  /** Acciones: cada una con lo invertido y lo que vale hoy. Vacío o ausente en los otros tipos. */
  holdings?: Holding[];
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
  /** Retiro que sale del fondo de emergencia: baja solo el fondo, no lo de las metas. */
  fromEmergency?: boolean;
  /** Los dos lados de una transferencia (sale de una cuenta, entra a otra) comparten este id. El reparto los ignora. */
  transferId?: string;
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
  /** Prioridad (1 = la primera); también es el orden en pantalla. */
  order?: number | null;
  /** % de los ahorros disponibles (después del fondo) para esta meta. Sin valor = todo lo de su cuenta. */
  percent?: number | null;
  /** Notas libres de la meta. */
  note?: string;
  [extra: string]: unknown;
}

export type GoalSplit = "NONE" | "SEQUENTIAL" | "PERCENT";

/** Colección `ajustes`, un solo documento `app`: el fondo de emergencia y su piso. Viaja con los datos. */
export interface Settings {
  id: string;
  /** % del total apartado como fondo de emergencia. */
  emergencyPct: number;
  /** Piso del fondo, en % de su objetivo: por debajo, cada ingreso lo repone antes que a las metas. */
  floorPct: number;
  /** Desde cuándo se ahorra ("AAAA-MM-DD"), lo pone la persona en Ajustes. Sin el dato: null o ausente. */
  savingsStart?: string | null;
  /**
   * Cómo se reparte el saldo disponible entre las metas: "NONE" (cada meta sin % ve todo, como antes),
   * "SEQUENTIAL" (llena la #1, lo que sobra pasa a la #2…) o "PERCENT" (cada meta su %; las que no
   * tienen se reparten lo que falta para 100). El mismo campo que usa el celular. Falta en datos viejos.
   */
  goalSplit?: GoalSplit;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

export const DEFAULT_SETTINGS: Settings = { id: "app", emergencyPct: 0, floorPct: 50, updatedAt: 0, deleted: false };

// ---- Gastos (colecciones `gastos` y `gastos_pagos`).
export type ExpenseFreq = "MONTHLY" | "EVENTUAL" | "ONCE";

/** Un precio que rige desde un mes: así el histórico no cambia cuando sube una suscripción. */
export interface PricePoint {
  /** "AAAA-MM". */
  from: string;
  amount: number;
  currency: Currency;
}

export interface Expense {
  id: string;
  name: string;
  /** Tipo (texto libre): «Servicios», «Suscripciones»… */
  category: string;
  /** El monto vigente (el último de `prices`). */
  amount: number;
  currency: Currency;
  /** Monto aproximado (nafta, la tarjeta…): se muestra con «~». */
  approx: boolean;
  /** true = débito automático; false = se paga a mano. */
  auto: boolean;
  /** Tarjeta o cuenta con la que se paga. */
  paidWith: string;
  /** Día del mes como texto: "10", "18-20". */
  day: string;
  /** Mensual (todos los meses o algunos), eventual (algunos meses del año) o una sola vez. */
  freq: ExpenseFreq;
  /** Meses 1-12 en que se paga. Mensual sin meses = todos. */
  months: number[];
  /** Desde qué mes cuenta ("AAAA-MM"). */
  from: string;
  /** Hasta qué mes, incluido (null = sigue). */
  until: string | null;
  prices: PricePoint[];
  note: string;
  /** "tarjetas": un movimiento del histórico de las tarjetas (lo carga un programa aparte). Los de siempre no lo traen. */
  source?: string;
  /** Solo en la cuota de un préstamo (`loans.ts` la arma en el momento; nunca se guarda en `gastos`). */
  loan?: LoanLink;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

/** Lo que Gastos necesita saber del préstamo de una cuota. */
export interface LoanLink {
  id: string;
  count: number;
  /** Meses con el monto estimado (la UI de ese día todavía no se publicó). */
  estimated: string[];
  /** Hasta qué mes ya estaba pago al cargarlo ("AAAA-MM"). */
  settledUntil: string | null;
}

export type LoanCurrency = Currency | "UI";

/**
 * Un préstamo (colección `prestamos`). Los montos van en su moneda. Lo que pasó con cada cuota (pagada con tal monto,
 * o no se pagó) va en `gastos_pagos`, con `expenseId` = "prestamo:<id>".
 */
export interface Loan {
  id: string;
  /** Para qué fue. */
  purpose: string;
  bank: string;
  currency: LoanCurrency;
  /** Mes en que se pidió ("AAAA-MM"). */
  taken: string;
  /** Mes de la primera cuota. */
  first: string;
  /** Cuántas cuotas son. */
  count: number;
  /** Cuánto es cada cuota. */
  installment: number;
  /** Total pedido; null = no se sabe. */
  principal: number | null;
  /** Día del mes en que vence (31 = el último). */
  day: number;
  /** true = débito automático; false = se paga a mano. */
  auto: boolean;
  /** Tarjeta o cuenta con la que se paga; vacío = el banco del préstamo. */
  paidWith: string;
  /** Cuotas que ya estaban pagas al cargarlo (en los automáticos no hace falta: 0). */
  alreadyPaid: number;
  /** Cuánto se estima que sube la UI por año, en %. null = lo que subió en los últimos 12 meses. */
  uiYearly: number | null;
  /** Gasto fijo que este préstamo reemplaza en Gastos (deja de contar en los meses del préstamo; no se borra). */
  replaces: string | null;
  note: string;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

export type PaymentStatus = "PAID" | "SKIPPED";

/** Lo que pasó con un gasto en un mes (id = "<gasto>:<AAAA-MM>"). Sin registro, vale lo previsto. */
export interface Payment {
  id: string;
  expenseId: string;
  month: string;
  status: PaymentStatus;
  amount: number;
  currency: Currency;
  at: number;
  note: string;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

/** Tipos y tarjetas o cuentas que se ofrecen en Gastos (colección `gastos_listas`, un solo documento `listas`). */
export interface ExpenseLists {
  id: string;
  categories: string[];
  paidWith: string[];
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

/** Documentos (recibos, resúmenes…): los carga un programa aparte y la app solo los muestra. */
export type DocKind = "SALARY" | "CARD" | "AFAP" | "RECEIPT";
export interface DocAmount { label: string; value: number; currency: Currency }
/** `id` = sha256 del contenido (con eso se lo pide a Rust para abrirlo). */
export interface DocFile { id: string; name: string; mime: string; size: number }
export interface Doc {
  id: string;
  kind: DocKind;
  entity: string;
  title: string;
  /** "AAAA-MM". */
  month: string;
  /** Fecha de pago o de vencimiento (ISO), si se conoce. */
  date: string | null;
  amounts: DocAmount[];
  files: DocFile[];
  note: string;
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

export interface TwoCur { uyu: number; usd: number }
export interface SalaryYear { year: number; months: number; net: number; stage?: string }
export interface CardMonth { month: string; cards: (TwoCur & { name: string })[]; categories: (TwoCur & { name: string })[]; financial: TwoCur; missing: string[] }
export interface CardBalance extends TwoCur { name: string; month: string; due: string | null }
/**
 * Qué pasó con cada resumen: FULL (pagado entero), PARTIAL (se pagó una parte y el resto quedó financiado), LATE (el
 * mínimo se pagó después de vencer), BELOW_MIN (no se llegó al mínimo), OPEN (el último: los pagos todavía no figuran),
 * UNKNOWN (falta el resumen siguiente, que es donde figuran los pagos), MOVED (el saldo pasó a otra tarjeta) o ZERO.
 */
export type StatementState = "FULL" | "PARTIAL" | "LATE" | "BELOW_MIN" | "OPEN" | "UNKNOWN" | "MOVED" | "ZERO";
export interface CardStatement {
  /** "AAAA-MM" del resumen. */
  month: string;
  card: string;
  due: string | null;
  total: TwoCur;
  min: TwoCur;
  /** Lo que se pagó de ese resumen, y cuánto de eso fue después del vencimiento. null = no se sabe. */
  paid: TwoCur | null;
  late: TwoCur | null;
  /** Lo que quedó sin pagar. */
  left: TwoCur | null;
  /** El interés que cobraron por eso. */
  interest: TwoCur | null;
  status: StatementState;
}
export interface AfapPoint { date: string; balance: number; contributed: number; gain: number; fees: number }
/** Colección `metricas`: un documento por `id` ("sueldo", "tarjetas", "afap"), cada uno con lo suyo. */
export interface Metric {
  id: string;
  years?: SalaryYear[];
  months?: CardMonth[];
  balances?: CardBalance[];
  statements?: CardStatement[];
  points?: AfapPoint[];
  updatedAt: number;
  deleted: boolean;
  [extra: string]: unknown;
}

export interface Snapshot {
  accounts: Account[];
  movements: Movement[];
  goals: Goal[];
  settings: Settings[];
  /** Pueden faltar en datos viejos. */
  expenses?: Expense[];
  payments?: Payment[];
  expenseLists?: ExpenseLists[];
  loans?: Loan[];
  documents?: Doc[];
  metrics?: Metric[];
}

/** Los ajustes vigentes (o los de fábrica si todavía no hay). */
export const configOf = (s: Snapshot): Settings => s.settings?.find((x) => x.id === "app") ?? DEFAULT_SETTINGS;

export interface SyncStatus {
  state: "idle" | "running" | "ok" | "failed";
  at: number;
  reason: string | null;
}

export const KIND_LABEL: Record<AccountKind, string> = { SAVINGS: "Caja de ahorro", TERM: "Plazo fijo", INVEST: "Inversión", STOCKS: "Acciones" };
export const SYMBOL: Record<Currency, string> = { UYU: "$", USD: "US$" };
export const BANKS = ["BROU", "Itaú", "Santander", "Scotiabank", "BBVA", "HSBC", "Heritage", "Bandes", "BHU", "Prex", "Mercado Pago", "Midinero", "OCA Blue", "Ripio"];
