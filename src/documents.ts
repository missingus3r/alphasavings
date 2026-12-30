// Documentos (recibos de sueldo, resúmenes de tarjeta, AFAP, comprobantes): búsqueda, agrupado por año y
// las cuentas de cada sección. Todo puro (sin la tienda), para poder probarlo.
import { convert } from "./calc";
import { MONTHS, MONTHS_SHORT, monthLabel, type Share } from "./expenses";
import type { AfapPoint, CardMonth, CardStatement, Doc, DocAmount, DocFile, DocKind, SalaryYear, TwoCur } from "./model";

export const SECTIONS: [DocKind, string][] = [["SALARY", "Sueldo"], ["CARD", "Tarjetas"], ["AFAP", "AFAP"], ["RECEIPT", "Comprobantes"]];

/** Sin mayúsculas ni tildes, para buscar. */
export const plainText = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const haystack = (d: Doc) => plainText([
  d.title, d.entity, d.month, monthLabel(d.month), d.note,
  ...d.files.map((f) => f.name),
  ...d.amounts.flatMap((a) => [String(a.value), a.value.toLocaleString("es-UY")]),
].join(" "));

/** Los de una sección que tienen todas las palabras buscadas, del más nuevo al más viejo. */
export function findDocs(docs: Doc[], kind: DocKind, query: string): Doc[] {
  const words = plainText(query).split(/\s+/).filter((w) => w && w !== "de" && w !== "del");
  return docs
    .filter((d) => !d.deleted && d.kind === kind)
    .filter((d) => { const h = words.length ? haystack(d) : ""; return words.every((w) => h.includes(w)); })
    .sort((a, b) => b.month.localeCompare(a.month) || (b.date ?? "").localeCompare(a.date ?? "") || a.entity.localeCompare(b.entity, "es") || a.id.localeCompare(b.id));
}

export function byYear(docs: Doc[]): { year: string; docs: Doc[] }[] {
  const m = new Map<string, Doc[]>();
  for (const d of docs) m.set(d.month.slice(0, 4), [...(m.get(d.month.slice(0, 4)) ?? []), d]);
  return [...m.entries()].map(([year, list]) => ({ year, docs: list })).sort((a, b) => b.year.localeCompare(a.year));
}

/** Los montos juntados por rótulo («Total a pagar»: pesos y dólares), en su orden. El primero va grande. */
export function amountGroups(d: Doc): { label: string; amounts: DocAmount[] }[] {
  const labels = [...new Set(d.amounts.map((a) => a.label))];
  return labels.map((label) => ({ label, amounts: d.amounts.filter((a) => a.label === label) }));
}

/** «PDF», «foto 2», «planilla»: qué dice el botón de cada archivo (después de «Abrir»). */
export function fileLabel(files: DocFile[], i: number): string {
  const type = (f: DocFile) => (f.mime === "application/pdf" ? "PDF" : f.mime.startsWith("image/") ? "foto" : "planilla");
  const same = files.filter((f) => type(f) === type(files[i]));
  return same.length > 1 ? `${type(files[i])} ${same.indexOf(files[i]) + 1}` : type(files[i]);
}

/** El último recibo de sueldo común (sin aguinaldos ni bonos). */
export const lastSalary = (docs: Doc[]): Doc | undefined => findDocs(docs, "SALARY", "").find((d) => d.title === "Sueldo");

/** Cada año con su promedio por mes y cuánto cambió ese promedio respecto al año anterior (null si no hay). */
export function salaryRows(years: SalaryYear[]): (SalaryYear & { avg: number; change: number | null })[] {
  const sorted = [...years].sort((a, b) => a.year - b.year);
  const avg = (y: SalaryYear) => y.net / Math.max(1, y.months);
  return sorted.map((y, i) => {
    const prev = sorted[i - 1];
    return { ...y, avg: avg(y), change: prev && prev.year === y.year - 1 && avg(prev) > 0 ? avg(y) / avg(prev) - 1 : null };
  });
}

/** Pesos + dólares, todo en pesos. */
export const inPesos = (v: TwoCur, usd: number) => v.uyu + convert(v.usd, "USD", "UYU", usd);
export const monthTotal = (m: CardMonth, usd: number) => m.cards.reduce((s, c) => s + inPesos(c, usd), 0);

/** Las tarjetas ordenadas por lo que se gastó en toda la historia: su lugar es su color, y no cambia al elegir año. */
export function cardOrder(months: CardMonth[], usd: number): string[] {
  const m = new Map<string, number>();
  for (const x of months) for (const c of x.cards) m.set(c.name, (m.get(c.name) ?? 0) + inPesos(c, usd));
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([k]) => k);
}

