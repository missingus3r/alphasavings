// Pantalla Ahorros «clásica»: la de la 0.2.0, igual al celular (tarjetas). Se elige en Ajustes;
// la moderna está en Home.tsx. Los ayudantes compartidos (montos, monedas, íconos) vienen de ahí.
import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as c from "./calc";
import { BankHead, Both, ClosedSection, copy, CurrencyTag, ExpiredButton, Icon, isExpired, KindLegend, money, signed, SinceLine, StockLines } from "./Home";
import type { Account, Currency, Goal } from "./model";
import { KIND_LABEL } from "./model";
import {
  bankOpen, compact, config, data, emergencyFolded, goalsFolded, rate, sortedAccounts, sortedGoals, today,
  toggleCompact, toggleEmergencyFolded, toggleGoalsFolded, usd,
} from "./store";
import { open } from "./ui";
import { NoteLine } from "./Note";

// ---- Íconos (los mismos dibujos de Material que usa el celular).
const PATHS = {
  up: "M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z",
  down: "M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z",
  sort: "M16,17.01V10h-2v7.01h-3L15,21l4,-3.99h-3zM9,3L5,6.99h3V14h2V6.99h3L9,3z",
  grid: "M3,3v8h8V3H3zM9,9H5V5h4V9zM3,13v8h8v-8H3zM9,19H5v-4h4V19zM13,3v8h8V3H13zM19,9h-4V5h4V9zM13,13v8h8v-8H13zM19,19h-4v-4h4V19z",
  list: "M3,13h2v-2H3v2zM3,17h2v-2H3v2zM3,9h2V7H3v2zM7,13h14v-2H7v2zM7,17h14v-2H7v2zM7,7v2h14V7H7z",
  add: "M19,13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z",
};
function IconBtn(props: { d: string; title: string; onClick: () => void }) {
  return (
    <button type="button" class="icon-btn" title={props.title} aria-label={props.title} onClick={(e) => { e.stopPropagation(); props.onClick(); }}>
      <Icon d={props.d} />
    </button>
  );
}

function SectionHead(props: { title: string; add: string; onAdd: () => void; onSort?: () => void; fold?: [boolean, () => void]; extra?: JSX.Element }) {
  return (
    <div class="section-head">
      <h2>{props.title}</h2>
      <span class="head-actions">
        <Show when={props.fold}>{(f) => <IconBtn d={f()[0] ? PATHS.down : PATHS.up} title={f()[0] ? "Desplegar" : "Plegar"} onClick={f()[1]} />}</Show>
        {props.extra}
        <Show when={props.onSort}><IconBtn d={PATHS.sort} title="Ordenar" onClick={props.onSort!} /></Show>
        <button type="button" class="btn primary" onClick={props.onAdd}>+ {props.add}</button>
      </span>
    </div>
  );
}

