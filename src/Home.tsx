import { createMemo, For, Show } from "solid-js";
import * as c from "./calc";
import type { Account, Currency, Goal } from "./model";
import { KIND_LABEL } from "./model";
import { data, rate, today, toast, usd } from "./store";
import { open } from "./ui";

const other = (cur: Currency): Currency => (cur === "UYU" ? "USD" : "UYU");

/** Monto en su moneda y, chico, en la otra. */
export function Both(props: { v: number; cur: Currency; signed?: boolean }) {
  const fmt = (v: number, cur: Currency) => (props.signed ? c.signedMoney(v, cur) : c.money(v, cur));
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

function TotalCard() {
  const live = () => ({ ...data, accounts: data.accounts.filter((a) => !a.deleted) });
  const uyu = () => c.total(live(), "UYU", usd(), today());
  const usdTotal = () => c.total(live(), "USD", usd(), today());
  const earned = () =>
    data.accounts.filter((a) => !a.deleted).reduce((s, a) => s + c.convert(c.yieldOf(a, data.movements, today()).earned, a.currency, "UYU", usd()), 0);
  return (
    <section class="card total">
      <div class="total-main">
        <small>Total ahorrado</small>
        <b class="num big">{c.money(uyu(), "UYU")}</b>
        <span class="num total-usd">{c.money(usdTotal(), "USD")}</span>
      </div>
      <div class="total-side">
        <span title={rate() ? `Cotización de open.er-api.com, ${new Date(rate()!.at).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short", hourCycle: "h23" })}` : "Sin cotización todavía: se usa 40"}>
          Dólar <b class="num">{c.money(usd(), "UYU")}</b>
          <Show when={!rate()}> (aprox.)</Show>
        </span>
        <Show when={earned() > 0.004}>
          <span>
            Intereses ganados <b class="num up">{c.money(earned(), "UYU")}</b>
          </span>
        </Show>
        <span>
          {data.accounts.filter((a) => !a.deleted).length} cuentas · {data.goals.filter((g) => !g.deleted).length} metas
        </span>
      </div>
    </section>
  );
}

function GoalCard(props: { g: Goal }) {
  const st = () => c.goal(props.g, data, usd(), today());
  const scope = () => {
    const id = props.g.accountId;
    if (!id) return "Todas las cuentas";
    const a = data.accounts.find((x) => x.id === id);
    return a ? `${a.bank} ${a.number}` : "Cuenta borrada";
  };
  return (
    <article class="card goal" classList={{ reached: st().reached, overdue: st().overdue }} onClick={() => open({ type: "goal", id: props.g.id })} title="Tocá para editar">
      <header>
        <b>{props.g.name || "Meta"}</b>
        <span class="pill">{st().reached ? "¡Cumplida!" : c.timeLeft(st().daysLeft)}</span>
      </header>
      <div class="goal-target">
        <Both v={props.g.target} cur={props.g.currency} />
        <small>para el {c.dateLabel(props.g.deadline)} · {scope()}</small>
      </div>
      <div class="bar"><i style={{ width: `${st().progress * 100}%` }} /></div>
      <div class="goal-rows">
        <span>Ahorrado <b class="num">{Math.round(st().progress * 100)} %</b></span>
        <Both v={st().saved} cur={props.g.currency} />
        <Show when={!st().reached}>
          <span>Te falta</span>
          <Both v={st().remaining} cur={props.g.currency} />
          <span>Por mes</span>
          <Both v={st().perMonth} cur={props.g.currency} />
          <span>Por semana</span>
          <Both v={st().perWeek} cur={props.g.currency} />
        </Show>
      </div>
    </article>
  );
}

function AccountCard(props: { a: Account }) {
  const y = () => c.yieldOf(props.a, data.movements, today());
  const last = () => c.lastChange(props.a.id, data.movements);
  return (
    <article class="card account" onClick={() => open({ type: "detail", id: props.a.id })} title="Tocá para ver el historial">
      <header>
        <b>{props.a.bank || "Cuenta"}</b>
        <span class="pill">{KIND_LABEL[props.a.kind] ?? props.a.kind}{props.a.kind !== "SAVINGS" ? ` · ${String(props.a.rate).replace(".", ",")} %` : ""}</span>
      </header>
      <div class="acc-number">
        <span class="num">{props.a.number || "sin número"}</span>
        <Show when={props.a.number}>
          <button type="button" class="btn tiny" onClick={(e) => { e.stopPropagation(); copy(props.a.number); }}>Copiar</button>
        </Show>
        <span class="cur">{props.a.currency}</span>
      </div>
      <Both v={y().value} cur={props.a.currency} />
      <Show when={props.a.kind !== "SAVINGS"}>
        <small class="acc-yield">
          Capital {c.money(y().capital, props.a.currency)} + interés <span class="up">{c.money(y().earned, props.a.currency)}</span>
          <Show when={props.a.kind === "TERM" && props.a.endDate}>
            {" "}· vence {c.dateLabel(props.a.endDate)}
          </Show>
        </small>
      </Show>
      <div class="acc-last">
        <Show when={last()} fallback={<small>Sin movimientos todavía</small>}>
          {(l) => (
            <small>
              Último: <b class="num" classList={{ up: l().movement.amount >= 0, down: l().movement.amount < 0 }}>{c.signedMoney(l().movement.amount, props.a.currency)}</b>
              <Show when={l().pct !== null}> <span class="num" classList={{ up: l().pct! >= 0, down: l().pct! < 0 }}>({c.percent(l().pct!)})</span></Show>
            </small>
          )}
        </Show>
      </div>
      <div class="acc-actions">
        <button type="button" class="btn" onClick={(e) => { e.stopPropagation(); open({ type: "movement", accountId: props.a.id, kind: "IN" }); }}>Ingresar</button>
        <button type="button" class="btn" onClick={(e) => { e.stopPropagation(); open({ type: "movement", accountId: props.a.id, kind: "OUT" }); }}>Sacar</button>
      </div>
    </article>
  );
}

export function Home() {
  const accounts = createMemo(() => data.accounts.filter((a) => !a.deleted).sort((a, b) => a.createdAt - b.createdAt));
  const goals = createMemo(() => data.goals.filter((g) => !g.deleted).sort((a, b) => a.deadline.localeCompare(b.deadline)));
  return (
    <div class="home">
      <TotalCard />
      <section>
        <div class="section-head">
          <h2>Metas</h2>
          <button type="button" class="btn primary" onClick={() => open({ type: "goal", id: null })}>+ Meta</button>
        </div>
        <Show when={goals().length} fallback={<p class="empty">Todavía no hay metas. Creá una para saber cuánto ahorrar por mes y por semana.</p>}>
          <div class="grid"><For each={goals()}>{(g) => <GoalCard g={g} />}</For></div>
        </Show>
      </section>
      <section>
        <div class="section-head">
          <h2>Cuentas</h2>
          <button type="button" class="btn primary" onClick={() => open({ type: "account", id: null })}>+ Cuenta</button>
        </div>
        <Show when={accounts().length} fallback={<p class="empty">Todavía no hay cuentas. Agregá tu caja de ahorro, plazo fijo o inversión.</p>}>
          <div class="grid"><For each={accounts()}>{(a) => <AccountCard a={a} />}</For></div>
        </Show>
      </section>
    </div>
  );
}
