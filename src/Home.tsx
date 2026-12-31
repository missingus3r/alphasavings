// Pantalla Ahorros del escritorio. Identidad propia (no copia al celular): una libreta contable.
// Lo memorable es la franja: todo lo ahorrado en una banda que muestra qué parte es fondo de
// emergencia, qué parte le toca a cada meta y qué queda libre. El resto son filas alineadas.
import { createMemo, createRoot, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as c from "./calc";
import type { Account, Currency, Goal, LoanCurrency } from "./model";
import { KIND_LABEL, SYMBOL } from "./model";
import {
  bankOpen, closedAccounts, closedOpen, compact, config, data, goalsFolded, hidden, rate, saveSavingsStart, sortedAccounts, sortedGoals, today, toast,
  toggleBank, toggleClosedOpen, toggleCompact, toggleGoalsFolded, usd,
} from "./store";
import { onColor } from "./themes";
import { open } from "./ui";
import { NoteLine } from "./Note";

export const other = (cur: Currency): Currency => (cur === "UYU" ? "USD" : "UYU");

/** Montos con el ojito: tapados si se eligió ocultarlos. */
export const money = (v: number, cur: Currency) => (hidden() ? `${SYMBOL[cur]} ••••` : c.money(v, cur));
export const signed = (v: number, cur: Currency) => (hidden() ? `${v >= 0 ? "+" : "−"}${SYMBOL[cur]} ••••` : c.signedMoney(v, cur));
/** El monto en la otra moneda, para mostrarlo chico debajo. */
const inOther = (v: number, cur: Currency) => money(c.convert(v, cur, other(cur), usd()), other(cur));

/** Monto en su moneda y, chico, en la otra. */
export function Both(props: { v: number; cur: Currency; signed?: boolean }) {
  const fmt = (v: number, cur: Currency) => (props.signed ? signed(v, cur) : money(v, cur));
  return (
    <span class="both">
      <b class="num">{fmt(props.v, props.cur)}</b>
      <small class="num">{fmt(c.convert(props.v, props.cur, other(props.cur), usd()), other(props.cur))}</small>
    </span>
  );
}

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copiado: ${text}`);
  } catch {
    toast("No se pudo copiar", "error");
  }
}

/** Pesos en azul, dólares en verde (iguales en todos los temas, como el celular); la UI, de los préstamos, en violeta. */
const CUR_COLOR: Record<LoanCurrency, string> = { UYU: "#2F7DE1", USD: "#239B56", UI: "#7A4FC9" };
export function CurrencyTag(props: { cur: LoanCurrency }) {
  return <span class="cur-tag" style={{ background: CUR_COLOR[props.cur], color: onColor(CUR_COLOR[props.cur]) }}>{props.cur}</span>;
}

// ---- Íconos (dibujos de Material).
const PATHS = {
  up: "M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z",
  down: "M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z",
  sort: "M16,17.01V10h-2v7.01h-3L15,21l4,-3.99h-3zM9,3L5,6.99h3V14h2V6.99h3L9,3z",
  grid: "M3,3v8h8V3H3zM9,9H5V5h4V9zM3,13v8h8v-8H3zM9,19H5v-4h4V19zM13,3v8h8V3H13zM19,9h-4V5h4V9zM13,13v8h8v-8H13zM19,19h-4v-4h4V19z",
  list: "M3,13h2v-2H3v2zM3,17h2v-2H3v2zM3,9h2V7H3v2zM7,13h14v-2H7v2zM7,17h14v-2H7v2zM7,7v2h14V7H7z",
};
export function Icon(props: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={props.size ?? 20} height={props.size ?? 20} aria-hidden="true" class="ico">
      <path d={props.d} />
    </svg>
  );
}
function IconBtn(props: { d: string; title: string; onClick: () => void }) {
  return (
    <button type="button" class="icon-btn" title={props.title} aria-label={props.title} onClick={(e) => { e.stopPropagation(); props.onClick(); }}>
      <Icon d={props.d} />
    </button>
  );
}

function SectionHead(props: { title: string; note?: string; add: string; onAdd: () => void; onSort?: () => void; tools?: JSX.Element }) {
  return (
    <div class="ledger-head">
      <h2>{props.title}</h2>
      <Show when={props.note}><span class="ledger-note">{props.note}</span></Show>
      <span class="grow" />
      {props.tools}
      <Show when={props.onSort}><IconBtn d={PATHS.sort} title="Ordenar" onClick={props.onSort!} /></Show>
      <button type="button" class="btn add" onClick={props.onAdd}>{props.add}</button>
    </div>
  );
}

// ---- La franja: cómo se reparte lo ahorrado.

interface Segment {
  key: string;
  label: string;
  /** En pesos. */
  value: number;
  kind: "fund" | "goal" | "free" | "account";
  /** 0 = el más fuerte. */
  step: number;
  onClick?: () => void;
}

/**
 * Con fondo de emergencia o metas con %, la franja es el reparto (fondo, cada meta por prioridad,
 * todo repartido, sin resto). Si no hay nada de eso, muestra en qué cuentas está la plata.
 */
function segments(): { split: boolean; list: Segment[] } {
  const cfg = config();
  const seq = c.goalSplit(data) === "SEQUENTIAL";
  const pooled = seq ? sortedGoals() : c.pooled(data);
  if (cfg.emergencyPct > 0 || pooled.length) {
    const fund = c.emergency(data, "UYU", usd(), today(), cfg.emergencyPct, cfg.floorPct);
    const alloc = seq ? c.sequential(data, usd(), today(), cfg.emergencyPct, cfg.floorPct).goals : c.allocate(data, usd(), cfg.emergencyPct, cfg.floorPct, today()).goals;
    const list: Segment[] = [];
    if (cfg.emergencyPct > 0) list.push({ key: "fund", label: `Fondo de emergencia (${c.number(cfg.emergencyPct)} %)`, value: fund, kind: "fund", step: 0, onClick: () => open({ type: "emergency" }) });
    pooled.forEach((g, i) => {
      const prio = sortedGoals().findIndex((x) => x.id === g.id) + 1;
      list.push({ key: g.id, label: `${prio}. ${g.name}`, value: Math.max(0, alloc[g.id] ?? 0), kind: "goal", step: i, onClick: () => open({ type: "goal", id: g.id }) });
    });
    // Lo que no le toca a nadie (sin metas en el reparto, o secuencial con todas cumplidas) se muestra como libre.
    if (!pooled.length || seq) {
      const free = c.total(data, "UYU", usd(), today()) - fund - (seq ? Object.values(alloc).reduce((s, v) => s + v, 0) : 0);
      if (free > 0.005) list.push({ key: "free", label: "Libre (sin metas con %)", value: free, kind: "free", step: 0 });
    }
    return { split: true, list };
  }
  return {
    split: false,
    list: sortedAccounts().map((a, i) => ({ key: a.id, label: a.bank, value: Math.max(0, c.convert(c.value(a, data.movements, today()), a.currency, "UYU", usd())), kind: "account" as const, step: i, onClick: () => open({ type: "detail", id: a.id }) })),
  };
}

/** Cada meta o cuenta con un tono del acento, del más fuerte al más suave. */
const tone = (s: Segment) => (s.kind === "goal" || s.kind === "account" ? `color-mix(in srgb, var(--accent) ${Math.max(26, 100 - s.step * 34)}%, var(--surface2))` : undefined);

function Band() {
  const seg = createMemo(segments);
  const sum = () => seg().list.reduce((s, x) => s + x.value, 0);
  const missing = () => c.emergencyMissing(data, "UYU", usd(), today(), config().emergencyPct, config().floorPct);
  return (
    <Show when={sum() > 0.5}>
      <div class="band" role="img" aria-label={seg().split ? "Cómo se reparte lo ahorrado" : "En qué cuentas está lo ahorrado"}>
        <For each={seg().list.filter((s) => s.value > 0.005)}>
          {(s) => <i class={`seg-${s.kind}`} style={{ "flex-grow": s.value, background: tone(s) }} title={`${s.label}: ${money(s.value, "UYU")}`} />}
        </For>
      </div>
      <ul class="legend">
        <For each={seg().list}>
          {(s) => (
            <li>
              <button type="button" class="legend-item" disabled={!s.onClick} onClick={() => s.onClick?.()}>
                <i class={`swatch seg-${s.kind}`} style={{ background: tone(s) }} />
                <span class="legend-label">{s.label}</span>
                <b class="num">{money(s.value, "UYU")}</b>
                <span class="legend-pct num">{sum() > 0 ? `${Math.round((s.value / sum()) * 100)} %` : ""}</span>
              </button>
            </li>
          )}
        </For>
        <Show when={!seg().split}>
          <li><button type="button" class="legend-item legend-add" onClick={() => open({ type: "emergency" })}>Apartar un fondo de emergencia</button></li>
        </Show>
      </ul>
      <Show when={seg().split && missing() > 0.5}>
        <p class="band-warn">Al fondo le faltan {money(missing(), "UYU")}. Se completa con lo que sobre de los próximos ingresos, después de la cuota del mes de cada meta.</p>
      </Show>
    </Show>
  );
}

function Hero() {
  const live = () => data.accounts.filter((a) => !a.deleted);
  const uyu = () => c.total(data, "UYU", usd(), today());
  const inCur = (cur: Currency) => live().filter((a) => a.currency === cur).reduce((s, a) => s + c.value(a, data.movements, today()), 0);
  const earned = () => live().reduce((s, a) => s + c.convert(c.yieldOf(a, data.movements, today()).earned, a.currency, "UYU", usd()), 0);
  const when = () => (rate() ? new Date(rate()!.at).toLocaleString("es-UY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : null);
  return (
    <section class="hero">
      <div class="hero-total">
        <span class="hero-label">Tenés ahorrado</span>
        <b class="hero-figure num">{money(uyu(), "UYU")}</b>
        <span class="hero-usd num">{money(c.total(data, "USD", usd(), today()), "USD")} al dólar de hoy</span>
        <SinceLine class="hero-since" />
      </div>
      <dl class="hero-facts">
        <dt>En pesos</dt><dd class="num">{money(inCur("UYU"), "UYU")}</dd>
        <dt>En dólares</dt><dd class="num">{money(inCur("USD"), "USD")}</dd>
        <Show when={earned() > 0.004}><dt>Intereses ganados</dt><dd class="num up">{money(earned(), "UYU")}</dd></Show>
        <Show when={config().savingsStart ? c.monthlyAverage(uyu(), config().savingsStart, today()) : null}>
          {(avg) => (<><dt>Promedio por mes</dt><dd class="num">{money(avg(), "UYU")}</dd></>)}
        </Show>
        <dt>Dólar</dt>
        <dd class="num" title={when() ? `open.er-api.com, ${when()}` : "Sin cotización todavía: se usa 40"}>{c.money(usd(), "UYU")}<Show when={!rate()}> aprox.</Show></dd>
      </dl>
      <div class="hero-band"><Band /></div>
    </section>
  );
}

// ---- Metas: una fila por meta, en orden de prioridad.

function GoalRow(props: { g: Goal; priority: number; folded: boolean }) {
  const st = () => c.goal(props.g, data, usd(), today(), config().emergencyPct, config().floorPct);
  const cur = () => props.g.currency;
  const source = () => {
    if (st().filling) return "Se está llenando ahora (reparto secuencial)";
    if (c.goalSplit(data) === "SEQUENTIAL") return st().reached ? "Cubierta en el reparto secuencial" : "Espera su turno en el reparto secuencial";
    if (props.g.percent != null) return `Recibe el ${c.number(props.g.percent)} % de lo ahorrado`;
    if (c.goalSplit(data) === "PERCENT") return "Recibe su parte de lo que falta para 100 %";
    const id = props.g.accountId;
    if (!id) return "Cuenta todas las cuentas";
    const a = data.accounts.find((x) => x.id === id);
    return a ? `Solo cuenta ${a.bank}` : "Su cuenta se borró";
  };
  return (
    <button type="button" class={["goal-row", { reached: st().reached, overdue: st().overdue, folded: props.folded }]} onClick={() => open({ type: "goal", id: props.g.id })} title="Editar la meta">
      <span class="goal-prio num">{props.priority}</span>
      <span class="goal-name">
        <b>{props.g.name || "Meta"}</b>
        <Show when={!props.folded}>
          <small>Para el {c.dateLabel(props.g.deadline)}, {st().daysLeft < 0 ? c.timeLeft(st().daysLeft) : `en ${c.timeLeft(st().daysLeft)}`}</small>
          <small>{source()}</small>
          <NoteLine text={props.g.note ?? ""} title={`Notas de ${props.g.name || "la meta"}`} edit={{ type: "goal", id: props.g.id }} />
        </Show>
      </span>
      <span class="goal-progress">
        <span class="meter"><i style={{ width: `${st().progress * 100}%` }} /></span>
        <b class="num">{Math.trunc(st().progress * 100)} %</b>
      </span>
      <Show when={!props.folded}>
        <span class="goal-money">
          <b class="num">{money(st().saved, cur())}</b>
          <small class="num">de {money(props.g.target, cur())}</small>
        </span>
        <span class="goal-quota">
          <Show when={!st().reached} fallback={<b class="up">Cumplida</b>}>
            <b class="num">{money(st().perMonth, cur())} {st().daysLeft < c.DAYS_PER_MONTH ? "este mes" : "por mes"}</b>
            <Show when={st().daysLeft >= 14}><small class="num">{money(st().perWeek, cur())} por semana</small></Show>
            <small class="num">{inOther(st().perMonth, cur())} por mes</small>
          </Show>
        </span>
      </Show>
    </button>
  );
}

// ---- Cuentas: el libro.

const shortDate = (t: number) => new Date(t).toLocaleDateString("es-UY", { day: "numeric", month: "short" });

/** ¿Plazo fijo vencido que todavía hay que resolver? */
// Los vencidos se calculan una vez por cambio de datos (no por cada fila de la lista).
const expiredIds = createRoot(() => createMemo(() => new Set(c.expiredTerms(data, today()).map((a) => a.id))));
/** Qué color es cada tipo de cuenta (solo los tipos que hay). */
export function KindLegend(props: { accounts: Account[] }) {
  const kinds = () => (["SAVINGS", "TERM", "INVEST", "STOCKS"] as const).filter((k) => props.accounts.some((a) => a.kind === k));
  return (
    <Show when={kinds().length > 1}>
      <div class="kind-legend">
        <For each={kinds()}>{(k) => <span class={`kind-${k}`}><i />{KIND_LABEL[k]}</span>}</For>
      </div>
    </Show>
  );
}

export const isExpired = (a: Account) => a.kind === "TERM" && expiredIds().has(a.id);

export function ExpiredButton(props: { a: Account }) {
  return (
    <button type="button" class="btn tiny expired-btn" onClick={(e) => { e.stopPropagation(); open({ type: "expired", id: props.a.id }); }}>
      Vencido el {c.dateLabel(props.a.endDate)}: decidir
    </button>
  );
}

/** Saldo de un banco por moneda: «$ X · US$ Y» (solo las monedas que tiene). */
export function bankTotal(accounts: Account[]): string {
  const sum = (cur: Currency) => accounts.filter((a) => a.currency === cur).reduce((s, a) => s + c.value(a, data.movements, today()), 0);
  const has = (cur: Currency) => accounts.some((a) => a.currency === cur);
  return (["UYU", "USD"] as Currency[]).filter(has).map((cur) => money(sum(cur), cur)).join(" · ");
}

/** Cuentas cerradas, plegadas al final de «Cuentas». */
export function ClosedSection() {
  const list = createMemo(closedAccounts);
  return (
    <Show when={list().length}>
      <div class="closed">
        <button type="button" class="closed-head" aria-expanded={closedOpen() ? "true" : "false"} onClick={toggleClosedOpen}>
          <Icon d={closedOpen() ? PATHS.up : PATHS.down} />
          <span>Cerradas ({list().length})</span>
        </button>
        <Show when={closedOpen()}>
          <div class="closed-list">
            <For each={list()}>
              {(a) => (
                <button type="button" class="closed-row" title="Ver el historial" onClick={() => open({ type: "detail", id: a.id })}>
                  <b>{a.bank || "Cuenta"}</b>
                  <CurrencyTag cur={a.currency} />
                  <span class="muted">{KIND_LABEL[a.kind] ?? a.kind}</span>
                  <span class="grow" />
                  <small class="muted">Cerrada el {new Date(a.closedAt!).toLocaleDateString("es-UY")}</small>
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  );
}

/** Las acciones de una cuenta de tipo Acciones: lo invertido, la ganancia y cada una con su resultado. Lo usan las dos pantallas y el detalle. */
export function StockLines(props: { a: Account }) {
  const y = () => c.yieldOf(props.a, data.movements, today());
  const cur = () => props.a.currency;
  return (
    <>
      <small class="muted">Acciones, invertido {money(y().capital, cur())}</small>
      <span class="tag-est" title="Lo que valen hoy menos lo que se pagó">Ganancia <b class="num">{signed(y().earned, cur())}</b>
        <Show when={y().capital > 0}> ({c.percent((y().earned / y().capital) * 100)})</Show></span>
      <For each={props.a.holdings ?? []}>{(h) => {
        // Funciones y no valores: el celular actualiza `value` con el precio en vivo y la fila sigue siendo la misma.
        const gain = () => (h.value || 0) - (h.invested || 0);
        const live = () => !!h.ticker && (h.shares ?? 0) > 0;
        return (
          <small class={{ up: gain() >= 0, down: gain() < 0 }} title={live() ? "El celular lo actualiza con el precio en vivo" : "Se actualiza a mano"}>
            {h.name}{live() ? ` · ${c.number(h.shares!)} acc. · en vivo` : ""} · <span class="num">{money(h.value || 0, cur())}</span> (<span class="num">{signed(gain(), cur())}</span>
            <Show when={(h.invested || 0) > 0}>, {c.percent((gain() / h.invested) * 100)}</Show>)
          </small>
        );
      }}</For>
    </>
  );
}

/** Encabezado de un banco (con una o varias cuentas): se toca para abrir o cerrar. */
export function BankHead(props: { group: c.BankGroup; class?: string }) {
  const expired = () => props.group.accounts.some(isExpired);
  return (
    <button type="button" class={`bank-head ${props.class ?? ""}`} aria-expanded={bankOpen(props.group.key) ? "true" : "false"} onClick={() => toggleBank(props.group.key)}>
      <Icon d={bankOpen(props.group.key) ? PATHS.up : PATHS.down} />
      <b class="bank-name">{props.group.bank || "Sin banco"}</b>
      <span class="muted">{props.group.accounts.length === 1 ? "1 cuenta" : `${props.group.accounts.length} cuentas`}</span>
      <Show when={expired()}><span class="bank-warn">Vencido</span></Show>
      <span class="grow" />
      <b class="num bank-total">{bankTotal(props.group.accounts)}</b>
    </button>
  );
}

/** Debajo del valor: tipo, tasa, interés ganado y vencimiento (plazo fijo) o ganancia (inversión). Lo usa también el detalle. */
export function YieldLines(props: { a: Account }) {
  const y = () => c.yieldOf(props.a, data.movements, today());
  const cur = () => props.a.currency;
  const left = () => {
    const d = y().daysToEnd;
    return d === null ? "" : d > 0 ? `en ${d} ${d === 1 ? "día" : "días"}` : "vencido";
  };
  return (
    <>
    <Show when={c.isClosed(props.a)}>
      <small class="muted">{KIND_LABEL[props.a.kind]} cerrado el {new Date(props.a.closedAt!).toLocaleDateString("es-UY")}</small>
    </Show>
    <Show when={props.a.kind === "STOCKS" && !c.isClosed(props.a)}><StockLines a={props.a} /></Show>
    <Show when={props.a.kind !== "SAVINGS" && props.a.kind !== "STOCKS" && !c.isClosed(props.a)}>
      <small class="muted">{KIND_LABEL[props.a.kind]} al {c.number(props.a.rate)} % anual{props.a.kind === "INVEST" ? (c.isCompound(props.a) ? ", compuesto" : ", simple") : ""}, capital {money(y().capital, cur())}</small>
      <Show when={props.a.kind === "TERM"} fallback={<span class="tag-est" title="Lo que habría rendido hasta hoy según la tasa: no es un ingreso">Ganancia estimada <b class="num">{signed(y().earned, cur())}</b></span>}>
        <span class="tag-est" title="El interés que generó hasta hoy, según la tasa: se suma al capital al extender o cerrar">Interés ganado <b class="num">{signed(y().earned, cur())}</b>, al vencer <b class="num">{signed(y().atEnd ?? 0, cur())}</b></span>
        <Show when={isExpired(props.a)} fallback={
          <small class={{ "accent-text": (y().daysToEnd ?? 1) <= 0, muted: (y().daysToEnd ?? 1) > 0 }}>
            Vence el {props.a.endDate ? c.dateLabel(props.a.endDate) : "(sin fecha)"}{left() ? `, ${left()}` : ""}
          </small>
        }>
          <ExpiredButton a={props.a} />
        </Show>
      </Show>
    </Show>
    </>
  );
}

function AccountRow(props: { a: Account }) {
  const y = () => c.yieldOf(props.a, data.movements, today());
  const last = () => c.lastChange(props.a.id, data.movements);
  const openDetail = () => open({ type: "detail", id: props.a.id });
  return (
    <div class={[`acct-row kind-${props.a.kind}`, { compact: compact() }]} role="button" tabindex={0} title="Ver los movimientos" onClick={openDetail} onKeyDown={(e) => e.target === e.currentTarget && e.key === "Enter" && openDetail()}>
      <span class="acct-id">
        <span class="acct-bank"><b>{props.a.bank || "Cuenta"}</b><CurrencyTag cur={props.a.currency} /></span>
        <Show when={!compact()}>
          <span class="acct-sub">
            <span>{KIND_LABEL[props.a.kind] ?? props.a.kind}</span>
            <Show when={props.a.number}>
              <button type="button" class="acct-number" title="Copiar el número" onClick={(e) => { e.stopPropagation(); copy(props.a.number); }}>
                <span class="num">{props.a.number}</span><span class="accent-text">Copiar</span>
              </button>
            </Show>
          </span>
        </Show>
      </span>
      <Show when={!compact()}>
        <span class="acct-detail">
          <YieldLines a={props.a} />
          <Show when={props.a.kind !== "STOCKS"}><Show when={last()} fallback={<small class="muted">Sin movimientos todavía</small>}>
            {(l) => (
              <small class={{ up: l().movement.amount >= 0, down: l().movement.amount < 0 }}>
                Último: <span class="num">{signed(l().movement.amount, props.a.currency)}</span>
                <Show when={l().pct !== null}> ({c.percent(l().pct!)})</Show>, el {shortDate(l().movement.at)}
              </small>
            )}
          </Show></Show>
        </span>
      </Show>
      <span class="acct-value">
        <b class="num">{money(y().value, props.a.currency)}</b>
        <small class="num">{inOther(y().value, props.a.currency)}</small>
      </span>
      <Show when={!compact()}>
        <span class="acct-actions">
          {/* Acciones: sin botones; el valor de las que tienen símbolo lo actualiza el celular con el precio en vivo. */}
          <Show when={props.a.kind !== "STOCKS"}>
            <button type="button" class="btn row-in" onClick={(e) => { e.stopPropagation(); open({ type: "movement", accountId: props.a.id, kind: "IN" }); }}>Ingresar</button>
            <button type="button" class="btn row-out" onClick={(e) => { e.stopPropagation(); open({ type: "movement", accountId: props.a.id, kind: "OUT" }); }}>Sacar</button>
          </Show>
        </span>
      </Show>
    </div>
  );
}

/**
 * «Ahorrando desde el 21/05/2026, hace 6 meses»: se toca para cambiar la fecha ahí mismo (se cierra al guardar,
 * con «Listo» o con Escape; sin cierre al salir del campo, porque el calendario nativo podría cerrarlo). Sin fecha muestra «¿Desde cuándo ahorrás?». La misma fecha está en Ajustes.
 */
export function SinceLine(props: { class: string }) {
  const [editing, setEditing] = createSignal(false);
  const start = () => config().savingsStart ?? "";
  let input: HTMLInputElement | undefined;
  const save = async (v: string) => {
    if (!(await saveSavingsStart(v || null)) && input) input.value = start();
    else setEditing(false);
  };
  return (
    <Show
      when={editing()}
      fallback={
        <button type="button" class={`since-line ${props.class}`} title="Cambiar desde cuándo ahorrás" onClick={() => setEditing(true)}>
          {start() ? `Ahorrando desde el ${c.dateLabel(start())}, ${c.agoLabel(start(), today())}` : "¿Desde cuándo ahorrás?"}
        </button>
      }
    >
      <span class={`since-edit ${props.class}`}>
        Ahorrando desde
        <input
          ref={(el) => { input = el; queueMicrotask(() => el.focus()); }}
          type="date"
          class="num"
          value={start()}
          max={today()}
          onChange={(e) => void save(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        />
        <Show when={start()}>
          <button type="button" class="btn since-btn" onClick={() => void save("")}>Quitar</button>
        </Show>
        <button type="button" class="btn since-btn" onClick={() => setEditing(false)}>Listo</button>
      </span>
    </Show>
  );
}

export function Home() {
  const accounts = createMemo(sortedAccounts);
  const goals = createMemo(sortedGoals);
  const assigned = () => c.assignedPercent(goals());
  return (
    <div class="home modern">
      <Hero />
      <section class="ledger">
        <SectionHead
          title="Metas"
          note={goals().length > 1 ? "en orden de prioridad" : undefined}
          add="Nueva meta"
          onAdd={() => open({ type: "goal", id: null })}
          onSort={goals().length > 1 ? () => open({ type: "reorder", what: "goals" }) : undefined}
          tools={<Show when={goals().length}><IconBtn d={goalsFolded() ? PATHS.down : PATHS.up} title={goalsFolded() ? "Mostrar el detalle de las metas" : "Mostrar solo el avance"} onClick={toggleGoalsFolded} /></Show>}
        />
        <Show when={assigned() > 100.005}>
          <p class="ledger-warn">Las metas tienen asignado el {c.number(assigned())} % de lo ahorrado: entre todas no pueden pasar de 100 %.</p>
        </Show>
        <Show when={goals().length} fallback={<p class="ledger-empty">Poné una meta, por ejemplo US$ 5.000 para diciembre, y acá vas a ver cuánto ahorrar por mes y por semana.</p>}>
          <div class="rows"><For each={goals()}>{(g, i) => <GoalRow g={g} priority={i() + 1} folded={goalsFolded()} />}</For></div>
        </Show>
      </section>
      <section class="ledger">
        <SectionHead
          title="Cuentas"
          add="Nueva cuenta"
          onAdd={() => open({ type: "account", id: null })}
          onSort={accounts().length > 1 ? () => open({ type: "reorder", what: "accounts" }) : undefined}
          tools={<Show when={accounts().length}><IconBtn d={compact() ? PATHS.list : PATHS.grid} title={compact() ? "Mostrar el detalle de las cuentas" : "Mostrar solo los saldos"} onClick={toggleCompact} /></Show>}
        />
        <Show when={accounts().length} fallback={<p class="ledger-empty">Agregá tu primera caja de ahorro, plazo fijo o inversión: el banco o la billetera, el número y la moneda.</p>}>
          <KindLegend accounts={accounts()} />
          <div class={["rows", { "rows-compact": compact() }]}>
            <For each={c.groupByBank(accounts())}>
              {(g) => (
                // Cada banco va plegado, aunque tenga una sola cuenta (igual que el celular 0.8.1).
                <div class={["bank-group", { open: bankOpen(g.key) }]}>
                  <BankHead group={g} />
                  <Show when={bankOpen(g.key)}>
                    <div class={["bank-children", { "rows-compact": compact() }]}><For each={g.accounts}>{(a) => <AccountRow a={a} />}</For></div>
                  </Show>
                </div>
              )}
            </For>
          </div>
        </Show>
        <ClosedSection />
      </section>
    </div>
  );
}
