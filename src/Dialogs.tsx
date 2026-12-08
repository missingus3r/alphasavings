import { createSignal, For, type JSX, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import * as c from "./calc";
import type { AccountKind, Currency, MovementKind } from "./model";
import { BANKS, KIND_LABEL } from "./model";
import { Both, copy } from "./Home";
import { addMovement, data, deleteAccount, deleteGoal, deleteMovement, saveAccount, saveGoal, today, toast, usd } from "./store";
import { close, dialog, type Dialog, open } from "./ui";

function Modal(props: { title: string; wide?: boolean; children: JSX.Element; foot?: JSX.Element }) {
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
  onMount(() => window.addEventListener("keydown", onKey));
  onCleanup(() => window.removeEventListener("keydown", onKey));
  return (
    <div class="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div class="modal" classList={{ wide: props.wide }} role="dialog" aria-label={props.title}>
        <header>
          <h3>{props.title}</h3>
          <button type="button" class="winbtn" title="Cerrar" onClick={close}>
            <svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 0l10 10M10 0L0 10" /></svg>
          </button>
        </header>
        <div class="modal-body">{props.children}</div>
        <Show when={props.foot}><footer>{props.foot}</footer></Show>
      </div>
    </div>
  );
}

function Seg<T extends string>(props: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="seg">
      <For each={props.options}>
        {([v, l]) => (
          <button type="button" classList={{ on: props.value === v }} onClick={() => props.onChange(v)}>
            {l}
          </button>
        )}
      </For>
    </div>
  );
}

const field = (label: string, el: JSX.Element, hint?: string) => (
  <label class="field">
    <span>{label}</span>
    {el}
    <Show when={hint}><small>{hint}</small></Show>
  </label>
);

