// Pestaña Préstamos: de cada uno, cuánto es la cuota que viene, cuántas van y cuántas quedan (la tira: una casilla por
// cuota), cuánto se pidió, cuánto son los intereses y el valor de cada cuota mes a mes. Las cuentas están en `loans.ts`.
import { createMemo, createRoot, createSignal, deep, For, Show, snapshot } from "solid-js";
import { dateLabel, number } from "./calc";
import { Head } from "./ExpensesPage";
import { monthLabel, monthOf } from "./expenses";
import { CurrencyTag, Icon, money } from "./Home";
import * as l from "./loans";
import type { Loan, LoanCurrency, Snapshot } from "./model";
import { data, expFolded, hidden, setPayment, today, usd } from "./store";
import { open } from "./ui";
import { NoteLine } from "./Note";

const UP = "M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z";
const DOWN = "M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z";

/** Un monto en la moneda del préstamo: «3.000 UI», «US$ 200», «$ 9.000» (con el ojito, tapado). */
export const loanMoney = (v: number, cur: LoanCurrency) => (cur === "UI" ? `${hidden() ? "••••" : number(v)} UI` : money(v, cur));
const pesos = (v: number, estimated = false) => (estimated ? `~ ${whole(v)}` : money(v, "UYU"));
/** Sin centavos: para sumas y lo estimado. */
const whole = (v: number) => money(Math.round(v), "UYU");
const total = (v: number, estimated = false) => `${estimated ? "~ " : ""}${whole(v)}`;
/** La UI lleva cuatro decimales, como la publica el INE. */
const quoteText = (v: number, cur: LoanCurrency) => v.toFixed(cur === "UI" ? 4 : 2).replace(".", ",");
const CUR_NAME: Record<LoanCurrency, string> = { UYU: "en pesos", USD: "en dólares", UI: "en UI" };

/** Copia plana de los datos: las cuentas recorren cada cuota de cada préstamo (ver `expData` en `ExpensesPage`). */
const loanData = createRoot(() => createMemo((): Snapshot => {
  deep(data.loans);
  deep(data.payments);
  return snapshot(data);
}));

interface Row {
  p: Loan;
  s: l.LoanSummary;
}

/** Activos primero, por lo que vence antes; al final, los terminados. */
const rows = createRoot(() => createMemo((): Row[] =>
  l.loansOf(loanData()).map((p) => ({ p, s: l.summary(loanData(), p, today(), usd()) }))
    .sort((a, b) => Number(!a.s.next) - Number(!b.s.next) || (a.s.next?.date ?? b.s.last).localeCompare(b.s.next?.date ?? a.s.last))));

const openMonth = (p: Loan, month: string) => open({ type: "expenseMonth", id: l.expenseId(p.id), month });

/** Cómo se ve cada cuota en la tira y en la tabla. */
const STATE: Record<l.Installment["state"], [css: string, label: string]> = {
  paid: ["done", "Pagada"], auto: ["done", "Pagada"], due: ["next", "Para pagar"], late: ["late", "Atrasada"], skipped: ["late", "No se pagó"], upcoming: ["", "Falta"],
};

/** La tira: una casilla por cuota. Llenas las pagas, vacías las que faltan. */
function Strip(props: { r: Row }) {
  const n = () => props.r.s.rows.length;
  return (
    <div class="strip" role="img" aria-label={`${props.r.s.paid} cuotas pagas de ${props.r.p.count}`} style={{ "grid-template-columns": `repeat(${n()}, minmax(0, 1fr))`, gap: n() > 150 ? "0" : n() > 60 ? "1px" : "3px" }}>
      <For each={props.r.s.rows} keyed={(c) => c.month}>
        {(c) => (
          <i class={[STATE[c().state][0], { next: c().n === props.r.s.next?.n }]} title={`Cuota ${c().n}, ${monthLabel(c().month)}: ${pesos(c().pesos, c().estimated)} (${STATE[c().state][1].toLowerCase()})`}
            onClick={() => openMonth(props.r.p, c().month)} />
        )}
      </For>
    </div>
  );
}