function TotalCard() {
  const live = () => data.accounts.filter((a) => !a.deleted);
  const uyu = () => c.total(data, "UYU", usd(), today());
  const usdTotal = () => c.total(data, "USD", usd(), today());
  const inCur = (cur: Currency) => live().filter((a) => a.currency === cur).reduce((s, a) => s + c.value(a, data.movements, today()), 0);
  const earned = () => live().reduce((s, a) => s + c.convert(c.yieldOf(a, data.movements, today()).earned, a.currency, "UYU", usd()), 0);
  const rateWhen = () => (rate() ? new Date(rate()!.at).toLocaleString("es-UY", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "aproximado");
  return (
    <section class="total">
      <div class="total-main">
        <small class="total-label">TOTAL AHORRADO</small>
        <b class="num big">{money(uyu(), "UYU")}</b>
        <span class="num total-usd">≈ {money(usdTotal(), "USD")}</span>
        <small class="total-rate">Dólar {c.money(usd(), "UYU")} · {rateWhen()}</small>
        <SinceLine class="total-rate" />
      </div>
      <div class="total-side">
        <div class="stat"><small>En pesos</small><b class="num">{money(inCur("UYU"), "UYU")}</b></div>
        <div class="stat"><small>En dólares</small><b class="num">{money(inCur("USD"), "USD")}</b></div>
        <Show when={earned() > 0.004}>
          <div class="stat"><small>Intereses ganados</small><b class="num">{money(earned(), "UYU")}</b></div>
        </Show>
        <Show when={config().savingsStart ? c.monthlyAverage(uyu(), config().savingsStart, today()) : null}>
          {(avg) => <div class="stat"><small>Promedio por mes</small><b class="num">{money(avg(), "UYU")}</b></div>}
        </Show>
      </div>
    </section>
  );
}

/** Fondo de emergencia: el % apartado de los ahorros y cuánto es. Se toca para cambiarlo. */
function EmergencyCard() {
  const pct = () => config().emergencyPct;
  const floor = () => config().floorPct;
  const fund = (cur: Currency) => c.emergency(data, cur, usd(), today(), pct(), floor());
  const missing = () => c.emergencyMissing(data, "UYU", usd(), today(), pct(), floor());
  return (
    <section class="card emergency" onClick={() => open({ type: "emergency" })} title="Tocá para cambiar el porcentaje">
      <header>
        <b>Fondo de emergencia</b>
        <span class="head-actions">
          <Show when={emergencyFolded() && pct() > 0}><span class="muted num">{money(fund("UYU"), "UYU")} · </span></Show>
          <b class="accent-text">{c.number(pct())} %</b>
          <IconBtn d={emergencyFolded() ? PATHS.down : PATHS.up} title={emergencyFolded() ? "Desplegar" : "Plegar"} onClick={toggleEmergencyFolded} />
        </span>
      </header>
      <Show when={!emergencyFolded()}>
        <Show when={pct() > 0} fallback={<p class="muted">Tocá para apartar un porcentaje de tus ahorros como fondo de emergencia.</p>}>
          <p class="num emergency-amount">{money(fund("UYU"), "UYU")} · {money(fund("USD"), "USD")}</p>
          <small class="muted">Para metas quedan <b class="num">{money(c.available(data, "UYU", usd(), today(), pct(), floor()), "UYU")}</b></small>
          <Show when={missing() > 0.5}>
            <small class="down strong">Faltan {money(missing(), "UYU")} para completarlo: se repone con lo que sobre después de la cuota de las metas.</small>
          </Show>
        </Show>
      </Show>
    </section>
  );
}

function GoalCard(props: { g: Goal; priority: number }) {
  const st = () => c.goal(props.g, data, usd(), today(), config().emergencyPct, config().floorPct);
  const scope = () => {
    if (props.g.percent != null) return "";
    const id = props.g.accountId;
    if (!id) return " · todas las cuentas";
    const a = data.accounts.find((x) => x.id === id);
    return a ? ` · solo ${a.bank}` : " · cuenta borrada";
  };
  return (
    <article class={["card goal", { reached: st().reached, overdue: st().overdue }]} onClick={() => open({ type: "goal", id: props.g.id })} title="Tocá para editar">
      <header>
        <span class="prio">#{props.priority}</span>
        <b class="grow ellipsis">{props.g.name || "Meta"}</b>
        <b class="accent-text">{Math.trunc(st().progress * 100)} %</b>
      </header>
      <div class="goal-target">
        <Both v={props.g.target} cur={props.g.currency} />
        <Show when={props.g.percent != null}><small class="accent-text">Recibe el {c.number(props.g.percent!)} % de los ahorros</small></Show>
        <Show when={st().filling}><small class="accent-text">⏳ Se está llenando ahora (reparto secuencial)</small></Show>
        <small class={{ down: st().overdue }}>Para el {c.dateLabel(props.g.deadline)} · {c.timeLeft(st().daysLeft)}{scope()}</small>
        <NoteLine text={props.g.note ?? ""} title={`Notas de ${props.g.name || "la meta"}`} edit={{ type: "goal", id: props.g.id }} />
      </div>
      <div class="bar"><i style={{ width: `${st().progress * 100}%` }} /></div>
      <Show when={!st().reached} fallback={<b class="up">¡Meta cumplida! Tenés {money(st().saved, props.g.currency)}</b>}>
        <div class="goal-rows">
          <span>Tenés</span>
          <Both v={st().saved} cur={props.g.currency} />
          <span>Te falta</span>
          <Both v={st().remaining} cur={props.g.currency} />
          <span class="strong">{st().daysLeft < c.DAYS_PER_MONTH ? "Este mes" : "Por mes"}</span>
          <Both v={st().perMonth} cur={props.g.currency} />
          <Show when={st().daysLeft >= 14}>
            <span>Por semana</span>
            <Both v={st().perWeek} cur={props.g.currency} />
          </Show>
        </div>
      </Show>
    </article>
  );
}

/** Metas plegadas: una línea por meta con su avance. */
function FoldedGoals(props: { goals: Goal[] }) {
  return (
    <section class="card folded-goals">
      <For each={props.goals}>
        {(g, i) => {
          const st = () => c.goal(g, data, usd(), today(), config().emergencyPct, config().floorPct);
          return (
            <button type="button" class="folded-goal" onClick={() => open({ type: "goal", id: g.id })}>
              <span class="row">
                <b class="accent-text prio-n">#{i() + 1}</b>
                <b class="grow ellipsis">{g.name}</b>
                <b class="accent-text">{Math.trunc(st().progress * 100)} %</b>
              </span>
              <span class="bar thin"><i style={{ width: `${st().progress * 100}%` }} /></span>
            </button>
          );
        }}
      </For>
    </section>
  );
}

const shortDate = (t: number) => new Date(t).toLocaleDateString("es-UY", { day: "numeric", month: "short" });

/** Debajo del valor: tipo, tasa, interés ganado y vencimiento (plazo fijo) o ganancia (inversión). */
function YieldLines(props: { a: Account }) {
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
      <small class="muted">{KIND_LABEL[props.a.kind]} · {c.number(props.a.rate)} % anual{props.a.kind === "INVEST" ? (c.isCompound(props.a) ? " · compuesto" : " · simple") : ""} · capital {money(y().capital, cur())}</small>
      <Show when={props.a.kind === "TERM"} fallback={<span class="tag-est" title="Lo que habría rendido hasta hoy según la tasa: no es un ingreso">Ganancia estimada <b class="num">{signed(y().earned, cur())}</b></span>}>
        <span class="tag-est" title="El interés que generó hasta hoy, según la tasa: se suma al capital al extender o cerrar">Interés ganado <b class="num">{signed(y().earned, cur())}</b> · al vencer <b class="num">{signed(y().atEnd ?? 0, cur())}</b></span>
        <Show when={isExpired(props.a)} fallback={
          <small class={{ "accent-text": (y().daysToEnd ?? 1) <= 0, muted: (y().daysToEnd ?? 1) > 0 }}>
            Vence el {props.a.endDate ? c.dateLabel(props.a.endDate) : "sin fecha"}{left() ? ` (${left()})` : ""}
          </small>
        }>
          <ExpiredButton a={props.a} />
        </Show>
      </Show>
    </Show>
    </>
  );
}