function AccountDialog(props: { id: string | null }) {
  const old = props.id ? data.accounts.find((a) => a.id === props.id) : undefined;
  const [bank, setBank] = createSignal(old?.bank ?? "");
  const [number, setNumber] = createSignal(old?.number ?? "");
  const [cur, setCur] = createSignal<Currency>(old?.currency ?? "UYU");
  const [kind, setKind] = createSignal<AccountKind>(old?.kind ?? "SAVINGS");
  const [rateTxt, setRateTxt] = createSignal(old?.rate ? String(old.rate).replace(".", ",") : "");
  const [startDate, setStart] = createSignal(old?.startDate ?? today());
  const [endDate, setEnd] = createSignal(old?.endDate ?? "");
  const [err, setErr] = createSignal("");
  const save = async () => {
    if (!bank().trim()) return setErr("Poné el banco.");
    const r = kind() === "SAVINGS" ? 0 : c.parseAmount(rateTxt());
    if (r === null || r < 0) return setErr("La tasa anual no es un número válido.");
    if (kind() === "TERM" && endDate() && c.dayOf(endDate())! <= c.dayOf(startDate())!) return setErr("El vencimiento tiene que ser después del inicio.");
    await saveAccount(props.id, {
      bank: bank().trim(),
      number: number().trim(),
      currency: cur(),
      kind: kind(),
      rate: r,
      startDate: kind() === "SAVINGS" ? null : startDate() || null,
      endDate: kind() === "TERM" ? endDate() || null : null,
    });
    close();
  };
  return (
    <Modal
      title={old ? "Editar cuenta" : "Nueva cuenta"}
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={save}>Guardar</button></>}
    >
      <div class="chips">
        <For each={BANKS}>{(b) => <button type="button" class="chip" classList={{ on: bank() === b }} onClick={() => setBank(b)}>{b}</button>}</For>
      </div>
      {field("Banco", <input type="text" value={bank()} onInput={(e) => setBank(e.currentTarget.value)} placeholder="BROU, Itaú, …" />)}
      {field("Número de cuenta", <input type="text" value={number()} onInput={(e) => setNumber(e.currentTarget.value)} placeholder="001234567-00001" />)}
      <div class="row2">
        {field("Moneda", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos"], ["USD", "Dólares"]]} />)}
        {field("Tipo", <Seg value={kind()} onChange={setKind} options={[["SAVINGS", "Caja de ahorro"], ["TERM", "Plazo fijo"], ["INVEST", "Inversión"]]} />)}
      </div>
      <Show when={kind() !== "SAVINGS"}>
        <div class="row3">
          {field("Tasa anual %", <input type="text" inputmode="decimal" value={rateTxt()} onInput={(e) => setRateTxt(e.currentTarget.value)} placeholder="5,5" />, kind() === "TERM" ? "Interés simple" : "Interés compuesto anual")}
          {field("Desde", <input type="date" value={startDate()} onInput={(e) => setStart(e.currentTarget.value)} />)}
          <Show when={kind() === "TERM"}>{field("Vence", <input type="date" value={endDate()} onInput={(e) => setEnd(e.currentTarget.value)} />)}</Show>
        </div>
        <small class="hint">El capital es el saldo de la cuenta: cargalo con «Ingresar» después de guardar.</small>
      </Show>
    </Modal>
  );
}

const MV_TITLE: Record<MovementKind, string> = { IN: "Ingresar", OUT: "Sacar", SET: "Fijar saldo" };

function MovementDialog(props: { accountId: string; kind: MovementKind }) {
  const a = data.accounts.find((x) => x.id === props.accountId)!;
  const bal = c.balance(a.id, data.movements);
  const [amount, setAmount] = createSignal("");
  const [note, setNote] = createSignal("");
  const [err, setErr] = createSignal("");
  const save = async () => {
    const v = c.parseAmount(amount());
    if (v === null || (props.kind !== "SET" && v <= 0)) return setErr("Escribí un monto válido.");
    const signed = props.kind === "IN" ? v : props.kind === "OUT" ? -v : v - bal;
    if (props.kind === "SET" && Math.abs(signed) < 0.005) return close();
    await addMovement(a.id, props.kind, signed, note().trim());
    close();
  };
  return (
    <Modal
      title={`${MV_TITLE[props.kind]} · ${a.bank}`}
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={save}>{MV_TITLE[props.kind]}</button></>}
    >
      <p class="muted">Saldo actual: <b class="num">{c.money(bal, a.currency)}</b></p>
      {field(
        props.kind === "SET" ? `Saldo nuevo (${a.currency})` : `Monto (${a.currency})`,
        <input type="text" inputmode="decimal" autofocus value={amount()} onInput={(e) => setAmount(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="1.234,50" />,
        (() => {
          const v = c.parseAmount(amount());
          return v === null ? undefined : `${c.money(v, a.currency)} · ${c.money(c.convert(v, a.currency, a.currency === "UYU" ? "USD" : "UYU", usd()), a.currency === "UYU" ? "USD" : "UYU")}`;
        })(),
      )}
      {field("Nota (opcional)", <input type="text" value={note()} onInput={(e) => setNote(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} />)}
    </Modal>
  );
}

function Detail(props: { id: string }) {
  const a = () => data.accounts.find((x) => x.id === props.id);
  const self: Dialog = { type: "detail", id: props.id };
  return (
    <Show when={a()} fallback={<Modal title="Cuenta">La cuenta ya no existe.</Modal>}>
      {(acc) => {
        const y = () => c.yieldOf(acc(), data.movements, today());
        const hist = () => c.history(acc().id, data.movements);
        return (
          <Modal
            wide
            title={`${acc().bank} · ${KIND_LABEL[acc().kind] ?? acc().kind}`}
            foot={
              <>
                <button type="button" class="btn danger" onClick={() => open({ type: "confirm", text: `¿Borrar la cuenta ${acc().bank} ${acc().number} y todos sus movimientos? Se borra también en el celular.`, ok: "Borrar cuenta", run: () => deleteAccount(acc().id) })}>Borrar cuenta</button>
                <span class="grow" />
                <button type="button" class="btn" onClick={() => open({ type: "account", id: acc().id }, self)}>Editar</button>
                <button type="button" class="btn" onClick={() => open({ type: "movement", accountId: acc().id, kind: "SET" }, self)}>Fijar saldo</button>
                <button type="button" class="btn" onClick={() => open({ type: "movement", accountId: acc().id, kind: "OUT" }, self)}>Sacar</button>
                <button type="button" class="btn primary" onClick={() => open({ type: "movement", accountId: acc().id, kind: "IN" }, self)}>Ingresar</button>
              </>
            }
          >
            <div class="detail-top">
              <div>
                <small>Número</small>
                <div class="acc-number"><span class="num">{acc().number || "sin número"}</span><Show when={acc().number}><button type="button" class="btn tiny" onClick={() => copy(acc().number)}>Copiar</button></Show><span class="cur">{acc().currency}</span></div>
              </div>
              <div><small>{acc().kind === "SAVINGS" ? "Saldo" : "Vale hoy"}</small><Both v={y().value} cur={acc().currency} /></div>
              <Show when={acc().kind !== "SAVINGS"}>
                <div><small>Capital</small><Both v={y().capital} cur={acc().currency} /></div>
                <div><small>Interés ganado ({String(acc().rate).replace(".", ",")} % anual)</small><Both v={y().earned} cur={acc().currency} /></div>
              </Show>
              <Show when={acc().kind === "TERM"}>
                <div><small>Vencimiento</small><b>{acc().endDate ? c.dateLabel(acc().endDate) : "sin fecha"}</b><Show when={y().daysToEnd !== null}><small>{c.timeLeft(y().daysToEnd!)}</small></Show></div>
                <Show when={y().atEnd !== null}><div><small>Total al vencimiento</small><Both v={y().capital + y().atEnd!} cur={acc().currency} /></div></Show>
              </Show>
              <Show when={acc().kind !== "SAVINGS" && acc().startDate}><div><small>Desde</small><b>{c.dateLabel(acc().startDate)}</b></div></Show>
            </div>
            <h4>Historial</h4>
            <Show when={hist().length} fallback={<p class="empty">Sin movimientos todavía.</p>}>
              <div class="hist">
                <For each={hist()}>
                  {(h) => (
                    <div class="hist-row">
                      <span class="hist-date">{new Date(h.movement.at).toLocaleString("es-UY", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</span>
                      <span class="hist-kind">{h.movement.kind === "SET" ? "Ajuste" : h.movement.amount >= 0 ? "Ingreso" : "Retiro"}{h.movement.note ? ` · ${h.movement.note}` : ""}</span>
                      <b class="num" classList={{ up: h.movement.amount >= 0, down: h.movement.amount < 0 }}>{c.signedMoney(h.movement.amount, acc().currency)}</b>
                      <span class="num hist-pct">{h.pct === null ? "" : c.percent(h.pct)}</span>
                      <button type="button" class="btn tiny ghost" title="Borrar este movimiento" onClick={() => open({ type: "confirm", text: `¿Borrar el movimiento de ${c.signedMoney(h.movement.amount, acc().currency)}?`, ok: "Borrar", run: () => deleteMovement(h.movement.id) }, self)}>✕</button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Modal>
        );
      }}
    </Show>
  );
}

function GoalDialog(props: { id: string | null }) {
  const old = props.id ? data.goals.find((g) => g.id === props.id) : undefined;
  const nextYear = () => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return c.isoOf(d); };
  const [name, setName] = createSignal(old?.name ?? "");
  const [target, setTarget] = createSignal(old ? c.number(old.target) : "");
  const [cur, setCur] = createSignal<Currency>(old?.currency ?? "USD");
  const [deadline, setDeadline] = createSignal(old?.deadline ?? nextYear());
  const [acc, setAcc] = createSignal<string>(old?.accountId ?? "");
  const [err, setErr] = createSignal("");
  const save = async () => {
    const t = c.parseAmount(target());
    if (!name().trim()) return setErr("Poné un nombre.");
    if (t === null || t <= 0) return setErr("El monto no es válido.");
    if (!c.dayOf(deadline())) return setErr("Elegí la fecha.");
    await saveGoal(props.id, { name: name().trim(), target: t, currency: cur(), deadline: deadline(), accountId: acc() || null });
    close();
  };
  return (
    <Modal
      title={old ? "Editar meta" : "Nueva meta"}
      foot={
        <>
          <Show when={old}><button type="button" class="btn danger" onClick={() => open({ type: "confirm", text: `¿Borrar la meta «${old!.name}»?`, ok: "Borrar meta", run: () => deleteGoal(old!.id) })}>Borrar</button></Show>
          <span class="err">{err()}</span>
          <button type="button" class="btn" onClick={close}>Cancelar</button>
          <button type="button" class="btn primary" onClick={save}>Guardar</button>
        </>
      }
    >
      {field("Nombre", <input type="text" value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder="Viaje, auto, colchón…" />)}
      <div class="row2">
        {field("Monto", <input type="text" inputmode="decimal" value={target()} onInput={(e) => setTarget(e.currentTarget.value)} placeholder="5.000" />, (() => { const v = c.parseAmount(target()); return v === null ? undefined : `≈ ${c.money(c.convert(v, cur(), cur() === "UYU" ? "USD" : "UYU", usd()), cur() === "UYU" ? "USD" : "UYU")}`; })())}
        {field("Moneda", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos"], ["USD", "Dólares"]]} />)}
      </div>
      <div class="row2">
        {field("Para el", <input type="date" value={deadline()} onInput={(e) => setDeadline(e.currentTarget.value)} />)}
        {field(
          "Cuenta",
          <select value={acc()} onChange={(e) => setAcc(e.currentTarget.value)}>
            <option value="">Todas las cuentas</option>
            <For each={data.accounts.filter((a) => !a.deleted)}>{(a) => <option value={a.id}>{a.bank} {a.number} ({a.currency})</option>}</For>
          </select>,
        )}
      </div>
    </Modal>
  );
}

function Confirm(props: { text: string; ok: string; run: () => void | Promise<void> }) {
  return (
    <Modal
      title="Confirmar"
      foot={<><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn danger" onClick={async () => { try { await props.run(); } catch (e) { toast(String(e), "error"); } close(); }}>{props.ok}</button></>}
    >
      <p>{props.text}</p>
    </Modal>
  );
}

export function Dialogs() {
  return (
    <Show when={dialog()} keyed>
      {(d) => (
        <Switch>
          <Match when={d.type === "account" && d}>{(x) => <AccountDialog id={x().id} />}</Match>
          <Match when={d.type === "movement" && d}>{(x) => <MovementDialog accountId={x().accountId} kind={x().kind} />}</Match>
          <Match when={d.type === "detail" && d}>{(x) => <Detail id={x().id} />}</Match>
          <Match when={d.type === "goal" && d}>{(x) => <GoalDialog id={x().id} />}</Match>
          <Match when={d.type === "confirm" && d}>{(x) => <Confirm text={x().text} ok={x().ok} run={x().run} />}</Match>
        </Switch>
      )}
    </Show>
  );
}
