// Crear o editar un préstamo. Abajo se ve cómo queda (cuota, cuántas van, intereses) mientras se escribe.
import { createMemo, createSignal, For, Show } from "solid-js";
import { dateLabel, number, parseAmount } from "./calc";
import { field, Modal, Seg } from "./Dialogs";
import { ListPicker, MonthPick } from "./ExpenseDialogs";
import { addMonths, fromCards, isMonth, monthLabel, monthOf } from "./expenses";
import * as l from "./loans";
import { loanMoney } from "./LoansPage";
import type { Loan, LoanCurrency } from "./model";
import { BANKS } from "./model";
import { data, deleteLoan, saveLoan, today, usd } from "./store";
import { atOpen, close, open, plain } from "./ui";

const cents = (v: number) => Math.round(v * 100) / 100;

export function LoanDialog(props: { id: string | null }) {
  const { old, now, payments, expenses } = atOpen(() => ({
    old: plain(props.id ? data.loans?.find((p) => p.id === props.id && !p.deleted) : undefined),
    now: today(),
    payments: plain(data.payments) ?? [],
    // Los que se pueden reemplazar: gastos fijos cargados a mano.
    expenses: (plain(data.expenses) ?? []).filter((e) => !e.deleted && e.freq === "MONTHLY" && !fromCards(e)).map((e) => ({ id: e.id, name: e.name })),
  }));
  const month = monthOf(now);
  const [purpose, setPurpose] = createSignal(old?.purpose ?? "");
  const [bank, setBank] = createSignal(old?.bank ?? "");
  const [cur, setCur] = createSignal<LoanCurrency>(old?.currency ?? "UYU");
  const [quotaTxt, setQuotaTxt] = createSignal(old ? number(old.installment) : "");
  const [countTxt, setCountTxt] = createSignal(old ? String(old.count) : "");
  const [totalTxt, setTotalTxt] = createSignal(old && old.principal !== null ? number(old.principal) : "");
  /** En qué moneda se escribe el total: en un préstamo en UI también se puede poner en pesos. */
  const [totalCur, setTotalCur] = createSignal<"UI" | "UYU">("UI");
  const [taken, setTaken] = createSignal(old?.taken || month);
  const [first, setFirst] = createSignal(old?.first || addMonths(month, 1));
  const [dayTxt, setDayTxt] = createSignal(old ? String(old.day) : "");
  const [auto, setAuto] = createSignal<"auto" | "manual">(old && !old.auto ? "manual" : "auto");
  /** Vacío = las que ya vencieron. */
  const [paidTxt, setPaidTxt] = createSignal(old && !old.auto ? String(old.alreadyPaid) : "");
  const [paidWith, setPaidWith] = createSignal(old?.paidWith ?? "");
  const [yearlyTxt, setYearlyTxt] = createSignal(old?.uiYearly == null ? "" : number(old.uiYearly));
  const [replaces, setReplaces] = createSignal(old?.replaces ?? "");
  const [note, setNote] = createSignal(old?.note ?? "");
  const [err, setErr] = createSignal("");

  const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : null);
  const count = () => int(countTxt());
  const day = () => int(dayTxt());
  const quota = () => parseAmount(quotaTxt());
  const principal = () => {
    const v = totalTxt().trim() ? parseAmount(totalTxt()) : null;
    return v === null ? null : cents(cur() === "UI" ? l.toLoanCurrency(v, totalCur(), "UI", taken()) : v);
  };
  const elapsed = () => (count() && day() && isMonth(first()) ? l.elapsed(first(), count()!, day()!, now) : 0);

  /** El préstamo como quedaría, o qué falta. */
  const draft = createMemo((): Loan | string => {
    const [q, n, d, p] = [quota(), count(), day(), principal()];
    if (!purpose().trim() && !bank().trim()) return "Poné para qué fue o de qué banco es.";
    if (q === null || q <= 0) return "Poné cuánto es cada cuota.";
    if (n === null || n < 1 || n > 600) return "Poné cuántas cuotas son.";
    if (d === null || d < 1 || d > 31) return "Poné qué día del mes vence.";
    if (!isMonth(taken()) || !isMonth(first())) return "Elegí los meses.";
    if (taken() > first()) return "La primera cuota no puede ser antes de pedirlo.";
    if (totalTxt().trim() && (p === null || p <= 0)) return "El total pedido no es válido.";
    const yearly = yearlyTxt().trim() ? parseAmount(yearlyTxt()) : null;
    if (yearlyTxt().trim() && (yearly === null || yearly < -50 || yearly > 200)) return "Cuánto sube la UI tiene que ser un porcentaje.";
    const paid = auto() === "auto" ? 0 : paidTxt().trim() ? int(paidTxt()) : elapsed();
    if (paid === null || paid > n) return "Las cuotas ya pagas no pueden ser más que el total.";
    return {
      ...(old ?? { id: "nuevo", createdAt: 0, updatedAt: 0, deleted: false }),
      purpose: purpose().trim(), bank: bank().trim(), currency: cur(), taken: taken(), first: first(), count: n, installment: q, principal: p, day: d,
      auto: auto() === "auto", paidWith: paidWith().trim(), alreadyPaid: paid, uiYearly: cur() === "UI" ? yearly : null, replaces: replaces() || null, note: note().trim(),
    } as Loan;
  });
  const result = createMemo(() => {
    const p = draft();
    return typeof p === "string" ? null : { p, s: l.summary({ accounts: [], movements: [], goals: [], settings: [], payments }, p, now, usd()) };
  });

  const save = async () => {
    const p = draft();
    if (typeof p === "string") return setErr(p);
    const { id: _id, createdAt: _c, updatedAt: _u, deleted: _d, ...form } = p;
    await saveLoan(props.id, form);
    close();
  };
  const remove = () => open({ type: "confirm", text: `¿Borrar el préstamo «${old!.purpose || old!.bank}» y lo marcado en sus cuotas? Sus cuotas dejan de contar en Gastos, también las de meses pasados.`, ok: "Borrar préstamo", run: () => deleteLoan(old!.id) });
  const text = (get: () => string, set: (v: string) => void, placeholder = "", numeric = false) =>
    <input type="text" inputmode={numeric ? "decimal" : undefined} value={get()} placeholder={placeholder} onInput={(e) => set(e.currentTarget.value)} />;

  return (
    <Modal
      title={old ? "Editar préstamo" : "Nuevo préstamo"}
      wide
      foot={
        <>
          <Show when={old}><button type="button" class="btn danger" onClick={remove}>Borrar</button></Show>
          <span class="err">{err()}</span>
          <button type="button" class="btn" onClick={close}>Cancelar</button>
          <button type="button" class="btn primary" onClick={save}>Guardar</button>
        </>
      }
    >
      <div class="row2">
        {field("Para qué fue", text(purpose, setPurpose, "Auto, casa, viaje…"))}
        {field("Banco", text(bank, setBank, "BROU, Itaú, …"))}
      </div>
      <div class="chips"><For each={BANKS.slice(0, 9)}>{(b) => <button type="button" class={["chip", { on: bank() === b }]} onClick={() => setBank(b)}>{b}</button>}</For></div>
      {field("Moneda del préstamo", <Seg value={cur()} onChange={setCur} options={[["UYU", "Pesos ($)"], ["USD", "Dólares (US$)"], ["UI", "Unidades Indexadas (UI)"]]} />)}
      <div class="row3">
        {field(cur() === "UI" ? "Cada cuota, en UI" : cur() === "USD" ? "Cada cuota, en dólares" : "Cada cuota, en pesos", text(quotaTxt, setQuotaTxt, "1.500", true))}
        {field("Cuántas cuotas son", text(countTxt, setCountTxt, "36", true))}
        {field("Día del mes que vence", text(dayTxt, setDayTxt, "10", true), "Si el mes no llega a ese día, vence el último")}
      </div>
      <div class="row2">
        {field("En qué mes lo pediste", <MonthPick value={taken()} onChange={setTaken} />)}
        {field("Mes de la primera cuota", <MonthPick value={first()} onChange={setFirst} />)}
      </div>
      <div class="row2">
        {field("Total pedido", text(totalTxt, setTotalTxt, "Si no lo sabés, dejalo vacío", true), () => {
          if (cur() !== "UI" || principal() === null || !isMonth(taken())) return "Con esto se calculan los intereses";
          return totalCur() === "UYU" ? `= ${number(principal()!)} UI, con la UI de ${monthLabel(taken())}` : `= $ ${number(principal()! * l.uiAt(`${taken()}-15`).value)} de ${monthLabel(taken())}`;
        })}
        <Show when={cur() === "UI"}>{field("Ese total está", <Seg value={totalCur()} onChange={setTotalCur} options={[["UI", "En UI"], ["UYU", "En pesos"]]} />)}</Show>
      </div>
      <div class="row2">
        {field("Cómo se paga", <Seg value={auto()} onChange={setAuto} options={[["auto", "Automático"], ["manual", "Manual"]]} />, () => (auto() === "auto" ? "Débito automático: se da por paga al llegar el día" : "La pagás vos: marcás cada cuota cuando la pagás"))}
        <Show when={auto() === "manual"}>{field("Cuántas ya pagaste", text(paidTxt, setPaidTxt, String(elapsed()), true), () => `Vacío = las que ya vencieron (${elapsed()})`)}</Show>
      </div>
      <div class="field"><span>Con qué tarjeta o cuenta</span><ListPicker kind="paidWith" value={paidWith()} onChange={setPaidWith} none="La del banco" placeholder="Cuenta de Itaú…" /></div>
      <div class="row2">
        <Show when={expenses.length}>
          {field("¿Ya lo tenías cargado como gasto fijo?", (
            <select value={replaces()} onChange={(e) => setReplaces(e.currentTarget.value)}>
              <option value="">No</option>
              <For each={expenses}>{(e) => <option value={e.id}>{e.name}</option>}</For>
            </select>
          ), "Ese gasto deja de contar en los meses del préstamo, para no sumarlo dos veces. No se borra")}
        </Show>
        <Show when={cur() === "UI"}>{field("Cuánto va a subir la UI por año, en %", text(yearlyTxt, setYearlyTxt, number(l.uiYearly()), true), `Solo para lo que todavía no se publicó. Vacío = lo de los últimos 12 meses (${number(l.uiYearly())} %)`)}</Show>
      </div>
      {field("Notas (opcional)", <textarea rows={2} value={note()} onInput={(e) => setNote(e.currentTarget.value)} placeholder="Número de préstamo, contacto del banco…" />)}
      <Show when={result()}>
        {(r) => (
          <div class="loan-preview" aria-live="polite">
            <Show when={r().s.next} fallback={<span>Ya está terminado: la última cuota fue en {monthLabel(r().s.last)}.</span>}>
              {(n) => <span>Cuota de {monthLabel(n().month)}: <b class="num">{r().p.currency === "UYU" ? "" : `${loanMoney(r().p.installment, r().p.currency)} = `}{n().estimated ? "~ " : ""}$ {number(n().pesos)}</b>, vence el {dateLabel(n().date)}.</span>}
            </Show>
            <span>Pagas {r().s.paid} de {r().p.count}<Show when={r().s.left}>, la última en {monthLabel(r().s.last)}</Show>.</span>
            <Show when={r().s.interest !== null}>
              <Show when={r().s.interest! >= 0} fallback={<span class="down">Las cuotas suman menos que lo que pediste: revisá los números.</span>}>
                <span>Intereses: <b class="num">{loanMoney(r().s.interest!, r().p.currency)}</b> ({number((r().s.interest! / r().p.principal!) * 100)} % de lo que pediste).</span>
              </Show>
            </Show>
          </div>
        )}
      </Show>
    </Modal>
  );
}