function AccountCard(props: { a: Account }) {
  const y = () => c.yieldOf(props.a, data.movements, today());
  const last = () => c.lastChange(props.a.id, data.movements);
  return (
    <article class={`card account kind-${props.a.kind}`} onClick={() => open({ type: "detail", id: props.a.id })} title="Tocá para ver el historial">
      <header>
        <b class="grow ellipsis">{props.a.bank || "Cuenta"}</b>
        <Show when={props.a.kind !== "SAVINGS"}><span class="badge">{props.a.kind === "TERM" ? "PF" : props.a.kind === "STOCKS" ? "ACC" : "INV"}</span></Show>
        <CurrencyTag cur={props.a.currency} />
      </header>
      <Show when={props.a.number}>
        <button type="button" class="acc-number" title="Copiar el número" onClick={(e) => { e.stopPropagation(); copy(props.a.number); }}>
          <span class="num">{props.a.number}</span>
          <b class="accent-text">Copiar</b>
        </button>
      </Show>
      <b class="num acc-value">{money(y().value, props.a.currency)}</b>
      <div class="acc-lines">
        <YieldLines a={props.a} />
        <Show when={props.a.kind !== "STOCKS" && last()} fallback={props.a.kind === "STOCKS" ? null : <small class="muted">Sin movimientos</small>}>
          {(l) => (
            <small class={{ up: l().movement.amount >= 0, down: l().movement.amount < 0 }}>
              Último: <span class="num">{signed(l().movement.amount, props.a.currency)}</span>
              <Show when={l().pct !== null}> ({c.percent(l().pct!)})</Show> · {shortDate(l().movement.at)}
            </small>
          )}
        </Show>
      </div>
      <div class="acc-actions">
        {/* Acciones: sin botones; el valor de las que tienen símbolo lo actualiza el celular con el precio en vivo. */}
        <Show when={props.a.kind !== "STOCKS"}>
          <button type="button" class="btn fill-up" onClick={(e) => { e.stopPropagation(); open({ type: "movement", accountId: props.a.id, kind: "IN" }); }}>+ Ingresar</button>
          <button type="button" class="btn fill-down" onClick={(e) => { e.stopPropagation(); open({ type: "movement", accountId: props.a.id, kind: "OUT" }); }}>− Sacar</button>
        </Show>
      </div>
    </article>
  );
}