/** Todas las cuotas, con la UI o el dólar que se usó en cada una. */
function Table(props: { r: Row }) {
  const cur = () => props.r.p.currency;
  return (
    <div class="hist-table" role="table">
      <div class={["hist-tr hist-th loan-tr", { "no-quote": cur() === "UYU" }]} role="row">
        <span>Cuota</span><span>Vence</span><Show when={cur() !== "UYU"}><span>{cur() === "UI" ? "UI de ese día" : "Dólar"}</span></Show><span>En pesos</span><span>Estado</span>
      </div>
      <For each={props.r.s.rows} keyed={(c) => c.month}>
        {(c) => (
          <button type="button" class={["hist-tr loan-tr", { "no-quote": cur() === "UYU", sel: c().n === props.r.s.next?.n, future: c().n !== props.r.s.next?.n && STATE[c().state][0] === "" }]} role="row" title="Cambiar lo que se pagó, o marcar que no se pagó" onClick={() => openMonth(props.r.p, c().month)}>
            <span class="num">{c().n} de {props.r.p.count}</span>
            <span>{dateLabel(c().date)}</span>
            <Show when={cur() !== "UYU"}><span class="num">{c().quote === null ? "—" : `${c().estimated ? "~ " : ""}${quoteText(c().quote!, cur())}`}</span></Show>
            <b class="num">{pesos(c().pesos, c().estimated)}</b>
            <span class="stmt-tag"><span class={["state-pill", { "state-paid": STATE[c().state][0] === "done", "state-late": STATE[c().state][0] === "late" }]}>{STATE[c().state][1]}</span></span>
          </button>
        )}
      </For>
    </div>
  );
}

function LoanBlock(props: { r: Row }) {
  const [all, setAll] = createSignal(false);
  const p = () => props.r.p;
  const s = () => props.r.s;
  const fold = () => `loan:${p().id}`;
  const foreign = () => p().currency !== "UYU";
  /** Lo que se guarda al marcarla: en dólares queda en dólares; en UI, los pesos de ese día. */
  const pay = () => setPayment(l.expenseId(p().id), s().next!.month, "PAID", p().currency === "USD" ? p().installment : Math.round(s().next!.pesos * 100) / 100, p().currency === "USD" ? "USD" : "UYU");
  return (
    <section class="ledger loan">
      <Head title={p().purpose || "Préstamo"} fold={fold()} note={[p().bank, CUR_NAME[p().currency]].filter(Boolean).join(", ")}>
        <button type="button" class="btn ghost" onClick={() => open({ type: "loan", id: p().id })}>Editar</button>
      </Head>
      <Show when={!expFolded(fold())}>
        <div class="loan-now">
          <Show when={s().next} fallback={<div class="loan-quota"><span class="hero-label">Terminado</span><b class="loan-figure num">{total(s().totalPesos)}</b><small>es todo lo que se pagó, hasta {monthLabel(s().last)}</small></div>}>
            {(n) => (
              <div class="loan-quota">
                <span class="hero-label">Cuota de {monthLabel(n().month)}</span>
                <b class="loan-figure num">{pesos(n().pesos, n().estimated)}</b>
                <Show when={foreign()}><span class="num loan-orig"><CurrencyTag cur={p().currency} /> {loanMoney(p().installment, p().currency)} a {quoteText(n().quote ?? n().pesos / p().installment, p().currency)}</span></Show>
                <span class={{ down: n().date < today() }}>{n().date < today() ? "Venció" : "Vence"} el {dateLabel(n().date)}, {p().auto ? "se debita solo" : "la pagás vos"}</span>
                <Show when={!p().auto || n().state === "skipped"}><button type="button" class="btn tiny pay-btn" onClick={pay}>Marcar pagada</button></Show>
              </div>
            )}
          </Show>
          <div class="loan-count">
            <span class="loan-paid"><b class="num">{s().paid}</b> pagas de <b class="num">{p().count}</b></span>
            <Show when={s().left} fallback={<span>No queda ninguna</span>}>
              <span>{s().left === 1 ? "Queda 1" : `Quedan ${s().left}`}, la última en {monthLabel(s().last)}</span>
            </Show>
            <Show when={s().late}><span class="down">{s().late === 1 ? "1 atrasada" : `${s().late} atrasadas`}</span></Show>
          </div>
        </div>
        <Strip r={props.r} />
        <div class="stats loan-stats">
          <div>
            <small>Pediste ({monthLabel(p().taken, true)})</small>
            <Show when={p().principal !== null} fallback={<><b>—</b><button type="button" class="link" onClick={() => open({ type: "loan", id: p().id })}>Cargar cuánto</button></>}>
              <b class="num">{loanMoney(p().principal!, p().currency)}</b>
              <Show when={foreign()}><small class="num">{total(s().principalPesos!)} {p().currency === "UI" ? "de ese mes" : "al dólar de hoy"}</small></Show>
            </Show>
          </div>
          <div>
            <small>Intereses</small>
            <Show when={s().interest !== null} fallback={<><b>—</b><small>falta cuánto pediste</small></>}>
              <b class="num">{loanMoney(s().interest!, p().currency)}</b>
              <small class="num">{number((s().interest! / p().principal!) * 100)} % de lo que pediste</small>
              <Show when={foreign()}><small class="num">{total(s().interestPesos!)} {p().currency === "UI" ? "de cuando lo pediste" : "al dólar de hoy"}</small></Show>
            </Show>
          </div>
          <Show when={s().uiRise !== null}>
            <div title="No lo cobra el banco como interés: es lo que se paga de más en pesos porque la UI sigue a los precios">
              <small>Lo que subió la UI</small><b class="num">{total(s().uiRise!, s().leftEstimated)}</b><small>de más, en pesos</small>
            </div>
          </Show>
          <div><small>Devolvés en total</small><b class="num">{total(s().totalPesos, s().leftEstimated)}</b><Show when={foreign()}><small class="num">{loanMoney(p().installment * p().count, p().currency)}</small></Show></div>
          <div><small>Ya pagaste</small><b class="num up">{total(s().paidPesos)}</b></div>
          <div><small>Te falta pagar</small><b class="num">{total(s().leftPesos, s().leftEstimated)}</b><Show when={foreign() && s().left}><small class="num">{loanMoney(p().installment * s().left, p().currency)}</small></Show></div>
        </div>
        <NoteLine text={p().note} title={`Notas de ${p().purpose || "el préstamo"}`} edit={{ type: "loan", id: p().id }} />
        <button type="button" class="closed-head" aria-expanded={all() ? "true" : "false"} onClick={() => setAll(!all())}>
          <Icon d={all() ? UP : DOWN} /><span>{all() ? "Ocultar las cuotas" : `Ver cuánto es cada cuota, mes a mes (${p().count})`}</span>
        </button>
        <Show when={all()}><Table r={props.r} /></Show>
      </Show>
    </section>
  );
}

