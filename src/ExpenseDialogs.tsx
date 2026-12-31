// Diálogos de Gastos: crear o editar un gasto, y lo que pasó con un gasto en un mes (pagado, monto real, no se pagó).
import { createMemo, createSignal, For, Show } from "solid-js";
import * as c from "./calc";
import { field, Modal, Seg } from "./Dialogs";
import * as x from "./expenses";
import { money, other } from "./Home";
import { asExpense, loanIdOf, numberIn } from "./loans";
import type { Currency, ExpenseFreq } from "./model";
import {
  addListItem, clearPayment, data, deleteExpense, endExpense, expenseLists, expMonth, removeListItem, saveExpense, setPayment, today, toast, usd,
} from "./store";
import { atOpen, close, open, plain } from "./ui";

/**
 * Elegir de una lista que se puede editar (tipos o tarjetas): se toca para elegir, «+ Agregar» suma uno y
 * «Quitar…» muestra una ✕ en cada uno. Si algún gasto usa el que se quita, pregunta antes: esos gastos
 * quedan «Sin tipo» o «Sin definir». Sin `onChange` es solo para administrar la lista.
 */
export function ListPicker(props: { kind: x.ListKind; value?: string; onChange?: (v: string) => void; none: string; placeholder: string }) {
  const [adding, setAdding] = createSignal(false);
  const [text, setText] = createSignal("");
  const [editing, setEditing] = createSignal(!props.onChange);
  const [asking, setAsking] = createSignal<string | null>(null);
  const items = () => expenseLists()[props.kind];
  const pick = (v: string) => !editing() && props.onChange?.(v);
  const add = async () => {
    const v = text().trim();
    if (!v) return;
    const same = items().find((i) => i.toLowerCase() === v.toLowerCase());
    if (!same) await addListItem(props.kind, v);
    props.onChange?.(same ?? v);
    setText("");
    setAdding(false);
  };
  const users = (v: string) => x.usersOf(data, props.kind, v).length;
  const remove = async (v: string) => {
    if (users(v) && asking() !== v) return setAsking(v);
    setAsking(null);
    await removeListItem(props.kind, v);
    if (props.value?.toLowerCase() === v.toLowerCase()) props.onChange?.("");
  };
  return (
    <div class="list-pick">
      <div class="chips">
        <Show when={props.onChange && !editing()}>
          <button type="button" class={["chip", { on: !props.value?.trim() }]} onClick={() => pick("")}>{props.none}</button>
        </Show>
        <For each={items()}>
          {(v) => (
            <span class={["chip-item", { editing: editing() }]}>
              <button type="button" class={["chip", { on: !editing() && props.value?.trim().toLowerCase() === v.toLowerCase() }]} disabled={editing()} onClick={() => pick(v)}>{v}</button>
              <Show when={editing()}>
                <button type="button" class="chip-x" title={`Quitar «${v}»`} aria-label={`Quitar «${v}»`} onClick={() => remove(v)}>✕</button>
              </Show>
            </span>
          )}
        </For>
        <Show when={adding()} fallback={<button type="button" class="chip chip-add" onClick={() => setAdding(true)}>+ Agregar</button>}>
          <span class="chip-new">
            <input type="text" value={text()} placeholder={props.placeholder} ref={(el) => setTimeout(() => el.focus())}
              onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") { e.stopPropagation(); setAdding(false); } }} />
            <button type="button" class="btn tiny primary" onClick={add}>Agregar</button>
            <button type="button" class="btn tiny" onClick={() => setAdding(false)}>Cancelar</button>
          </span>
        </Show>
        <Show when={props.onChange}>
          <button type="button" class="link list-edit" onClick={() => { setEditing(!editing()); setAsking(null); }}>{editing() ? "Listo" : "Quitar…"}</button>
        </Show>
      </div>
      <Show when={asking()}>
        {(v) => (
          <div class="list-ask">
            <span>«{v()}» lo {users(v()) === 1 ? "usa 1 gasto" : `usan ${users(v())} gastos`}: si lo quitás, {users(v()) === 1 ? "queda" : "quedan"} «{props.none}».</span>
            <button type="button" class="btn tiny danger" onClick={() => remove(v())}>Quitar igual</button>
            <button type="button" class="btn tiny" onClick={() => setAsking(null)}>Cancelar</button>
          </div>
        )}
      </Show>
    </div>
  );
}

