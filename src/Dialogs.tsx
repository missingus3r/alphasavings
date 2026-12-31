import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as c from "./calc";
import type { Account, AccountKind, Currency, Holding, MovementKind } from "./model";
import { BANKS, KIND_LABEL } from "./model";
import { Both, copy, CurrencyTag, Icon, money, other, signed, YieldLines } from "./Home";
import {
  addMovement, closeTerm, config, data, deleteAccount, deleteGoal, deleteMovement, editMovement, extendTerm, reorderAccounts, reorderGoals,
  saveAccount, saveGoal, saveSettings, snooze, snoozed, sortedAccounts, sortedGoals, today, toast, usd,
} from "./store";
import { atOpen, close, dialog, type Dialog, open, plain } from "./ui";
import { ExpenseDialog, ExpenseListsDialog, ExpenseMonthDialog } from "./ExpenseDialogs";
import { LoanDialog } from "./LoanDialog";
import { NoteView } from "./Note";

export function Modal(props: { title: string; wide?: boolean; children: JSX.Element; foot?: JSX.Element }) {
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
  onSettled(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div class="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div class={["modal", { wide: props.wide }]} role="dialog" aria-label={props.title}>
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

export function Seg<T extends string>(props: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="seg">
      <For each={props.options}>
        {([v, l]) => (
          <button type="button" class={{ on: props.value === v }} onClick={() => props.onChange(v)}>
            {l}
          </button>
        )}
      </For>
    </div>
  );
}

/**
 * Un campo con su etiqueta. Si la ayuda cambia mientras se escribe (depende de lo escrito), pasarla como función:
 * calculada al llamar a `field`, cada tecla vuelve a armar el campo entero y el cursor se va del cuadro.
 */
export const field = (label: string, el: JSX.Element, hint?: string | (() => string | undefined)) => {
  const h = () => (typeof hint === "function" ? hint() : hint);
  return (
    <label class="field">
      <span>{label}</span>
      {el}
      <Show when={h()}><small>{h()}</small></Show>
    </label>
  );
};

/** Acciones para elegir con un toque y su símbolo de Yahoo (null = sin precio en vivo; igual que el celular). */
const STOCKS: [string, string | null][] = [["Farmashop", null], ["Apple", "AAPL"], ["Nvidia", "NVDA"], ["Microsoft", "MSFT"],
  ["Tesla", "TSLA"], ["Amazon", "AMZN"], ["Google", "GOOGL"], ["Meta", "META"]];
/** Un símbolo de bolsa escrito a mano (AMD, BRK-B): así el celular le pone precio en vivo. */
const TICKER = /^[A-Z][A-Z0-9.-]{0,7}$/;
/** Una acción mientras se edita: los montos como texto. */
type HoldingDraft = { name: string; invested: string; value: string; ticker: string | null; shares: string };

const plusDays = (iso: string, days: number) => c.isoOf(new Date(Date.parse(`${iso}T12:00:00`) + days * 86_400_000));

function AccountDialog(props: { id: string | null }) {
  // Foto al abrir (copia plana): los campos arrancan con esto.
  const old = atOpen(() => plain(props.id ? data.accounts.find((a) => a.id === props.id) : undefined));
  const day = atOpen(today);
  const [bank, setBank] = createSignal(old?.bank ?? "");
  const [number, setNumber] = createSignal(old?.number ?? "");
  const [cur, setCur] = createSignal<Currency>(old?.currency ?? "UYU");
  const [kind, setKind] = createSignal<AccountKind>(old?.kind ?? "SAVINGS");
  const [rateTxt, setRateTxt] = createSignal(old?.rate ? c.number(old.rate) : "");
  const [startDate, setStart] = createSignal(old?.startDate ?? day);
  const [endDate, setEnd] = createSignal(old?.endDate ?? plusDays(day, 30));
  // Las inversiones nuevas arrancan con interés simple; las de antes (sin el dato) eran compuestas.
  const [compound, setCompound] = createSignal(old?.kind === "INVEST" ? c.isCompound(old) : false);
  const [holdings, setHoldings] = createSignal<HoldingDraft[]>((old?.holdings ?? []).map((h) => ({
    name: h.name, invested: c.number(h.invested), value: c.number(h.value), ticker: h.ticker ?? null, shares: h.shares ? c.number(h.shares) : "",
  })));
  const [otherStock, setOtherStock] = createSignal("");
  const has = (n: string) => holdings().some((h) => h.name.toLowerCase() === n.toLowerCase());
  const toggleStock = (n: string, ticker: string | null) =>
    setHoldings(has(n) ? holdings().filter((h) => h.name.toLowerCase() !== n.toLowerCase()) : [...holdings(), { name: n, invested: "", value: "", ticker, shares: "" }]);
  const setH = (i: number, patch: Partial<HoldingDraft>) => setHoldings(holdings().map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const [err, setErr] = createSignal("");
  const termDays = () => {
    const s = c.dayOf(startDate());
    const e = c.dayOf(endDate());
    return s === null || e === null ? null : e - s;
  };
  const save = async () => {
    if (!bank().trim()) return setErr("Poné el banco.");
    const stocks = kind() === "STOCKS";
    let parsed: Holding[] = [];
    if (stocks) {
      if (!holdings().length) return setErr("Elegí al menos una acción.");
      for (const h of holdings()) {
        const shares = h.shares.trim() ? c.parseAmount(h.shares) : null;
        if (shares !== null && !(shares > 0)) return setErr(`La cantidad de ${h.name} no es válida.`);
        const inv = c.parseAmount(h.invested);
        if (inv === null || inv < 0) return setErr(`Poné cuánto invertiste en ${h.name}.`);
        if (h.ticker && !shares) return setErr(`Poné cuántas acciones de ${h.name} tenés.`);
        // Con símbolo el valor lo pone el celular con el precio en vivo: hasta entonces queda el de antes (o lo invertido).
        const before = (old?.holdings ?? []).find((x) => x.ticker === h.ticker && x.shares === shares)?.value;
        const v = h.ticker ? before ?? inv : c.parseAmount(h.value);
        if (v === null || v < 0) return setErr(`Poné cuánto vale hoy ${h.name}.`);
        parsed.push({ name: h.name, invested: inv, value: v, ...(h.ticker ? { ticker: h.ticker, shares } : {}) });
      }
    }
    const r = kind() === "SAVINGS" || stocks ? 0 : c.parseAmount(rateTxt());
    if (r === null || r < 0) return setErr("La tasa anual no es un número válido.");
    if (kind() === "TERM" && endDate() && (termDays() ?? 0) <= 0) return setErr("El vencimiento tiene que ser después del inicio.");
    await saveAccount(props.id, {
      bank: bank().trim(),
      number: number().trim(),
      currency: cur(),
      kind: kind(),
      rate: r,
      startDate: kind() === "SAVINGS" || stocks ? null : startDate() || null,
      endDate: kind() === "TERM" ? endDate() || null : null,
      ...(kind() === "INVEST" ? { compound: compound() } : {}),
      holdings: stocks ? parsed : [],
    });
    close();
  };
  return (
    <Modal
      title={old ? "Editar cuenta" : "Nueva cuenta"}
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={save}>Guardar</button></>}
    >
      <div class="chips">
        <For each={BANKS}>{(b) => <button type="button" class={["chip", { on: bank() === b }]} onClick={() => setBank(b)}>{b}</button>}</For>
      </div>
      {field("Banco o billetera", <input type="text" value={bank()} onInput={(e) => setBank(e.currentTarget.value)} placeholder="BROU, Itaú, …" />)}
      {field(kind() === "SAVINGS" ? "Número de caja de ahorro" : kind() === "STOCKS" ? "Cuenta de bolsa o corredor (opcional)" : "Número o referencia (opcional)", <input type="text" value={number()} onInput={(e) => setNumber(e.currentTarget.value)} placeholder="001234567-00001" />)}
      <div class="row2">
        {field("Moneda", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos ($)"], ["USD", "Dólares (US$)"]]} />)}
        {field("Tipo", <Seg value={kind()} onChange={setKind} options={[["SAVINGS", "Caja de ahorro"], ["TERM", "Plazo fijo"], ["INVEST", "Inversión"], ["STOCKS", "Acciones"]]} />)}
      </div>
      <Show when={kind() === "STOCKS"}>
        <small class="hint">Acciones: tocá para elegir una o varias.</small>
        <div class="chips">
          <For each={[...STOCKS, ...holdings().filter((h) => !STOCKS.some(([n]) => n.toLowerCase() === h.name.toLowerCase())).map((h) => [h.name, h.ticker] as [string, string | null])]}>
            {([n, t]) => <button type="button" class={["chip", { on: has(n) }]} onClick={() => toggleStock(n, t)}>{n}</button>}
          </For>
        </div>
        <div class="row2">
          {field("Otra acción", <input type="text" value={otherStock()} onInput={(e) => setOtherStock(e.currentTarget.value)} placeholder="AMD, Mercado Libre…" />, "Escribí el símbolo en mayúsculas (VOO, AMD) para que el celular le ponga el precio en vivo")}
          <button type="button" class="btn" disabled={!otherStock().trim() || has(otherStock().trim())}
            onClick={() => { const n = otherStock().trim(); toggleStock(n, TICKER.test(n) ? n : null); setOtherStock(""); }}>Agregar</button>
        </div>
        {/* For por posición (keyed={false}, el Index de Solid 1): con For común cada tecla rearmaba la fila (objeto nuevo) y el cursor se iba. */}
        <For each={holdings()} keyed={false}>{(h, i) => {
          // Nombre y símbolo en memos: escribir un monto no los cambia, así no se rearman los campos (ni se va el cursor).
          const name = createMemo(() => h().name);
          const ticker = createMemo(() => h().ticker);
          return (
            <div class={ticker() ? "row3" : "row2"}>
              <Show when={ticker()}>
                {field(`${name()} · ${ticker()}: cantidad`, <input type="text" inputmode="decimal" value={h().shares} onInput={(e) => setH(i, { shares: e.currentTarget.value })} placeholder="10" />, "El valor lo pone el precio en vivo")}
              </Show>
              {field(ticker() ? "Invertido" : `${name()}: invertido`, <input type="text" inputmode="decimal" value={h().invested} onInput={(e) => setH(i, { invested: e.currentTarget.value })} placeholder="1.000" />)}
              <Show when={!ticker()}>
                {field("Valor hoy", <input type="text" inputmode="decimal" value={h().value} onInput={(e) => setH(i, { value: e.currentTarget.value })} placeholder="1.100" />)}
              </Show>
            </div>
          );
        }}</For>
        <small class="hint">Montos en {cur() === "UYU" ? "pesos" : "dólares"}. Las que tienen símbolo toman el valor solas (el celular las actualiza con el precio en vivo); las demás llevan «Valor hoy» a mano.</small>
      </Show>
      <Show when={kind() !== "SAVINGS" && kind() !== "STOCKS"}>
        <div class="row3">
          {field(kind() === "TERM" ? "Tasa del banco (% anual)" : "Rendimiento (% anual)", <input type="text" inputmode="decimal" value={rateTxt()} onInput={(e) => setRateTxt(e.currentTarget.value)} placeholder="5,5" />, kind() === "TERM" ? "Interés simple" : undefined)}
          {field(kind() === "TERM" ? "Fecha de constitución" : "Desde", <input type="date" value={startDate()} onInput={(e) => setStart(e.currentTarget.value)} />)}
          <Show when={kind() === "TERM"}>
            {field("Vencimiento", <input type="date" value={endDate()} onInput={(e) => setEnd(e.currentTarget.value)} />, () => ((termDays() ?? 0) > 0 ? `Plazo: ${termDays()} días` : "Tiene que ser después del inicio"))}
          </Show>
        </div>
        <Show when={kind() === "INVEST"}>
          <label class="check">
            <input type="checkbox" checked={compound()} onChange={(e) => setCompound(e.currentTarget.checked)} />
            <span>Interés compuesto <small>(la ganancia se suma al capital cada día y también rinde)</small></span>
          </label>
        </Show>
        <small class="hint">El monto lo cargás después con «Ingresar».</small>
      </Show>
    </Modal>
  );
}

// ---- Plazo fijo vencido: extender o cerrar.

/** Abre la pregunta del próximo plazo vencido que no se dejó para después (si hay). */
export function askNextExpired() {
  const next = c.expiredTerms(data, today()).find((a) => !snoozed(a.id));
  if (next) open({ type: "expired", id: next.id });
}

function ExpiredDialog(props: { id: string }) {
  // Foto al abrir: el plazo como se ve en el diálogo.
  const snap = atOpen(() => {
    const a = plain(data.accounts.find((x) => x.id === props.id && !x.deleted));
    if (!a) return null;
    const targets = c.closeTargets(data, a);
    const firstTarget = targets.preferred?.id ?? targets.options[0]?.id ?? "new";
    return { a, targets, firstTarget, plan: c.extendPlan(a, data.movements, today()), capital: c.balance(a.id, data.movements) };
  });
  if (!snap) return <Modal title="Plazo fijo">El plazo fijo ya no existe.</Modal>;
  const { a, plan, capital, targets } = snap;
  // El vencimiento que se ve: si al confirmar ya cambió (otro dispositivo), no se hace nada.
  const shownEnd = a.endDate ?? "";
  const [mode, setMode] = createSignal<"extend" | "close">("extend");
  const [rateTxt, setRateTxt] = createSignal(c.number(a.rate));
  const [end, setEnd] = createSignal(plan.end);
  const [pick, setPick] = createSignal(false);
  const [target, setTarget] = createSignal<string>(snap.firstTarget);
  const [busy, setBusy] = createSignal(false);
  const [err, setErr] = createSignal("");
  const label = (x: { bank: string; kind: AccountKind; number: string }) => `${x.bank} · ${KIND_LABEL[x.kind]}${x.number ? ` ${x.number}` : ""}`;
  const days = () => {
    const s = c.dayOf(plan.start);
    const e = c.dayOf(end());
    return s === null || e === null ? 0 : e - s;
  };
  const finish = () => {
    close();
    askNextExpired();
  };
  const later = () => {
    snooze(a.id);
    finish();
  };
  const run = async () => {
    if (busy()) return;
    if (mode() === "extend") {
      const r = c.parseAmount(rateTxt());
      if (r === null || r < 0) return setErr("La tasa anual no es un número válido.");
      if (days() <= 0) return setErr("El nuevo vencimiento tiene que ser después del inicio.");
      setBusy(true);
      if (await extendTerm(a.id, r, end(), shownEnd)) toast(`Plazo fijo extendido hasta el ${c.dateLabel(end())}.`);
    } else {
      setBusy(true);
      if (await closeTerm(a.id, target(), shownEnd)) toast("Plazo fijo cerrado: la plata pasó a la otra cuenta.");
    }
    finish();
  };
  return (
    <Modal
      title={`Venció tu plazo fijo en ${a.bank}`}
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={later}>Después</button><button type="button" class="btn primary" disabled={busy()} onClick={run}>{mode() === "extend" ? "Extender" : "Cerrar plazo"}</button></>}
    >
      <div class="expired-sum">
        <div><small>Capital</small><b class="num">{money(capital, a.currency)}</b></div>
        <div><small>Interés ganado</small><span class="tag-est"><b class="num">{signed(plan.interest, a.currency)}</b></span></div>
        <div><small>Total</small><b class="num">{money(capital + plan.interest, a.currency)}</b></div>
      </div>
      <small class="muted">Venció el {c.dateLabel(a.endDate)}. ¿Qué hacemos con la plata?</small>
      <Seg value={mode()} onChange={(v) => { setMode(v); setErr(""); }} options={[["extend", "Extender"], ["close", "Cerrar"]]} />
      <Show when={mode() === "extend"} fallback={
        <div class="expired-close">
          <Show when={targets.preferred && !pick()} fallback={
            field("¿A qué cuenta va la plata?", (
              <select value={target()} onChange={(e) => setTarget(e.currentTarget.value)}>
                <For each={targets.options}>{(x) => <option value={x.id}>{label(x)}</option>}</For>
                <option value="new">Crear caja de ahorro en {a.bank}</option>
              </select>
            ), `Solo cuentas en ${a.currency === "USD" ? "dólares" : "pesos"}, la misma moneda del plazo.`)
          }>
            <p class="expired-to">Va a <b>{label(targets.preferred!)}</b> <button type="button" class="link" onClick={() => setPick(true)}>Elegir otra</button></p>
          </Show>
          <small class="hint">Pasan {money(capital + plan.interest, a.currency)} y el plazo queda en «Cerradas», con su historial. No cambia el reparto entre fondo y metas.</small>
        </div>
      }>
        <div class="row3">
          {field("Tasa (% anual)", <input type="text" inputmode="decimal" value={rateTxt()} onInput={(e) => setRateTxt(e.currentTarget.value)} />)}
          {field("Desde", <input type="date" value={plan.start} disabled />)}
          {field("Nuevo vencimiento", <input type="date" value={end()} onInput={(e) => setEnd(e.currentTarget.value)} />, () => (days() > 0 ? `Plazo: ${days()} días` : "Tiene que ser después del inicio"))}
        </div>
        <small class="hint">El interés se suma al capital: arranca con {money(capital + plan.interest, a.currency)}.</small>
      </Show>
    </Modal>
  );
}

const MV_LABEL: Record<MovementKind, string> = { IN: "Ingresar", OUT: "Sacar", SET: "Corregir" };

function MovementDialog(props: { accountId: string; kind: MovementKind }) {
  // Foto al abrir: la cuenta, su saldo y si hay fondo de emergencia.
  const { a, bal, hasFund } = atOpen(() => {
    const a = plain(data.accounts.find((x) => x.id === props.accountId))!;
    return { a, bal: c.balance(a.id, data.movements), hasFund: config().emergencyPct > 0 };
  });
  const [mode, setMode] = createSignal<MovementKind>(props.kind);
  const [amount, setAmount] = createSignal("");
  const [note, setNote] = createSignal("");
  const [fromFund, setFromFund] = createSignal<"no" | "si">("no");
  const [err, setErr] = createSignal("");
  // Lo que se guarda, con signo; al corregir, la diferencia con el saldo de hoy.
  const delta = () => {
    const v = c.parseAmount(amount());
    if (v === null || v < 0) return null;
    return mode() === "IN" ? v : mode() === "OUT" ? -v : v - bal;
  };
  const save = async () => {
    const d = delta();
    if (d === null || Math.abs(d) < 0.005) return setErr(mode() === "SET" ? "Escribí el saldo correcto (distinto del actual)." : "Escribí un monto válido.");
    await addMovement(a.id, mode(), d, note().trim(), mode() === "OUT" && fromFund() === "si");
    close();
  };
  return (
    <Modal
      title={a.bank}
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={save}>Guardar</button></>}
    >
      <Seg value={mode()} onChange={(v) => { setMode(v); setErr(""); }} options={[["IN", "Ingresar"], ["OUT", "Sacar"], ["SET", "Corregir"]]} />
      <p class="muted">Saldo actual: <b class="num">{money(bal, a.currency)}</b></p>
      <Show when={mode() === "SET"}><small class="muted">Corrige el saldo sin contarlo como ingreso ni retiro.</small></Show>
      {field(
        mode() === "SET" ? `Saldo correcto (${a.currency})` : `Monto (${a.currency})`,
        <input type="text" inputmode="decimal" autofocus value={amount()} onInput={(e) => setAmount(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="1.234,50" />,
      )}
      {field("Nota (opcional)", <input type="text" value={note()} onInput={(e) => setNote(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} />)}
      <Show when={mode() === "OUT" && hasFund}>
        {field("¿De dónde sale?", <Seg value={fromFund()} onChange={setFromFund} options={[["no", "General"], ["si", "Fondo de emergencia"]]} />,
          () => (fromFund() === "si" ? "Baja solo el fondo; las metas quedan igual. Los próximos ingresos lo reponen primero." : "Baja todo en proporción: el fondo y lo que va a las metas."))}
      </Show>
      <Show when={delta() !== null && Math.abs(delta()!) >= 0.005}>
        <div class="preview">
          <Show
            when={mode() !== "SET"}
            fallback={<b class="muted">Corrección de {c.signedMoney(delta()!, a.currency)}</b>}
          >
            <b class={{ up: delta()! >= 0, down: delta()! < 0 }}>
              {c.signedMoney(delta()!, a.currency)}
              <Show when={Math.abs(bal) >= 0.005}> ({c.percent((delta()! / bal) * 100)})</Show>
            </b>
          </Show>
          <small class="muted">Queda en {c.money(bal + delta()!, a.currency)} · {c.money(c.convert(bal + delta()!, a.currency, other(a.currency), usd()), other(a.currency))}</small>
        </div>
      </Show>
    </Modal>
  );
}

const KIND_ROW: Record<MovementKind, string> = { IN: "Ingreso", OUT: "Retiro", SET: "Corrección" };

/** Corrige un movimiento ya cargado: cambia el monto o la nota sin sumar otro movimiento. */
function EditMovementDialog(props: { accountId: string; movementId: string }) {
  // Foto al abrir (copias planas): el movimiento como estaba.
  const a = atOpen(() => plain(data.accounts.find((x) => x.id === props.accountId)));
  const m = atOpen(() => plain(data.movements.find((x) => x.id === props.movementId)));
  if (!a || !m) return <Modal title="Movimiento">Ya no existe.</Modal>;
  const [amount, setAmount] = createSignal(c.number(Math.abs(m.amount)));
  const [note, setNote] = createSignal(m.note);
  const [err, setErr] = createSignal("");
  const save = async () => {
    const v = c.parseAmount(amount());
    if (v === null || v <= 0) return setErr("Escribí un monto válido.");
    // Ingreso positivo, retiro negativo; una corrección conserva el signo que tenía.
    await editMovement(m.id, m.amount < 0 ? -v : v, note());
    close();
  };
  return (
    <Modal
      title={`Editar ${KIND_ROW[m.kind].toLowerCase()}`}
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={save}>Guardar</button></>}
    >
      <p class="muted">Antes: <b class="num">{c.signedMoney(m.amount, a.currency)}</b> · {new Date(m.at).toLocaleDateString("es-UY")}</p>
      {field(`Monto (${a.currency})`, <input type="text" inputmode="decimal" autofocus value={amount()} onInput={(e) => setAmount(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} />)}
      {field("Nota", <input type="text" value={note()} onInput={(e) => setNote(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} />)}
      <small class="muted">Se corrige este movimiento: no se agrega un ingreso ni un retiro nuevo.</small>
    </Modal>
  );
}

function Detail(props: { id: string }) {
  const a = () => data.accounts.find((x) => x.id === props.id && !x.deleted);
  const self: Dialog = { type: "detail", id: props.id };
  const splits = () => (config().emergencyPct > 0 ? c.allocate(data, usd(), config().emergencyPct, config().floorPct).splits : {});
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
                <button type="button" class="btn danger" onClick={() => open({ type: "confirm", text: `¿Borrar ${acc().bank} ${acc().number} y todos sus movimientos? Se borra también en el celular.`, ok: "Borrar cuenta", run: () => deleteAccount(acc().id) })}>Borrar cuenta</button>
                <Show when={!c.isClosed(acc())} fallback={<><span class="grow" /><span class="muted">Cerrada el {new Date(acc().closedAt!).toLocaleDateString("es-UY")}</span></>}>
                <button type="button" class="btn" onClick={() => open({ type: "account", id: acc().id }, self)}>Editar cuenta</button>
                <span class="grow" />
                <button type="button" class="btn fill-accent" onClick={() => open({ type: "movement", accountId: acc().id, kind: "SET" }, self)}>Corregir</button>
                <button type="button" class="btn fill-down" onClick={() => open({ type: "movement", accountId: acc().id, kind: "OUT" }, self)}>− Sacar</button>
                <button type="button" class="btn fill-up" onClick={() => open({ type: "movement", accountId: acc().id, kind: "IN" }, self)}>+ Ingresar</button>
                </Show>
              </>
            }
          >
            <div class="detail-head">
              <div class="detail-title">
                <b class="num detail-value">{money(y().value, acc().currency)}</b>
                <CurrencyTag cur={acc().currency} />
              </div>
              <small class="muted num">≈ {money(c.convert(y().value, acc().currency, other(acc().currency), usd()), other(acc().currency))}</small>
              <Show when={acc().number}>
                <button type="button" class="acc-number" title="Copiar el número" onClick={() => copy(acc().number)}>
                  <span class="num">{acc().number}</span>
                  <b class="accent-text">Copiar</b>
                </button>
              </Show>
              <div class="acc-lines"><YieldLines a={acc()} /></div>
            </div>
            <Show when={acc().kind !== "SAVINGS" && !c.isClosed(acc())}>
            <div class="detail-top">
              <Show when={acc().kind !== "SAVINGS"}>
                <div><small>Capital</small><Both v={y().capital} cur={acc().currency} /></div>
                <div><small>Interés ganado ({c.number(acc().rate)} % anual)</small><Both v={y().earned} cur={acc().currency} /></div>
              </Show>
              <Show when={acc().kind === "TERM" && y().atEnd !== null}>
                <div><small>Total al vencimiento</small><Both v={y().capital + y().atEnd!} cur={acc().currency} /></div>
              </Show>
              <Show when={acc().kind !== "SAVINGS" && acc().startDate}><div><small>Desde</small><b>{c.dateLabel(acc().startDate)}</b></div></Show>
            </div>
            </Show>
            <h4>Movimientos</h4>
            <Show when={hist().length} fallback={<p class="empty">Todavía no hay.</p>}>
              <small class="muted">{c.isClosed(acc()) ? "Cuenta cerrada: solo lectura." : "Tocá uno para corregir el monto o la nota."}</small>
              <div class="hist">
                <For each={hist()}>
                  {(h) => {
                    const m = h.movement;
                    const fix = () => m.kind === "SET";
                    const sp = () => splits()[m.id];
                    // Transferencias y cuentas cerradas: solo lectura (el otro lado quedaría descuadrado).
                    const ro = () => !c.canEditMovement(m, acc());
                    const edit = () => !ro() && open({ type: "editMovement", accountId: acc().id, movementId: m.id }, self);
                    return (
                      <div class={["hist-row", { ro: ro() }]} role={ro() ? undefined : "button"} tabindex={ro() ? undefined : 0} title={ro() ? (m.transferId ? "Transferencia: no se cambia" : undefined) : "Corregir el monto o la nota"} onClick={edit} onKeyDown={(e) => e.key === "Enter" && edit()}>
                        <i class={["dot", { up: !fix() && m.amount >= 0, down: !fix() && m.amount < 0 }]} />
                        <span class="hist-main">
                          <b class={["num", { up: !fix() && m.amount >= 0, down: !fix() && m.amount < 0, muted: fix() }]}>
                            {signed(m.amount, acc().currency)}
                            <Show when={h.pct !== null}><span class="hist-pct"> {c.percent(h.pct!)}</span></Show>
                          </b>
                          <small class="muted">
                            {new Date(m.at).toLocaleString("es-UY", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} · {KIND_ROW[m.kind] ?? m.kind}
                            {m.fromEmergency ? " · del fondo de emergencia" : ""}
                            {m.transferId ? " · transferencia" : ""}
                            {m.note ? ` · ${m.note}` : ""}
                          </small>
                          <Show when={sp() && (sp()!.toFund > 0.5 || sp()!.toGoals > 0.5)}>
                            <small class="accent-text">→ {money(sp()!.toGoals, "UYU")} a metas · {money(sp()!.toFund, "UYU")} al fondo</small>
                          </Show>
                        </span>
                        <Show when={!ro()}>
                          <button type="button" class="btn tiny ghost" title="Borrar este movimiento" onClick={(e) => { e.stopPropagation(); open({ type: "confirm", text: `¿Borrar el movimiento de ${c.signedMoney(m.amount, acc().currency)}?`, ok: "Borrar", run: () => deleteMovement(m.id) }, self); }}>✕</button>
                        </Show>
                      </div>
                    );
                  }}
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
  // Foto al abrir: la meta como estaba, cuántas hay, su prioridad y el % que ya tienen las demás.
  const { old, count, currentPrio, others } = atOpen(() => {
    const old = plain(props.id ? data.goals.find((g) => g.id === props.id) : undefined);
    const goals = sortedGoals();
    return { old, count: goals.length, currentPrio: old ? goals.findIndex((g) => g.id === old.id) + 1 : goals.length + 1, others: c.assignedPercent(data.goals.filter((g) => g.id !== props.id)) };
  });
  const maxPrio = old ? count : count + 1;
  const sixMonths = () => { const d = new Date(); d.setMonth(d.getMonth() + 6); return c.isoOf(d); };
  const [name, setName] = createSignal(old?.name ?? "");
  const [target, setTarget] = createSignal(old ? c.number(old.target) : "");
  const [cur, setCur] = createSignal<Currency>(old?.currency ?? "USD");
  const [deadline, setDeadline] = createSignal(old?.deadline ?? sixMonths());
  const [acc, setAcc] = createSignal<string>(old?.accountId ?? "");
  const [prio, setPrio] = createSignal(String(Math.min(Math.max(currentPrio, 1), maxPrio)));
  const [pctTxt, setPctTxt] = createSignal(old?.percent != null ? c.number(old.percent) : "");
  const [note, setNote] = createSignal(old?.note ?? "");
  const [err, setErr] = createSignal("");
  const pct = () => {
    if (!pctTxt().trim()) return null;
    const v = c.parseAmount(pctTxt());
    return v !== null && v >= 0 && v <= 100 ? v : undefined; // undefined = mal escrito
  };
  const save = async () => {
    const t = c.parseAmount(target());
    const p = Number(prio());
    if (!name().trim()) return setErr("Poné para qué es.");
    if (t === null || t <= 0) return setErr("El monto no es válido.");
    if (!c.dayOf(deadline())) return setErr("Elegí la fecha.");
    if (!Number.isInteger(p) || p < 1 || p > maxPrio) return setErr(`La prioridad va de 1 a ${maxPrio}.`);
    if (pct() === undefined) return setErr("El porcentaje va de 0 a 100.");
    const percent = pct() ?? null;
    await saveGoal(props.id, { name: name().trim(), target: t, currency: cur(), deadline: deadline(), accountId: percent !== null ? null : acc() || null, percent, note: note().trim() }, p);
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
      {field("Para qué", <input type="text" value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder="Viaje, auto, colchón…" />)}
      <div class="row2">
        {field("Monto objetivo", <input type="text" inputmode="decimal" value={target()} onInput={(e) => setTarget(e.currentTarget.value)} placeholder="5.000" />, () => { const v = c.parseAmount(target()); return v === null ? undefined : `= ${c.money(c.convert(v, cur(), other(cur()), usd()), other(cur()))} al dólar de hoy`; })}
        {field("Moneda", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos ($)"], ["USD", "Dólares (US$)"]]} />)}
      </div>
      <div class="row3">
        {field("Fecha límite", <input type="date" value={deadline()} min={today()} onInput={(e) => setDeadline(e.currentTarget.value)} />)}
        {field(`Prioridad (1 a ${maxPrio})`, <input type="number" min={1} max={maxPrio} step={1} value={prio()} onInput={(e) => setPrio(e.currentTarget.value)} />, "La #1 recibe primero su cuota del mes")}
        {field("% de los ahorros (opcional)", <input type="text" inputmode="decimal" value={pctTxt()} onInput={(e) => setPctTxt(e.currentTarget.value)} placeholder="25" />)}
      </div>
      <Show
        when={typeof pct() === "number"}
        fallback={
          <>
            <small class="muted">Sin porcentaje, la meta cuenta todo lo de la cuenta elegida.</small>
            {field(
              "Cuenta con la que ahorrás",
              <select value={acc()} onChange={(e) => setAcc(e.currentTarget.value)}>
                <option value="">Todas las cuentas</option>
                <For each={sortedAccounts()}>{(a) => <option value={a.id}>{a.bank} {a.number} ({a.currency})</option>}</For>
              </select>,
            )}
          </>
        }
      >
        <small class={{ down: others + (pct() as number) > 100.005, muted: others + (pct() as number) <= 100.005 }}>
          Le tocan {money((c.available(data, cur(), usd(), today(), config().emergencyPct, config().floorPct) * (pct() as number)) / 100, cur())} de lo que tenés hoy · entre todas las metas: {c.number(others + (pct() as number))} %
        </small>
      </Show>
      {field("Notas (opcional)", <textarea rows={3} value={note()} onInput={(e) => setNote(e.currentTarget.value)} placeholder="Qué incluye, links, ideas…" />)}
    </Modal>
  );
}

/** Porcentaje del total que se aparta como fondo de emergencia, y su piso. */
function EmergencyDialog() {
  const cfg = atOpen(() => plain(config())!);
  const [pctTxt, setPctTxt] = createSignal(cfg.emergencyPct > 0 ? c.number(cfg.emergencyPct) : "");
  const [floorTxt, setFloorTxt] = createSignal(c.number(cfg.floorPct));
  const [err, setErr] = createSignal("");
  const pct = () => (pctTxt().trim() ? c.parseAmount(pctTxt()) : 0);
  const floor = () => c.parseAmount(floorTxt());
  const okPct = () => pct() !== null && pct()! >= 0 && pct()! <= 100;
  const okFloor = () => floor() !== null && floor()! >= 0 && floor()! <= 100;
  const save = async () => {
    if (!okPct()) return setErr("El porcentaje va de 0 a 100.");
    if (!okFloor()) return setErr("El piso va de 0 a 100.");
    await saveSettings(pct()!, floor()!);
    close();
  };
  return (
    <Modal
      title="Fondo de emergencia"
      foot={<><span class="err">{err()}</span><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={save}>Guardar</button></>}
    >
      <p class="muted">Qué parte de tus ahorros queda apartada para emergencias. Se sincroniza con el celular.</p>
      {field("Porcentaje (%)", <input type="text" inputmode="decimal" autofocus value={pctTxt()} onInput={(e) => setPctTxt(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="0" />)}
      <div class="chips">
        <For each={[0, 10, 20, 30, 50]}>{(v) => <button type="button" class={["chip", { on: (pct() ?? -1) === v }]} onClick={() => setPctTxt(v === 0 ? "" : c.number(v))}>{v} %</button>}</For>
      </div>
      <Show when={okPct()}><b class="num">= {money((c.total(data, "UYU", usd(), today()) * pct()!) / 100, "UYU")}</b></Show>
      {field("Piso mínimo (% del fondo)", <input type="text" inputmode="decimal" value={floorTxt()} onInput={(e) => setFloorTxt(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && save()} />)}
      <small class="muted">Cada ingreso cubre primero la cuota del mes de las metas (por prioridad); lo que sobra repone el fondo. Si el fondo queda por debajo del piso, se repone eso antes. Un retiro «del fondo» baja solo el fondo.</small>
    </Modal>
  );
}

/** Ordenar arrastrando (o con las flechas). En las metas, el orden es la prioridad. */
function ReorderDialog(props: { what: "accounts" | "goals" }) {
  const goals = props.what === "goals";
  const start: [string, string][] = atOpen(() => (goals ? sortedGoals().map((g) => [g.id, g.name]) : sortedAccounts().map((a) => [a.id, `${a.bank}  ·  ${a.currency}`])));
  const [list, setList] = createSignal(start);
  const [drag, setDrag] = createSignal<string | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= list().length || from === to) return;
    const l = [...list()];
    l.splice(to, 0, l.splice(from, 1)[0]);
    setList(l);
  };
  const done = async () => {
    const ids = list().map(([id]) => id);
    await (goals ? reorderGoals(ids) : reorderAccounts(ids));
    close();
  };
  return (
    <Modal
      title={goals ? "Prioridad de las metas" : "Ordenar cuentas"}
      foot={<><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={done}>Listo</button></>}
    >
      <small class="muted">Arrastrá desde la manija ≡, o usá las flechas.{goals ? " La #1 recibe primero su cuota del mes." : ""}</small>
      <div class="reorder">
        <For each={list()}>
          {([id, label], i) => (
            <div
              class={["reorder-row", { dragging: drag() === id }]}
              draggable="true"
              onDragStart={(e) => { setDrag(id); e.dataTransfer?.setData("text/plain", id); if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"; }}
              onDragEnter={(e) => { e.preventDefault(); const from = list().findIndex(([x]) => x === drag()); if (from >= 0) move(from, i()); }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              onDragEnd={() => setDrag(null)}
            >
              <span class="handle" aria-hidden="true">≡</span>
              <Show when={goals}><b class="accent-text prio-n">#{i() + 1}</b></Show>
              <span class="grow ellipsis">{label}</span>
              <button type="button" class="icon-btn" title="Subir" disabled={i() === 0} onClick={() => move(i(), i() - 1)}><Icon d="M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z" /></button>
              <button type="button" class="icon-btn" title="Bajar" disabled={i() === list().length - 1} onClick={() => move(i(), i() + 1)}><Icon d="M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z" /></button>
            </div>
          )}
        </For>
      </div>
    </Modal>
  );
}

/**
 * Ordenar cuentas ahora que van agrupadas: se ordenan los bancos y, dentro de cada banco con varias cuentas,
 * sus cuentas (sin sacarlas del banco). Se guarda banco por banco (`flatOrder`).
 */
function BankReorderDialog() {
  const UP = "M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z";
  const DOWN = "M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z";
  const label = (a: Account) => `${KIND_LABEL[a.kind]} · ${a.currency}${a.number ? ` · ${a.number}` : ""}`;
  // Cada banco con su lista en una señal propia: al mover una cuenta no se rearma el resto (ni se corta el arrastre).
  // Foto al abrir: los bancos y sus cuentas como estaban.
  const [banks, setBanks] = createSignal(
    atOpen(() => c.groupByBank(sortedAccounts()).map((g) => {
      const [items, setItems] = createSignal<[string, string][]>(g.accounts.map((a) => [a.id, label(a)]));
      return { key: g.key, bank: g.bank || "Sin banco", items, setItems };
    })),
  );
  type Drag = { level: "bank"; key: string } | { level: "acct"; key: string; id: string };
  const [drag, setDrag] = createSignal<Drag | null>(null);
  const moveBank = (from: number, to: number) => setBanks(c.moveIn(banks(), from, to));
  const done = async () => {
    await reorderAccounts(c.flatOrder(banks().map((b) => b.items().map(([id]) => id))));
    close();
  };
  const start = (e: DragEvent, d: Drag) => {
    e.stopPropagation();
    setDrag(d);
    e.dataTransfer?.setData("text/plain", d.key);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  return (
    <Modal
      title="Ordenar cuentas"
      foot={<><button type="button" class="btn" onClick={close}>Cancelar</button><button type="button" class="btn primary" onClick={done}>Listo</button></>}
    >
      <small class="muted">Ordená los bancos y, dentro de cada uno, sus cuentas. Arrastrá desde la manija ≡, o usá las flechas.</small>
      <div class="reorder">
        <For each={banks()}>
          {(b, i) => {
            const many = () => b.items().length > 1;
            return (
              <div class={["reorder-bank", { dragging: drag()?.level === "bank" && drag()?.key === b.key }]}>
                <div
                  class="reorder-row"
                  draggable="true"
                  onDragStart={(e) => start(e, { level: "bank", key: b.key })}
                  onDragEnter={(e) => { e.preventDefault(); const d = drag(); if (d?.level === "bank") moveBank(banks().findIndex((x) => x.key === d.key), i()); }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => e.preventDefault()}
                  onDragEnd={() => setDrag(null)}
                >
                  <span class="handle" aria-hidden="true">≡</span>
                  <span class="grow ellipsis"><b>{b.bank}</b> <span class="muted">{many() ? `· ${b.items().length} cuentas` : `· ${b.items()[0][1]}`}</span></span>
                  <button type="button" class="icon-btn" title="Subir el banco" disabled={i() === 0} onClick={() => moveBank(i(), i() - 1)}><Icon d={UP} /></button>
                  <button type="button" class="icon-btn" title="Bajar el banco" disabled={i() === banks().length - 1} onClick={() => moveBank(i(), i() + 1)}><Icon d={DOWN} /></button>
                </div>
                <Show when={many()}>
                  <div class="reorder-sub">
                    <For each={b.items()}>
                      {([id, text], j) => (
                        <div
                          class={["reorder-row", { dragging: drag()?.level === "acct" && (drag() as { id?: string }).id === id }]}
                          draggable="true"
                          onDragStart={(e) => start(e, { level: "acct", key: b.key, id })}
                          onDragEnter={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const d = drag();
                            // Una cuenta solo se mueve dentro de su banco.
                            if (d?.level === "acct" && d.key === b.key) b.setItems(c.moveIn(b.items(), b.items().findIndex(([x]) => x === d.id), j()));
                          }}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => e.preventDefault()}
                          onDragEnd={() => setDrag(null)}
                        >
                          <span class="handle" aria-hidden="true">≡</span>
                          <span class="grow ellipsis">{text}</span>
                          <button type="button" class="icon-btn" title="Subir" disabled={j() === 0} onClick={() => b.setItems(c.moveIn(b.items(), j(), j() - 1))}><Icon d={UP} /></button>
                          <button type="button" class="icon-btn" title="Bajar" disabled={j() === b.items().length - 1} onClick={() => b.setItems(c.moveIn(b.items(), j(), j() + 1))}><Icon d={DOWN} /></button>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </div>
            );
          }}
        </For>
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

/** La nota entera, con su formato; «Editar» va al formulario de la meta o del gasto. */
function NoteDialog(props: { title: string; text: string; edit: Dialog }) {
  return (
    <Modal
      title={props.title}
      wide
      foot={<><button type="button" class="btn" onClick={() => open(props.edit)}>Editar</button><button type="button" class="btn primary" onClick={close}>Cerrar</button></>}
    >
      <NoteView text={props.text} />
    </Modal>
  );
}

export function Dialogs() {
  // El diálogo abierto es fijo (keyed): los Match también, así cada diálogo recibe valores planos y no accesores.
  return (
    <Show when={dialog()} keyed>
      {(d) => (
        <Switch>
          <Match when={d.type === "account" && d} keyed>{(x) => <AccountDialog id={x.id} />}</Match>
          <Match when={d.type === "movement" && d} keyed>{(x) => <MovementDialog accountId={x.accountId} kind={x.kind} />}</Match>
          <Match when={d.type === "editMovement" && d} keyed>{(x) => <EditMovementDialog accountId={x.accountId} movementId={x.movementId} />}</Match>
          <Match when={d.type === "detail" && d} keyed>{(x) => <Detail id={x.id} />}</Match>
          <Match when={d.type === "goal" && d} keyed>{(x) => <GoalDialog id={x.id} />}</Match>
          <Match when={d.type === "emergency"}><EmergencyDialog /></Match>
          <Match when={d.type === "expired" && d} keyed>{(x) => <ExpiredDialog id={x.id} />}</Match>
          <Match when={d.type === "reorder" && d} keyed>{(x) => (x.what === "accounts" ? <BankReorderDialog /> : <ReorderDialog what="goals" />)}</Match>
          <Match when={d.type === "expense" && d} keyed>{(x) => <ExpenseDialog id={x.id} />}</Match>
          <Match when={d.type === "expenseMonth" && d} keyed>{(x) => <ExpenseMonthDialog id={x.id} month={x.month} />}</Match>
          <Match when={d.type === "expenseLists"}><ExpenseListsDialog /></Match>
          <Match when={d.type === "loan" && d} keyed>{(x) => <LoanDialog id={x.id} />}</Match>
          <Match when={d.type === "note" && d} keyed>{(x) => <NoteDialog title={x.title} text={x.text} edit={x.edit} />}</Match>
          <Match when={d.type === "confirm" && d} keyed>{(x) => <Confirm text={x.text} ok={x.ok} run={x.run} />}</Match>
        </Switch>
      )}
    </Show>
  );
}