export function Loans() {
  const [done, setDone] = createSignal(false);
  const active = () => rows().filter((r) => r.s.next);
  const ended = () => rows().filter((r) => !r.s.next);
  const sum = (f: (r: Row) => number) => active().reduce((t, r) => t + f(r), 0);
  const estimated = () => active().some((r) => r.s.leftEstimated);
  const month = () => monthOf(today());
  const thisMonth = () => rows().flatMap((r) => r.s.rows.filter((c) => c.month === month()));
  const lastEnd = () => active().map((r) => r.s.last).sort().at(-1);
  const add = () => open({ type: "loan", id: null });
  return (
    <div class="home modern loans">
      <Show when={rows().length} fallback={
        <section class="ledger">
          <Head title="Préstamos"><button type="button" class="btn add" onClick={add}>Nuevo préstamo</button></Head>
          <p class="ledger-empty">Cargá un préstamo en pesos, dólares o UI: cuánto pediste, cuántas cuotas son y desde qué mes. Acá vas a ver cuánto es la cuota de cada mes, cuántas quedan y cuánto son los intereses.</p>
        </section>
      }>
        <section class="hero">
          <div class="hero-total">
            <span class="hero-label">Te falta pagar de tus préstamos</span>
            <b class="hero-figure num">{total(sum((r) => r.s.leftPesos), estimated())}</b>
            <span class="hero-usd">{active().length ? `La última cuota es en ${monthLabel(lastEnd()!)}` : "Los terminaste todos"}</span>
          </div>
          <dl class="hero-facts">
            <dt>Préstamos activos</dt><dd class="num">{active().length}</dd>
            <dt>Cuotas de {monthLabel(month()).split(" ")[0]}</dt><dd class="num">{pesos(thisMonth().reduce((t, c) => t + c.pesos, 0), thisMonth().some((c) => c.estimated))}</dd>
            <dt>Ya pagaste</dt><dd class="num up">{total(sum((r) => r.s.paidPesos))}</dd>
          </dl>
        </section>
        <div class="loan-add"><button type="button" class="btn add" onClick={add}>Nuevo préstamo</button></div>
        <For each={active()} keyed={(r) => r.p.id}>{(r) => <LoanBlock r={r()} />}</For>
        <Show when={ended().length}>
          <div class="closed">
            <button type="button" class="closed-head" aria-expanded={done() ? "true" : "false"} onClick={() => setDone(!done())}>
              <Icon d={done() ? UP : DOWN} /><span>Terminados ({ended().length})</span>
            </button>
          </div>
          <Show when={done()}><For each={ended()} keyed={(r) => r.p.id}>{(r) => <LoanBlock r={r()} />}</For></Show>
        </Show>
        <p class="old-note">
          UI: valores del INE, publicados por el Banco Central, hasta el {dateLabel(l.UI_TO)}. Lo de después va con «~»: es una estimación de cuánto va a subir (en los últimos 12 meses subió {number(l.uiYearly())} %).
          Dólar: lo ya pagado va al interbancario del Banco Central de ese día; lo que falta, al dólar de hoy.
        </p>
      </Show>
    </div>
  );
}