/** Para administrar las dos listas desde la pestaña. */
export function ExpenseListsDialog() {
  return (
    <Modal title="Tipos y tarjetas" wide>
      <div class="field"><span>Tipos de gasto</span><ListPicker kind="categories" none="Sin tipo" placeholder="Nuevo tipo" /></div>
      <div class="field"><span>Tarjetas y cuentas con las que pagás</span><ListPicker kind="paidWith" none="Sin definir" placeholder="Tarjeta OCA, PayPal…" /></div>
      <small class="hint">Tocá la ✕ para quitar uno. Si algún gasto lo usa, te pregunta antes y ese gasto queda sin tipo o sin tarjeta.</small>
    </Modal>
  );
}

/** Mes y año en español ("AAAA-MM"; vacío si `optional` y se elige «Sin fin»). El control nativo sale en inglés. */
export function MonthPick(props: { value: string; onChange: (v: string) => void; optional?: string }) {
  const parts = () => (x.isMonth(props.value) ? { m: x.monthNum(props.value), y: Number(props.value.slice(0, 4)) } : null);
  const thisYear = () => Number(today().slice(0, 4));
  const set = (m: number | null, y: number) => props.onChange(m ? `${y}-${String(m).padStart(2, "0")}` : "");
  return (
    <div class="month-pick">
      <select value={parts()?.m ?? ""} onChange={(e) => set(e.currentTarget.value ? Number(e.currentTarget.value) : null, parts()?.y ?? thisYear())}>
        <Show when={props.optional}><option value="">{props.optional}</option></Show>
        <For each={x.MONTHS}>{(n, i) => <option value={i() + 1}>{n[0].toUpperCase() + n.slice(1)}</option>}</For>
      </select>
      <input type="number" min={2000} max={2100} step={1} disabled={!parts()} value={parts()?.y ?? thisYear()}
        onChange={(e) => { const y = Number(e.currentTarget.value); if (y >= 2000 && y <= 2100 && parts()) set(parts()!.m, y); }} />
    </div>
  );
}

function MonthChips(props: { value: number[]; onChange: (v: number[]) => void }) {
  const toggle = (m: number) => props.onChange(props.value.includes(m) ? props.value.filter((v) => v !== m) : [...props.value, m].sort((a, b) => a - b));
  return (
    <div class="chips month-chips">
      <For each={x.MONTHS_SHORT}>
        {(name, i) => <button type="button" class={["chip", { on: props.value.includes(i() + 1) }]} onClick={() => toggle(i() + 1)}>{name}</button>}
      </For>
    </div>
  );
}

