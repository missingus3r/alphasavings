// Pestaña Gastos: los gastos recurrentes con el mismo estilo de libreta que Ahorros. Arriba el total del mes
// (pasado a pesos y a dólares, y lo de cada moneda por separado) con la franja por tipo; después la lista
// del mes, todos los gastos, las métricas del año y el histórico mes a mes.
import { createMemo, createRoot, createSignal, deep, For, Show, snapshot } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as c from "./calc";
import { debtByMonth, shortDate, statementTag } from "./documents";
import * as x from "./expenses";
import { CurrencyTag, Icon, money } from "./Home";
import { numberIn, withLoans } from "./loans";
import type { CardStatement, Currency, Expense, Snapshot, TwoCur } from "./model";
import { data, endedOpen, expFolded, expMonth, metrics, rate, setExpMonth, setPayment, toggleEndedOpen, toggleExpFolded, today, usd } from "./store";
import { type Dialog, open } from "./ui";
import { NoteLine } from "./Note";

const PATHS = {
  prev: "M15.41,7.41L14,6l-6,6 6,6 1.41,-1.41L10.83,12z",
  next: "M10,6L8.59,7.41 13.17,12l-4.58,4.59L10,18l6,-6z",
  up: "M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z",
  down: "M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z",
};

/** Monto con «~» si es aproximado. */
const amountOf = (v: number, cur: Currency, approx: boolean) => `${approx ? "~" : ""}${money(v, cur)}`;
const otherOf = (v: number, cur: Currency) => {
  const to: Currency = cur === "UYU" ? "USD" : "UYU";
  return money(c.convert(v, cur, to, usd()), to);
};

/**
 * Los gastos como datos planos, para las cuentas del año y del histórico. Esas cuentas leen cada campo de
 * cada gasto en cada mes: leídas del store, Solid 2 las suscribe a miles de campos sueltos (aviso HUGE_FAN_IN).
 * `deep` sigue cada registro con un solo nodo, y `snapshot` da la copia plana sin suscribirse campo por campo.
 */
const expData = createRoot(() => createMemo((): Snapshot => {
  deep(data.expenses);
  deep(data.payments);
  deep(data.expenseLists);
  deep(data.loans);
  // Las cuotas de los préstamos cuentan como un gasto más.
  return withLoans(snapshot(data), today());
}));

/** Color de un tipo: su lugar fijo en la paleta, o gris («Otros»). */
const slots = createRoot(() => createMemo(() => x.categorySlots(expData(), usd())));
const catColor = (cat: string) => {
  const i = slots().get(cat);
  return i === undefined ? "var(--dim)" : `var(--cat-${i})`;
};

function Swatch(props: { cat: string }) {
  return <i class="swatch" style={{ background: catColor(props.cat) }} />;
}

/** Encabezado de sección. Con `fold`, el título pliega y despliega la sección (y se recuerda). */
export function Head(props: { title: string; note?: string; fold?: string; children?: JSX.Element }) {
  return (
    <div class="ledger-head">
      <Show when={props.fold} fallback={<h2>{props.title}</h2>}>
        {(key) => (
          <h2>
            <button type="button" class="fold-head" aria-expanded={!expFolded(key()) ? "true" : "false"} title={expFolded(key()) ? "Mostrar la sección" : "Plegar la sección"} onClick={() => toggleExpFolded(key())}>
              <Icon d={expFolded(key()) ? PATHS.down : PATHS.up} />
              {props.title}
            </button>
          </h2>
        )}
      </Show>
      <Show when={props.note}><span class="ledger-note">{props.note}</span></Show>
      <span class="grow" />
      {props.children}
    </div>
  );
}

// ---- Arriba: el total del mes y la franja por tipo.