/** Compacto: solo banco y saldo; se toca para ver el detalle. */
function MiniAccountCard(props: { a: Account }) {
  return (
    <button type="button" class={`card mini kind-${props.a.kind}`} onClick={() => open({ type: "detail", id: props.a.id })}>
      <span class="row">
        <b class="grow ellipsis">{props.a.bank || "Cuenta"}</b>
        <CurrencyTag cur={props.a.currency} />
      </span>
      <b class="num">{money(c.value(props.a, data.movements, today()), props.a.currency)}</b>
      <Show when={props.a.kind !== "SAVINGS"}><small class="muted">{KIND_LABEL[props.a.kind]}</small></Show>
    </button>
  );
}

export function HomeClassic() {
  const accounts = createMemo(sortedAccounts);
  const goals = createMemo(sortedGoals);
  const assigned = () => c.assignedPercent(goals());
  return (
    <div class="home">
      <TotalCard />
      <EmergencyCard />
      <section>
        <SectionHead
          title="Metas"
          add="Meta"
          onAdd={() => open({ type: "goal", id: null })}
          onSort={goals().length > 1 ? () => open({ type: "reorder", what: "goals" }) : undefined}
          fold={goals().length ? [goalsFolded(), toggleGoalsFolded] : undefined}
        />
        <Show when={assigned() > 100.005}>
          <p class="down strong warn">Ojo: las metas tienen asignado el {c.number(assigned())} % de los ahorros (más de 100 %).</p>
        </Show>
        <Show when={goals().length} fallback={<p class="empty">Poné una meta (por ejemplo US$ 5.000 para diciembre) y te digo cuánto ahorrar por mes y por semana.</p>}>
          <Show when={!goalsFolded()} fallback={<FoldedGoals goals={goals()} />}>
            <div class="grid"><For each={goals()}>{(g, i) => <GoalCard g={g} priority={i() + 1} />}</For></div>
          </Show>
        </Show>
      </section>
      <section>
        <SectionHead
          title="Cuentas"
          add="Cuenta"
          onAdd={() => open({ type: "account", id: null })}
          onSort={accounts().length > 1 ? () => open({ type: "reorder", what: "accounts" }) : undefined}
          extra={<Show when={accounts().length}><IconBtn d={compact() ? PATHS.list : PATHS.grid} title={compact() ? "Expandir" : "Compacto"} onClick={toggleCompact} /></Show>}
        />
        <Show when={accounts().length} fallback={<p class="empty">Agregá tu primera caja de ahorro, plazo fijo o inversión: banco o billetera, número y moneda.</p>}>
          <KindLegend accounts={accounts()} />
          <div class={["grid", { "mini-grid": compact() }]}>
            <For each={c.groupByBank(accounts())}>
              {(g) => (
                // Cada banco va plegado, aunque tenga una sola cuenta (igual que el celular 0.8.1).
                <div class={["card bank-card", { open: bankOpen(g.key) }]}>
                  <BankHead group={g} class="in-card" />
                  <Show when={bankOpen(g.key)}>
                    {/* Compacto con Show: el callback del For no sigue cambios, así que leer compact() ahí no cambiaba las tarjetas. */}
                    <div class={["grid", { "mini-grid": compact() }]}><For each={g.accounts}>{(a) => <Show when={compact()} fallback={<AccountCard a={a} />}><MiniAccountCard a={a} /></Show>}</For></div>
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