/** Reparto por tarjeta o por tipo. Las devoluciones (negativas) van al final y sin porcentaje. */
export function cardShares(months: CardMonth[], what: "cards" | "categories", usd: number): Share[] {
  const m = new Map<string, { value: number; count: number }>();
  for (const x of months) for (const c of x[what]) {
    const old = m.get(c.name) ?? { value: 0, count: 0 };
    m.set(c.name, { value: old.value + inPesos(c, usd), count: old.count + 1 });
  }
  const sum = [...m.values()].reduce((s, v) => s + Math.max(0, v.value), 0);
  return [...m.entries()].map(([key, v]) => ({ key, ...v, share: sum > 0 ? Math.max(0, v.value) / sum : 0 })).sort((a, b) => b.value - a.value);
}

/** «Verde (dic)»: los resúmenes que faltan cargar en esos meses. */
export function missingLabel(months: CardMonth[]): string {
  const m = new Map<string, string[]>();
  for (const x of months) for (const n of x.missing) m.set(n, [...(m.get(n) ?? []), MONTHS_SHORT[Number(x.month.slice(5)) - 1]]);
  return [...m.entries()].map(([n, l]) => `${n} (${l.join(", ")})`).join(", ");
}

// ---- Resúmenes: cuánto se pagó de cada uno y cuánto quedó.

/** Lo que dice la etiqueta de un resumen, con qué color y la explicación. `today` ISO. */
export function statementTag(s: CardStatement, today: string): { label: string; tone: "good" | "bad" | "plain"; title: string } {
  switch (s.status) {
    case "FULL": return { label: "Pagado entero", tone: "good", title: "Se pagó todo el resumen" };
    case "PARTIAL": return { label: "Pagado en parte", tone: "plain", title: "Se pagó el mínimo o más, y el resto pasó al mes siguiente con intereses" };
    case "LATE": return { label: "Pagado tarde", tone: "bad", title: "El mínimo se pagó después del vencimiento" };
    case "BELOW_MIN": return { label: "Menos del mínimo", tone: "bad", title: "No se llegó a pagar el mínimo en pesos o en dólares" };
    case "MOVED": return { label: "Pasó a otra tarjeta", tone: "plain", title: "Esa tarjeta se dejó de usar y el saldo pasó a otra" };
    case "ZERO": return { label: "Sin deuda", tone: "good", title: "El resumen vino en cero" };
    case "OPEN": return s.due && s.due < today
      ? { label: "Sin confirmar", tone: "plain", title: "Ya venció, pero todavía no llegó el resumen siguiente, que es donde figura el pago" }
      : { label: "Por pagar", tone: "plain", title: "El pago va a figurar en el resumen siguiente" };
    default: return { label: "No se sabe", tone: "plain", title: "Falta el resumen siguiente, que es donde figura el pago" };
  }
}

export interface DebtRow { month: string; total: TwoCur; paid: TwoCur | null; left: TwoCur | null; interest: TwoCur | null; list: CardStatement[]; unknown: string[]; bad: CardStatement[] }
const add = (a: TwoCur, b: TwoCur): TwoCur => ({ uyu: a.uyu + b.uyu, usd: a.usd + b.usd });
/** Suma lo que se sabe; si no se sabe nada, null. */
const addKnown = (a: TwoCur | null, b: TwoCur | null) => (a && b ? add(a, b) : a ?? b);

/** Los resúmenes juntados por mes. Los que no se sabe cuánto se pagó suman solo en el total, y van en `unknown`; si no se sabe de ninguno, null (no cero). */
export function debtByMonth(list: CardStatement[]): DebtRow[] {
  const zero = { uyu: 0, usd: 0 };
  const m = new Map<string, DebtRow>();
  for (const s of list) {
    const r = m.get(s.month) ?? { month: s.month, total: zero, paid: null, left: null, interest: null, list: [], unknown: [], bad: [] };
    m.set(s.month, {
      month: s.month, total: add(r.total, s.total), paid: addKnown(r.paid, s.paid), left: addKnown(r.left, s.left), interest: addKnown(r.interest, s.interest),
      list: [...r.list, s],
      unknown: s.status === "OPEN" || s.status === "UNKNOWN" ? [...r.unknown, s.card] : r.unknown,
      bad: s.status === "LATE" || s.status === "BELOW_MIN" ? [...r.bad, s] : r.bad,
    });
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export const afapTotals = (points: AfapPoint[]) => points.reduce((s, p) => ({ contributed: s.contributed + p.contributed, gain: s.gain + p.gain, fees: s.fees + p.fees }), { contributed: 0, gain: 0, fees: 0 });

/** Con el ojito cerrado: tapa los montos (con $, o de 4 cifras o más) de un texto libre (nota, título, nombre de archivo). */
export const maskNumbers = (s: string) => s.replace(/(\$\s?)\d[\d.,]*\d|(\$\s?)\d|\d(?:[.,]?\d){3,}/g, (_, a, b) => `${a ?? b ?? ""}••••`);

/** "2026-06-30" → «30 de junio de 2026». */
export const longDate = (iso: string) => `${Number(iso.slice(8, 10))} de ${MONTHS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
/** "2026-06-30" → «30/6/2026». */
export const shortDate = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}`;