function MonthNav() {
  const now = () => x.monthOf(today());
  return (
    <div class="month-nav">
      <button type="button" class="icon-btn" title="Mes anterior" aria-label="Mes anterior" onClick={() => setExpMonth(x.addMonths(expMonth(), -1))}><Icon d={PATHS.prev} /></button>
      <span class="month-name">{x.monthLabel(expMonth())}</span>
      <button type="button" class="icon-btn" title="Mes siguiente" aria-label="Mes siguiente" onClick={() => setExpMonth(x.addMonths(expMonth(), 1))}><Icon d={PATHS.next} /></button>
      <Show when={expMonth() !== now()}><button type="button" class="btn tiny" onClick={() => setExpMonth(now())}>Volver a este mes</button></Show>
    </div>
  );
}

function Hero(props: { t: x.Totals; year: x.Totals; yearName: string; avg: number; list: x.Entry[]; filter: string | null; onFilter: (k: string | null) => void }) {
  const cats = createMemo(() => x.groupBy(props.list, (e) => x.categoryOf(e.expense), usd()));
  const when = () => (rate() ? new Date(rate()!.at).toLocaleString("es-UY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : null);
  return (
    <section class="hero">
      <div class="hero-total">
        <MonthNav />
        <span class="hero-label">Gastos del mes, todo pasado a pesos</span>
        <b class="hero-figure num">{money(props.t.inUYU, "UYU")}</b>
        <span class="hero-usd num">{money(props.t.inUSD, "USD")} todo pasado a dólares</span>
      </div>
      <dl class="hero-facts">
        <dt>Gastos en pesos</dt><dd class="num">{money(props.t.uyu, "UYU")}</dd>
        <dt>Gastos en dólares</dt><dd class="num">{money(props.t.usd, "USD")}</dd>
        <dt>Ya pagado</dt><dd class="num up">{money(props.t.paid, "UYU")}</dd>
        <dt>Falta pagar</dt><dd class={["num", { down: props.t.late > 0.5 }]} title="Incluye lo automático que todavía no se cobró">{money(props.t.pending, "UYU")}</dd>
        <dt>En {props.yearName}</dt><dd class="num">{money(props.year.inUYU, "UYU")}</dd>
        <dt>Promedio por mes</dt><dd class="num" title="Entre los meses del año que tienen gastos">{money(props.avg, "UYU")}</dd>
        <dt>Dólar</dt>
        <dd class="num" title={when() ? `open.er-api.com, ${when()}` : "Sin cotización todavía: se usa 40"}>{c.money(usd(), "UYU")}<Show when={!rate()}> aprox.</Show></dd>
      </dl>
      <div class="hero-band">
        <Show when={props.t.inUYU > 0.5}>
          <div class="band" role="img" aria-label="Gastos del mes por tipo">
            <For each={cats()} keyed={(s) => s.key}>
              {(s) => <i style={{ "flex-grow": s().value, background: catColor(s().key), opacity: props.filter && props.filter !== s().key ? 0.25 : 1 }} title={`${s().key}: ${money(s().value, "UYU")} (${Math.round(s().share * 100)} %)`} />}
            </For>
          </div>
          <ul class="legend">
            <For each={cats()} keyed={(s) => s.key}>
              {(s) => (
                <li>
                  <button type="button" class={["legend-item", { dimmed: !!props.filter && props.filter !== s().key }]} title={props.filter === s().key ? "Mostrar todos" : `Ver solo ${s().key}`} onClick={() => props.onFilter(props.filter === s().key ? null : s().key)}>
                    <Swatch cat={s().key} />
                    <span class="legend-label">{s().key}</span>
                    <b class="num">{money(s().value, "UYU")}</b>
                    <span class="legend-pct num">{Math.round(s().share * 100)} %</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
    </section>
  );
}

// ---- La lista del mes.

function StateCell(props: { e: x.Entry }) {
  const mark = (ev: MouseEvent) => {
    ev.stopPropagation();
    setPayment(props.e.expense.id, props.e.month, "PAID", props.e.amount, props.e.currency);
  };
  const due = () => x.dueDay(props.e.expense.day);
  return (
    <span class="exp-state">
      {(() => {
        switch (props.e.state) {
          case "paid":
            return <span class="state-pill state-paid">Pagado el {new Date(props.e.payment!.at).toLocaleDateString("es-UY", { day: "numeric", month: "short" })}</span>;
          case "auto":
            return <span class="state-pill state-auto">Cobrado</span>;
          case "skipped":
            return <span class="state-pill state-skipped">No se pagó</span>;
          case "upcoming":
            return <span class="state-pill state-upcoming">{due() && props.e.month === x.monthOf(today()) ? `Se cobra el ${due()}` : "Más adelante"}</span>;
          default:
            return (
              <>
                <Show when={props.e.state === "late"}><span class="state-pill state-late">Atrasado</span></Show>
                <button type="button" class="btn tiny pay-btn" onClick={mark}>Marcar pagado</button>
              </>
            );
        }
      })()}
    </span>
  );
}

function EntryRow(props: { e: x.Entry }) {
  const ex = () => props.e.expense;
  const differs = () => props.e.state === "paid" && (props.e.amount !== props.e.expected.amount || props.e.currency !== props.e.expected.currency);
  const openIt = () => open({ type: "expenseMonth", id: ex().id, month: props.e.month });
  return (
    <div class={["exp-row", { skipped: props.e.state === "skipped" }]} style={{ "--cat": catColor(x.categoryOf(ex())) }} role="button" tabindex={0} title="Marcar pagado, cambiar el monto de este mes o editar" onClick={openIt} onKeyDown={(ev) => ev.target === ev.currentTarget && ev.key === "Enter" && openIt()}>
      <span class={["exp-day num", { "no-day": x.dueDay(ex().day) === null }]} title={ex().day ? `Día ${ex().day}` : "Sin día fijo"}>
        {x.dueDay(ex().day) ?? "—"}
        <Show when={/\D/.test(ex().day.trim())}><small>{ex().day}</small></Show>
      </span>
      <span class="exp-name">
        <b>{ex().name}</b>
        <small><Swatch cat={x.categoryOf(ex())} />{x.categoryOf(ex())}<Show when={!x.fromCards(ex()) && (ex().freq !== "MONTHLY" || ex().months.length)}> · {x.freqLabel(ex())}</Show><Show when={ex().loan}> · {numberIn(ex(), props.e.month)}</Show></small>
      </span>
      <span class="exp-how">
        <b>{x.howOf(ex())}</b>
        <small class={{ dim: !ex().paidWith }}>{x.paidWithOf(ex())}</small>
      </span>
      <span class="exp-amount">
        <span class="row"><CurrencyTag cur={props.e.currency} /><b class="num">{amountOf(props.e.amount, props.e.currency, props.e.approx)}</b></span>
        <small class="num">{differs() ? `previsto ${money(props.e.expected.amount, props.e.expected.currency)}` : otherOf(props.e.amount, props.e.currency)}</small>
      </span>
      <StateCell e={props.e} />
    </div>
  );
}

type Filter = "all" | "pending" | "auto" | "manual";

// ---- Todos los gastos (la lista de lo que se paga, sin mirar el mes).

/** Recibe el gasto ya encontrado: buscarlo por id en cada campo, con miles de gastos, colgaba la ventana. */
function ExpenseRow(props: { e: Expense }) {
  const e = () => props.e;
  const month = () => x.monthOf(today());
  const edit = (): Dialog => (e().loan ? { type: "loan", id: e().loan!.id } : { type: "expense", id: e().id });
  const notYet = () => x.isMonth(e().from) && e().from > month();
  return (
    <button type="button" class={["exp-row exp-def", { ended: x.isEnded(e(), month()) }]} style={{ "--cat": catColor(x.categoryOf(e())) }} title={e().loan ? "Editar el préstamo" : "Editar el gasto"} onClick={() => open(edit())}>
      <span class={["exp-day num", { "no-day": x.dueDay(e().day) === null }]}>{x.dueDay(e().day) ?? "—"}</span>
      <span class="exp-name">
        <b>{e().name}</b>
        <small>
          {x.freqLabel(e())}
          <Show when={notYet()}> · empieza en {x.monthLabel(e().from)}</Show>
          <Show when={x.isMonth(e().until) && e().freq !== "ONCE"}> · hasta {x.monthLabel(e().until!)}</Show>
        </small>
        <NoteLine text={e().note ?? ""} title={`Notas de ${e().name || "el gasto"}`} edit={edit()} />
      </span>
      <span class="exp-how">
        <b>{e().auto ? "Automático" : "Manual"}</b>
        <small class={{ dim: !e().paidWith }}>{x.paidWithOf(e())}</small>
      </span>
      <span class="exp-amount">
        <span class="row"><CurrencyTag cur={e().currency} /><b class="num">{amountOf(e().amount, e().currency, e().approx || !!e().loan?.estimated.includes(month()))}</b></span>
        <small class="num">{otherOf(e().amount, e().currency)}</small>
      </span>
      <span class="exp-state"><span class="muted per-year">{x.timesPerYear(e()) ? `${money((c.convert(e().amount, e().currency, "UYU", usd()) * x.timesPerYear(e())) / 12, "UYU")} por mes` : "una vez"}</span></span>
    </button>
  );
}

function AllExpenses() {
  const month = () => x.monthOf(today());
  // El histórico de las tarjetas (miles de compras sueltas) no va en esta lista: se ve en cada mes.
  const all = createMemo(() => (expData().expenses ?? []).filter((e) => !e.deleted));
  const live = createMemo(() => all().filter((e) => !x.fromCards(e)));
  const old = () => all().length - live().length;
  const active = createMemo(() => live().filter((e) => !x.isEnded(e, month())));
  const ended = createMemo(() => live().filter((e) => x.isEnded(e, month())));
  const groups = createMemo(() => {
    const m = new Map<string, Expense[]>();
    const sorted = [...active()].sort((a, b) => (x.dueDay(a.day) ?? 99) - (x.dueDay(b.day) ?? 99) || a.name.localeCompare(b.name, "es"));
    for (const e of sorted) m.set(x.categoryOf(e), [...(m.get(x.categoryOf(e)) ?? []), e]);
    // Los tipos en el orden de sus colores (el que más pesa primero).
    return [...m.entries()].sort((a, b) => (slots().get(a[0]) ?? 99) - (slots().get(b[0]) ?? 99) || a[0].localeCompare(b[0], "es"));
  });
  const perMonth = (list: Expense[]) => list.reduce((s, e) => s + (c.convert(e.amount, e.currency, "UYU", usd()) * x.timesPerYear(e)) / 12, 0);
  return (
    <section class="ledger">
      <Head title="Todos los gastos" fold="all" note={live().length ? `${active().length} vigentes, por tipo` : undefined}>
        <button type="button" class="btn ghost" onClick={() => open({ type: "expenseLists" })}>Tipos y tarjetas</button>
        <button type="button" class="btn add" onClick={() => open({ type: "expense", id: null })}>Nuevo gasto</button>
      </Head>
      <Show when={!expFolded("all")}>
      <Show when={live().length} fallback={<p class="ledger-empty">Cargá lo que pagás todos los meses o algunas veces al año: servicios, suscripciones, la cuota del auto. Para cada uno, el monto, la moneda, el día y con qué tarjeta o cuenta.</p>}>
        <For each={groups()}>
          {([cat, list]) => (
            <div class="exp-group">
              <button type="button" class="exp-group-head" aria-expanded={!expFolded(`cat:${cat}`) ? "true" : "false"} title={expFolded(`cat:${cat}`) ? "Mostrar" : "Plegar"} onClick={() => toggleExpFolded(`cat:${cat}`)}>
                <Icon d={expFolded(`cat:${cat}`) ? PATHS.down : PATHS.up} size={18} /><Swatch cat={cat} /><b>{cat}</b><span class="muted">{list.length}</span><span class="grow" /><span class="num muted">{money(perMonth(list), "UYU")} por mes</span>
              </button>
              <Show when={!expFolded(`cat:${cat}`)}><div class="rows"><For each={list} keyed={(e) => e.id}>{(e) => <ExpenseRow e={e()} />}</For></div></Show>
            </div>
          )}
        </For>
        <Show when={ended().length}>
          <div class="closed">
            <button type="button" class="closed-head" aria-expanded={endedOpen() ? "true" : "false"} onClick={toggleEndedOpen}>
              <Icon d={endedOpen() ? PATHS.up : PATHS.down} />
              <span>Dados de baja ({ended().length})</span>
            </button>
            <Show when={endedOpen()}><div class="rows"><For each={ended()} keyed={(e) => e.id}>{(e) => <ExpenseRow e={e()} />}</For></div></Show>
          </div>
        </Show>
      </Show>
      <Show when={old()}><p class="old-note">Además hay {old().toLocaleString("es-UY")} compras viejas de las tarjetas: se ven en cada mes, no en esta lista.</p></Show>
      </Show>
    </section>
  );
}

// ---- Tarjetas del mes: cuánto había que pagar de cada resumen, cuánto se pagó y cuánto quedó.

/** Pesos y, debajo, dólares. */
export function Two(props: { v: TwoCur | null; class?: string }) {
  return (
    <span class={["num two", props.class]}>
      <Show when={props.v} fallback="—">
        {(v) => <><Show when={v().uyu || !v().usd}><span>{money(v().uyu, "UYU")}</span></Show><Show when={v().usd}><span>{money(v().usd, "USD")}</span></Show></>}
      </Show>
    </span>
  );
}
export const some = (v: TwoCur | null) => !!v && (v.uyu > 0 || v.usd > 0);

function StatementRow(props: { s: CardStatement }) {
  const tag = () => statementTag(props.s, today());
  return (
    <div class="hist-tr stmt-tr" role="row">
      <span class="exp-name"><b>{props.s.card}</b><Show when={props.s.due}><small>{props.s.due! < today() ? "venció" : "vence"} el {shortDate(props.s.due!)}</small></Show></span>
      <Two v={props.s.total} />
      <Two v={props.s.min} />
      <Two v={props.s.paid} class="up" />
      <Two v={props.s.left} class={some(props.s.left) ? "down" : ""} />
      <Two v={props.s.interest} />
      <span class="stmt-tag"><span class={["state-pill", { "state-paid": tag().tone === "good", "state-late": tag().tone === "bad" }]} title={tag().title}>{tag().label}</span></span>
    </div>
  );
}

function Statements() {
  const list = createMemo(() => (metrics().find((m) => m.id === "tarjetas" && !m.deleted)?.statements ?? []).filter((s) => s.month === expMonth()));
  const sum = () => debtByMonth(list())[0];
  return (
    <Show when={list().length}>
      <section class="ledger">
        <Head title="Resúmenes de las tarjetas" fold="statements" note="cuánto pagaste de cada uno y cuánto quedó" />
        <Show when={!expFolded("statements")}>
          <div class="hist-table" role="table">
            <div class="hist-tr hist-th stmt-tr" role="row"><span>Tarjeta</span><span>Total</span><span>Mínimo</span><span>Pagaste</span><span>Quedó sin pagar</span><span title="Lo que te cobraron por lo que quedó sin pagar">Interés</span><span>Estado</span></div>
            <For each={list()} keyed={(s) => s.card}>{(s) => <StatementRow s={s()} />}</For>
            <Show when={list().length > 1 && sum()}>
              {(t) => (
                <div class="hist-tr stmt-tr stmt-sum" role="row">
                  <b>Entre todas</b><Two v={t().total} /><span /><Two v={t().paid} /><Two v={t().left} class={some(t().left) ? "down" : ""} /><Two v={t().interest} /><small class="muted">{t().unknown.length ? `sin contar ${t().unknown.join(" y ")}` : ""}</small>
                </div>
              )}
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  );
}

// ---- Métricas: el año mes a mes (pesos y dólares apilados, en pesos), y cómo se reparte.

function YearChart(props: { rows: x.MonthRow[] }) {
  const [hover, setHover] = createSignal<number | null>(null);
  const max = () => Math.max(1, ...props.rows.map((r) => r.totals.inUYU));
  const now = () => x.monthOf(today());
  const pesosPart = (t: x.Totals) => t.uyu;
  const dollarsPart = (t: x.Totals) => c.convert(t.usd, "USD", "UYU", usd());
  return (
    <div class="chart">
      <div class="chart-legend">
        <span><i style={{ background: "#2F7DE1" }} />Gastos en pesos</span>
        <span><i style={{ background: "#239B56" }} />Gastos en dólares (pasados a pesos)</span>
        <span class="muted">Más claro: lo que viene (previsto)</span>
      </div>
      <div class="bars" onMouseLeave={() => setHover(null)}>
        <For each={props.rows}>
          {(r, i) => (
            <button
              type="button"
              class={["bar-col", { sel: r.month === expMonth(), future: r.month > now() }]}
              onMouseEnter={() => setHover(i())}
              onFocus={() => setHover(i())}
              onBlur={() => setHover(null)}
              onClick={() => setExpMonth(r.month)}
              aria-label={`${x.monthLabel(r.month)}: ${money(r.totals.inUYU, "UYU")}`}
            >
              <span class="bar-stack" style={{ height: `${(r.totals.inUYU / max()) * 100}%` }}>
                <Show when={dollarsPart(r.totals) > 0}><i class="bar-usd" style={{ "flex-grow": dollarsPart(r.totals) }} /></Show>
                <Show when={pesosPart(r.totals) > 0}><i class="bar-uyu" style={{ "flex-grow": pesosPart(r.totals) }} /></Show>
              </span>
              <Show when={r.month === expMonth() && r.totals.inUYU > 0}><b class="bar-value num">{money(r.totals.inUYU, "UYU")}</b></Show>
              <small class="bar-label">{x.MONTHS_SHORT[x.monthNum(r.month) - 1]}</small>
            </button>
          )}
        </For>
        <Show when={hover() !== null && props.rows[hover()!]}>
          {(r) => (
            <div class="chart-tip" style={{ left: `${((hover()! + 0.5) / props.rows.length) * 100}%` }}>
              <b class="num">{money(r().totals.inUYU, "UYU")}</b>
              <span>{x.monthLabel(r().month)}{r().month > now() ? " (previsto)" : ""}</span>
              <span class="tip-row"><i style={{ background: "#2F7DE1" }} /><b class="num">{money(r().totals.uyu, "UYU")}</b> en pesos</span>
              <span class="tip-row"><i style={{ background: "#239B56" }} /><b class="num">{money(r().totals.usd, "USD")}</b> en dólares</span>
              <span class="muted">{r().totals.count} gastos</span>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}

export function ShareList(props: { title: string; items: x.Share[]; color?: (k: string) => string; noCount?: boolean }) {
  return (
    <div class="share">
      <h4>{props.title}</h4>
      <For each={props.items} keyed={(s) => s.key} fallback={<p class="empty">Nada en este período.</p>}>
        {(s) => (
          <div class="share-row">
            <span class="share-name"><Show when={props.color}><i class="swatch" style={{ background: props.color!(s().key) }} /></Show><span class="ellipsis">{s().key}</span><Show when={!props.noCount}><small class="muted">{s().count}</small></Show></span>
            <span class="share-bar"><i style={{ width: `${s().share * 100}%`, background: props.color ? props.color(s().key) : "var(--accent)" }} /></span>
            <b class="num">{money(s().value, "UYU")}</b>
            <span class="num muted share-pct">{Math.round(s().share * 100)} %</span>
          </div>
        )}
      </For>
    </div>
  );
}

function Metrics(props: { year: string; rows: x.MonthRow[]; yearList: x.Entry[]; monthList: x.Entry[]; yt: x.Totals; months: number }) {
  const [period, setPeriod] = createSignal<"month" | "year">("year");
  const list = () => (period() === "year" ? props.yearList : props.monthList);
  const used = () => props.rows.filter((r) => r.totals.count > 0);
  const top = () => [...used()].sort((a, b) => b.totals.inUYU - a.totals.inUYU)[0];
  const low = () => [...used()].sort((a, b) => a.totals.inUYU - b.totals.inUYU)[0];
  const fixed = () => x.groupBy(list(), (e) => (x.fromCards(e.expense) ? "Compras sueltas" : e.expense.freq === "MONTHLY" && !e.expense.months.length ? "Todos los meses" : "Algunos meses"), usd());
  return (
    <section class="ledger">
      <Head title={`Métricas de ${props.year}`} fold="metrics" note="todo pasado a pesos al dólar de hoy">
        <div class={["seg period-seg", { hide: expFolded("metrics") }]}>
          <button type="button" class={{ on: period() === "month" }} onClick={() => setPeriod("month")}>{x.monthLabel(expMonth())}</button>
          <button type="button" class={{ on: period() === "year" }} onClick={() => setPeriod("year")}>Todo {props.year}</button>
        </div>
      </Head>
      <Show when={!expFolded("metrics")}>
      <div class="stats">
        <div><small>Total del año</small><b class="num">{money(props.yt.inUYU, "UYU")}</b><small class="num">{money(props.yt.inUSD, "USD")}</small></div>
        <div><small>Promedio por mes{props.months < 12 ? ` (${props.months} ${props.months === 1 ? "mes" : "meses"} con gastos)` : ""}</small><b class="num">{money(props.yt.inUYU / Math.max(1, props.months), "UYU")}</b><small class="num">{money(props.yt.inUSD / Math.max(1, props.months), "USD")}</small></div>
        <div><small>Mes más caro</small><b class="num">{top() ? money(top()!.totals.inUYU, "UYU") : "—"}</b><small>{top() ? x.monthLabel(top()!.month) : ""}</small></div>
        <div><small>Mes más barato</small><b class="num">{low() ? money(low()!.totals.inUYU, "UYU") : "—"}</b><small>{low() ? x.monthLabel(low()!.month) : ""}</small></div>
      </div>
      <YearChart rows={props.rows} />
      <div class="shares">
        <ShareList title="Por tipo" items={x.groupBy(list(), (e) => x.categoryOf(e.expense), usd())} color={catColor} />
        <ShareList title="Por tarjeta o cuenta" items={x.groupBy(list(), (e) => x.paidWithOf(e.expense), usd())} />
        <ShareList title="Cómo se paga" items={x.groupBy(list(), (e) => x.howOf(e.expense), usd())} />
        <ShareList title="Fijos o eventuales" items={fixed()} />
        <ShareList title="Los que más pesan" noCount items={(() => {
          const t = x.topExpenses(list(), usd(), 6);
          const sum = x.totals(list(), usd()).inUYU;
          return t.map((y) => ({ key: y.expense.name, value: y.value, count: 1, share: sum > 0 ? y.value / sum : 0 }));
        })()} />
      </div>
      </Show>
    </section>
  );
}

// ---- Histórico: mes a mes, desde el primer gasto.

function HistoryTable() {
  const rows = createMemo(() => {
    const first = x.firstMonth(expData());
    if (!first) return [];
    const now = x.monthOf(today());
    const last = expMonth() > now ? expMonth() : now;
    return x.history(expData(), first, last, today(), usd()).reverse();
  });
  return (
    <section class="ledger">
      <Head title="Histórico por mes" fold="history" note="tocá un mes para verlo" />
      <Show when={!expFolded("history")}>
      <Show when={rows().length} fallback={<p class="ledger-empty">Cuando cargues gastos, acá queda el total de cada mes.</p>}>
        <div class="hist-table" role="table">
          <div class="hist-tr hist-th" role="row">
            <span>Mes</span><span>En pesos</span><span>En dólares</span><span>Total en $</span><span>Total en US$</span><span>Pagado</span><span>Falta</span>
          </div>
          <For each={rows()}>
            {(r) => (
              <button type="button" class={["hist-tr", { sel: r.month === expMonth(), future: r.month > x.monthOf(today()) }]} role="row" onClick={() => { setExpMonth(r.month); document.querySelector(".main")?.scrollTo({ top: 0, behavior: "smooth" }); }}>
                <span class="hist-month">{x.monthLabel(r.month)}</span>
                <span class="num">{money(r.totals.uyu, "UYU")}</span>
                <span class="num">{money(r.totals.usd, "USD")}</span>
                <b class="num">{money(r.totals.inUYU, "UYU")}</b>
                <span class="num">{money(r.totals.inUSD, "USD")}</span>
                <span class="num up">{money(r.totals.paid, "UYU")}</span>
                <span class={["num", { down: r.totals.late > 0.5 }]}>{money(r.totals.pending, "UYU")}</span>
              </button>
            )}
          </For>
        </div>
      </Show>
      </Show>
    </section>
  );
}

export function Expenses() {
  const [cat, setCat] = createSignal<string | null>(null);
  const [filter, setFilter] = createSignal<Filter>("all");
  const year = () => expMonth().slice(0, 4);
  const list = createMemo(() => x.entries(expData(), expMonth(), today()));
  const t = createMemo(() => x.totals(list(), usd()));
  const rows = createMemo(() => x.history(expData(), `${year()}-01`, `${year()}-12`, today(), usd()));
  const yearList = createMemo(() => x.entriesBetween(expData(), `${year()}-01`, `${year()}-12`, today()));
  const yt = createMemo(() => x.totals(yearList(), usd()));
  /** Meses del año con gastos: el promedio se saca entre esos (si se empezó a cargar en diciembre, no divide entre 12). */
  const usedMonths = () => Math.max(1, rows().filter((r) => r.totals.count > 0).length);
  const shown = () => list().filter((e) => {
    if (cat() && x.categoryOf(e.expense) !== cat()) return false;
    const f = filter();
    if (f === "pending") return e.state === "due" || e.state === "late" || e.state === "upcoming";
    if (f === "auto") return e.expense.auto;
    if (f === "manual") return !e.expense.auto;
    return true;
  });
  const pendingCount = () => list().filter((e) => e.state === "due" || e.state === "late").length;
  return (
    <div class="home modern expenses">
      <Hero t={t()} year={yt()} yearName={year()} avg={yt().inUYU / usedMonths()} list={list()} filter={cat()} onFilter={setCat} />
      <Statements />
      <section class="ledger">
        <Head title={x.monthLabel(expMonth()).replace(/^./, (l) => l.toUpperCase())} fold="month" note={list().length ? `${list().length} gastos${pendingCount() ? `, ${pendingCount()} para pagar a mano` : ""}` : undefined}>
          <Show when={cat()}><button type="button" class="chip on" title="Mostrar todos los tipos" onClick={() => setCat(null)}>{cat()} ✕</button></Show>
          <div class={["seg filter-seg", { hide: expFolded("month") }]}>
            <For each={[["all", "Todos"], ["pending", "Falta pagar"], ["auto", "Automáticos"], ["manual", "Manuales"]] as [Filter, string][]}>
              {([v, l]) => <button type="button" class={{ on: filter() === v }} onClick={() => setFilter(v)}>{l}</button>}
            </For>
          </div>
          <button type="button" class="btn add" onClick={() => open({ type: "expense", id: null })}>Nuevo gasto</button>
        </Head>
        <Show when={!expFolded("month")}>
        <Show when={list().length} fallback={<p class="ledger-empty">No hay gastos en {x.monthLabel(expMonth())}.</p>}>
          <div class="rows"><For each={shown()} keyed={(e) => e.expense.id} fallback={<p class="ledger-empty">Ninguno con ese filtro.</p>}>{(e) => <EntryRow e={e()} />}</For></div>
        </Show>
        </Show>
      </section>
      <AllExpenses />
      <Metrics year={year()} rows={rows()} yearList={yearList()} monthList={list()} yt={yt()} months={usedMonths()} />
      <HistoryTable />
    </div>
  );
}