export function ExpenseDialog(props: { id: string | null }) {
  // Foto al abrir (copia plana): el gasto como estaba, el mes de hoy, el que se mira y si existe el tipo «Servicios».
  const { old, thisMonth, viewed, services } = atOpen(() => ({
    old: plain(props.id ? data.expenses?.find((e) => e.id === props.id && !e.deleted) : undefined),
    thisMonth: x.monthOf(today()),
    viewed: expMonth(),
    services: expenseLists().categories.includes("Servicios"),
  }));
  const [name, setName] = createSignal(old?.name ?? "");
  const [category, setCategory] = createSignal(old?.category ?? (services ? "Servicios" : ""));
  const [amountTxt, setAmountTxt] = createSignal(old ? c.amountText(old.amount) : "");
  const [cur, setCur] = createSignal<Currency>(old?.currency ?? "UYU");
  const [approx, setApprox] = createSignal(old?.approx ?? false);
  const [auto, setAuto] = createSignal<"auto" | "manual">(old ? (old.auto ? "auto" : "manual") : "auto");
  const [paidWith, setPaidWith] = createSignal(old?.paidWith ?? "");
  const [day, setDay] = createSignal(old?.day ?? "");
  const [freq, setFreq] = createSignal<ExpenseFreq>(old?.freq ?? "MONTHLY");
  const [allMonths, setAllMonths] = createSignal(old ? old.freq !== "MONTHLY" || !old.months.length : true);
  const [months, setMonths] = createSignal<number[]>(old?.months?.length ? [...old.months] : [x.monthNum(viewed)]);
  const [from, setFrom] = createSignal(old?.from || viewed);
  const [until, setUntil] = createSignal(old?.until ?? "");
  const [priceFrom, setPriceFrom] = createSignal(thisMonth);
  const [note, setNote] = createSignal(old?.note ?? "");
  const [err, setErr] = createSignal("");
  const amount = () => c.parseAmount(amountTxt());
  // Negativo solo si ya lo era (una devolución).
  const refund = !!old && old.amount < 0;
  const priceChanged = () => !!old && freq() !== "ONCE" && (amount() !== old.amount || cur() !== old.currency);
  const ended = () => !!old && x.isEnded(old, thisMonth);

  const save = async () => {
    const a = amount();
    if (!name().trim()) return setErr("Poné qué es.");
    if (a === null || (a < 0 && !refund)) return setErr("El monto no es válido.");
    if (!x.isMonth(from())) return setErr(freq() === "ONCE" ? "Elegí el mes." : "Elegí desde qué mes.");
    const every = freq() === "MONTHLY" && allMonths();
    const ms = every ? [] : months();
    if (freq() !== "ONCE" && !every && !ms.length) return setErr("Elegí al menos un mes.");
    const u = freq() === "ONCE" ? from() : until() || null;
    if (u && !x.isMonth(u)) return setErr("El mes de fin no es válido.");
    if (u && u < from()) return setErr("El fin tiene que ser después del comienzo.");
    if (priceChanged() && !x.isMonth(priceFrom())) return setErr("Elegí desde qué mes rige el monto nuevo.");
    await saveExpense(props.id, {
      name: name().trim(), category: category().trim(), amount: a, currency: cur(), approx: approx(), auto: auto() === "auto",
      paidWith: paidWith().trim(), day: day().trim(), freq: freq(), months: freq() === "ONCE" ? [] : ms, from: from(), until: u, note: note().trim(),
    }, priceFrom());
    close();
  };

  const remove = () => open({ type: "confirm", text: `¿Borrar «${old!.name}» y todo lo marcado en sus meses? Si solo lo dejaste de pagar, mejor «Dar de baja»: así queda en el histórico.`, ok: "Borrar gasto", run: () => deleteExpense(old!.id) });
  const end = async () => {
    await endExpense(old!.id, ended() ? null : thisMonth);
    toast(ended() ? "Vuelve a contar." : `Dado de baja: cuenta hasta ${x.monthLabel(thisMonth)}.`);
    close();
  };

  return (
    <Modal
      title={old ? "Editar gasto" : "Nuevo gasto"}
      wide
      foot={
        <>
          <Show when={old}>
            <button type="button" class="btn danger" onClick={remove}>Borrar</button>
            <Show when={old!.freq !== "ONCE"}>
              <button type="button" class="btn" onClick={end} title={ended() ? "Que vuelva a contar desde ya" : "Deja de contar desde el mes que viene; lo de antes queda en el histórico"}>{ended() ? "Volver a dar de alta" : "Dar de baja"}</button>
            </Show>
          </Show>
          <span class="err">{err()}</span>
          <button type="button" class="btn" onClick={close}>Cancelar</button>
          <button type="button" class="btn primary" onClick={save}>Guardar</button>
        </>
      }
    >
      <div class="row2">
        {field("Qué es", <input type="text" value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder="UTE, Spotify, nafta…" />)}
        {field("Día del mes", <input type="text" value={day()} onInput={(e) => setDay(e.currentTarget.value)} placeholder="10, o 18-20" />, "Opcional. Con un rango cuenta el último día")}
      </div>
      <div class="field"><span>Tipo</span><ListPicker kind="categories" value={category()} onChange={setCategory} none="Sin tipo" placeholder="Nuevo tipo" /></div>
      <div class="row3">
        {field("Monto", <input type="text" inputmode="decimal" value={amountTxt()} onInput={(e) => setAmountTxt(e.currentTarget.value)} placeholder="1.500" />, () => {
          const v = amount();
          return v === null ? undefined : `= ${c.money(c.convert(v, cur(), other(cur()), usd()), other(cur()))} al dólar de hoy`;
        })}
        {field("Moneda", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos ($)"], ["USD", "Dólares (US$)"]]} />)}
        <label class="check approx-check">
          <input type="checkbox" checked={approx()} onChange={(e) => setApprox(e.currentTarget.checked)} />
          <span>Es aproximado <small>(se muestra con ~)</small></span>
        </label>
      </div>
      <Show when={priceChanged()}>
        <div class="row2">{field("El monto nuevo rige desde", <MonthPick value={priceFrom()} onChange={setPriceFrom} />, "Los meses de antes quedan con el monto que tenían")}</div>
      </Show>
      <div class="row2">
        {field("Cómo se paga", <Seg value={auto()} onChange={setAuto} options={[["auto", "Automático"], ["manual", "Manual"]]} />, () => (auto() === "auto" ? "Débito o cobro automático: se da por pagado al llegar el día" : "Lo pagás vos: lo marcás como pagado cada mes"))}
      </div>
      <div class="field"><span>Con qué tarjeta o cuenta</span><ListPicker kind="paidWith" value={paidWith()} onChange={setPaidWith} none="Sin definir" placeholder="Tarjeta OCA, PayPal…" /></div>
      {field("Cada cuánto", <Seg value={freq()} onChange={setFreq} options={[["MONTHLY", "Mensual"], ["EVENTUAL", "Eventual (algunos meses)"], ["ONCE", "Una sola vez"]]} />)}
      <Show when={freq() === "MONTHLY"}>
        <label class="check">
          <input type="checkbox" checked={allMonths()} onChange={(e) => setAllMonths(e.currentTarget.checked)} />
          <span>Todos los meses</span>
        </label>
        <Show when={!allMonths()}><MonthChips value={months()} onChange={setMonths} /></Show>
      </Show>
      <Show when={freq() === "EVENTUAL"}>
        {field("En qué meses se paga", <MonthChips value={months()} onChange={setMonths} />, "Una vez al año: elegí un solo mes")}
      </Show>
      <div class="row2">
        <Show when={freq() === "ONCE"} fallback={
          <>
            {field("Desde", <MonthPick value={from()} onChange={setFrom} />, "Desde qué mes cuenta en el histórico")}
            {field("Hasta", <MonthPick value={until()} onChange={setUntil} optional="Sin fin" />)}
          </>
        }>
          {field("Mes", <MonthPick value={from()} onChange={setFrom} />)}
        </Show>
      </div>
      {field("Notas (opcional)", <textarea rows={2} value={note()} onInput={(e) => setNote(e.currentTarget.value)} placeholder="Número de cliente, qué incluye…" />)}
    </Modal>
  );
}

const STATE_LABEL: Record<x.EntryState, string> = {
  paid: "Pagado", auto: "Cobrado automáticamente", due: "Falta pagar", late: "Atrasado", upcoming: "Todavía no se cobró", skipped: "No se pagó este mes",
};

/** Un gasto (o la cuota de un préstamo) en un mes: marcar pagado (con el monto real), que no se pagó, o volver a lo previsto. */
export function ExpenseMonthDialog(props: { id: string; month: string }) {
  const e = atOpen(() => {
    const loan = loanIdOf(props.id);
    if (!loan) return data.expenses?.find((y) => y.id === props.id && !y.deleted);
    const p = plain(data.loans?.find((y) => y.id === loan && !y.deleted));
    return p && asExpense(p, today());
  });
  if (!e) return <Modal title="Gasto">El gasto ya no existe.</Modal>;
  const entry = createMemo(() => x.entryOf(data, e, props.month, today()));
  // Foto al abrir: los campos arrancan con lo marcado (o lo previsto) en ese mes.
  const start = atOpen(() => {
    const s = entry();
    const skipped = s.state === "skipped";
    return { amount: skipped ? s.expected.amount : s.amount, currency: skipped ? s.expected.currency : s.currency, note: s.payment?.note ?? "" };
  });
  const [amountTxt, setAmountTxt] = createSignal(c.amountText(start.amount));
  const [cur, setCur] = createSignal<Currency>(start.currency);
  const [note, setNote] = createSignal(start.note);
  const [err, setErr] = createSignal("");
  const pay = async () => {
    const a = c.parseAmount(amountTxt());
    if (a === null || (a < 0 && start.amount >= 0)) return setErr("El monto no es válido.");
    await setPayment(e.id, props.month, "PAID", a, cur(), note());
    close();
  };
  const skip = async () => {
    await setPayment(e.id, props.month, "SKIPPED", 0, cur(), note());
    close();
  };
  const reset = async () => {
    await clearPayment(e.id, props.month);
    close();
  };
  return (
    <Modal
      title={`${e.name} · ${x.monthLabel(props.month)}`}
      foot={
        <>
          <button type="button" class="btn ghost" onClick={() => open(e.loan ? { type: "loan", id: e.loan.id } : { type: "expense", id: e.id }, { type: "expenseMonth", id: e.id, month: props.month })}>{e.loan ? "Editar el préstamo" : "Editar el gasto"}</button>
          <span class="err">{err()}</span>
          <Show when={entry().payment}><button type="button" class="btn" onClick={reset} title="Borra lo marcado y vuelve al monto previsto">Volver a lo previsto</button></Show>
          <Show when={entry().state !== "skipped"}><button type="button" class="btn" onClick={skip}>No se pagó este mes</button></Show>
          <button type="button" class="btn primary" onClick={pay}>{entry().state === "paid" ? "Guardar" : "Marcar pagado"}</button>
        </>
      }
    >
      <div class="expired-sum exp-sum">
        <div><small>Previsto</small><b class="num">{e.approx || e.loan?.estimated.includes(props.month) ? "~" : ""}{money(entry().expected.amount, entry().expected.currency)}</b></div>
        <div><small>Estado</small><b class={`state-${entry().state}`}>{entry().state === "auto" && !e.auto ? "Ya estaba paga" : STATE_LABEL[entry().state]}</b><Show when={e.loan}><small>{numberIn(e, props.month)}</small></Show></div>
        <div><small>Se paga</small><b>{e.auto ? "Automático" : "Manual"}</b><small>{x.paidWithOf(e)}{e.day ? `, día ${e.day}` : ""}</small></div>
      </div>
      <Show when={entry().payment?.status === "PAID"}>
        <small class="muted">Marcado el {new Date(entry().payment!.at).toLocaleDateString("es-UY", { day: "numeric", month: "long" })}.</small>
      </Show>
      <div class="row2">
        {field("Monto pagado", <input type="text" inputmode="decimal" value={amountTxt()} onInput={(ev) => setAmountTxt(ev.currentTarget.value)} onKeyDown={(ev) => ev.key === "Enter" && pay()} />, "Si vino distinto, poné lo que se pagó de verdad")}
        {field("Moneda", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos ($)"], ["USD", "Dólares (US$)"]]} />)}
      </div>
      {field("Nota (opcional)", <input type="text" value={note()} onInput={(ev) => setNote(ev.currentTarget.value)} />)}
    </Modal>
  );
}
