// Pestaña Documentos: recibos de sueldo, resúmenes de tarjeta, estados de la AFAP y comprobantes. Cada sección
// tiene arriba sus números y su gráfica, y abajo los documentos por año, para abrir cada archivo. Es de solo
// lectura: los carga un programa aparte en las colecciones `documentos`, `documentos_archivos` y `metricas`.
import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import * as c from "./calc";
import * as d from "./documents";
import { Head, ShareList, some, Two } from "./ExpensesPage";
import { MONTHS_SHORT, monthLabel } from "./expenses";
import { Icon, money } from "./Home";
import type { Doc, DocAmount, DocKind } from "./model";
import { documents, expFolded, hidden, metrics, openFile, openingFile, usd } from "./store";

const PATHS = {
  up: "M7.41,15.41L12,10.83l4.59,4.58L18,14l-6,-6 -6,6z",
  down: "M7.41,8.59L12,13.17l4.59,-4.58L18,10l-6,6 -6,-6 1.41,-1.41z",
};
/** El azul de «pesos» que ya usa Gastos: las gráficas de una sola serie van todas con ese. */
const ONE = "#2F7DE1";

const metric = (id: string) => metrics().find((m) => m.id === id && !m.deleted);

const [section, setSection] = createSignal<DocKind>("SALARY");
const [query, setQuery] = createSignal("");
const free = (s: string) => (hidden() ? d.maskNumbers(s) : s);
/** Desde una barra de la gráfica: buscar sus documentos y bajar hasta la lista. */
const showDocs = (q: string) => {
  setQuery(q);
  setTimeout(() => document.querySelector(".doc-list")?.scrollIntoView({ block: "start", behavior: "smooth" }));
};
const pct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toLocaleString("es-UY", { maximumFractionDigits: 1 })} %`;

// ---- Barras: una por período, con una o más partes apiladas.

interface Bar { key: string; label: string; name: string; parts: { name: string; color: string; value: number }[]; total: number; note?: string; query: string }

function Bars(props: { bars: Bar[]; label: string }) {
  const [hover, setHover] = createSignal<number | null>(null);
  const max = () => Math.max(1, ...props.bars.map((b) => b.total));
  return (
    <div class="bars" role="group" aria-label={props.label} style={{ "grid-template-columns": `repeat(${props.bars.length}, minmax(0, 1fr))` }} onMouseLeave={() => setHover(null)}>
      <For each={props.bars} keyed={(b) => b.key}>
        {(b, i) => (
          <button type="button" class="bar-col" aria-label={`${b().name}: ${money(b().total, "UYU")}. Ver sus documentos`} onMouseEnter={() => setHover(i())} onFocus={() => setHover(i())} onBlur={() => setHover(null)} onClick={() => showDocs(b().query)}>
            <span class="bar-stack thin-bar" style={{ height: `${(Math.max(0, b().total) / max()) * 100}%` }}>
              <Show when={i() === props.bars.length - 1 && b().total > 0}><b class="bar-value num">{money(b().total, "UYU")}</b></Show>
              <For each={b().parts.filter((p) => p.value > 0)} keyed={(p) => p.name}>{(p) => <i style={{ "flex-grow": p().value, background: p().color }} />}</For>
            </span>
            <small class="bar-label">{b().label}</small>
          </button>
        )}
      </For>
      <Show when={hover() !== null && props.bars[hover()!]}>
        {(b) => (
          <div class="chart-tip" style={{ left: `${Math.min(92, Math.max(8, ((hover()! + 0.5) / props.bars.length) * 100))}%` }}>
            <b class="num">{money(b().total, "UYU")}</b>
            <span>{b().name}</span>
            <Show when={b().parts.length > 1}>
              <For each={b().parts} keyed={(p) => p.name}>{(p) => <span class="tip-row"><i style={{ background: p().color }} /><b class="num">{money(p().value, "UYU")}</b> {p().name}</span>}</For>
            </Show>
            <Show when={b().note}><span class="muted">{b().note}</span></Show>
          </div>
        )}
      </Show>
    </div>
  );
}

function Hero(props: { label: string; value: number; children: JSX.Element }) {
  return (
    <section class="hero">
      <div class="hero-total">
        <span class="hero-label">{props.label}</span>
        <b class="hero-figure num">{money(props.value, "UYU")}</b>
        <span class="hero-usd num">{money(c.convert(props.value, "UYU", "USD", usd()), "USD")} al dólar de hoy</span>
      </div>
      <dl class="hero-facts">{props.children}</dl>
    </section>
  );
}

// ---- Sueldo.

function Salary() {
  const rows = createMemo(() => d.salaryRows(metric("sueldo")?.years ?? []));
  const last = createMemo(() => d.lastSalary(documents()));
  const of = (label: string) => last()?.amounts.find((a) => a.label === label)?.value ?? 0;
  const lastYear = () => rows()[rows().length - 1];
  const bars = () => rows().map((y): Bar => ({ key: String(y.year), label: String(y.year), name: `${y.year}${y.stage ? `, ${y.stage}` : ""}`, parts: [{ name: "Cobrado", color: ONE, value: y.net }], total: y.net, note: `${money(y.avg, "UYU")} por mes (${y.months} meses)`, query: String(y.year) }));
  return (
    <>
      <Show when={last()}>
        <Hero label={`Último sueldo, ${monthLabel(last()!.month)}: lo que se cobró`} value={last()!.amounts[0]?.value ?? 0}>
          <dt>Nominal</dt><dd class="num">{money(of("Nominal"), "UYU")}</dd>
          <dt>Descuentos</dt><dd class="num">{money(of("Descuentos"), "UYU")}</dd>
          <Show when={lastYear()}>
            <dt>Cobrado en {lastYear().year}</dt><dd class="num">{money(lastYear().net, "UYU")}</dd>
            <dt>Promedio por mes en {lastYear().year}</dt><dd class="num" title="Con aguinaldos, bonos y devoluciones">{money(lastYear().avg, "UYU")}</dd>
          </Show>
        </Hero>
      </Show>
      <Show when={rows().length}>
        <section class="ledger">
          <Head title="Cobrado por año" fold="doc:salary" note="líquido, con aguinaldos, bonos y devoluciones" />
          <Show when={!expFolded("doc:salary")}>
            <div class="chart"><Bars bars={bars()} label="Cobrado por año" /></div>
            <div class="hist-table doc-table" role="table">
              <div class="hist-tr hist-th doc-tr5" role="row"><span>Año</span><span>Meses</span><span>Cobrado</span><span>Promedio por mes</span><span>Cambio del promedio</span></div>
              <For each={[...rows()].reverse()} keyed={(y) => y.year}>
                {(y) => (
                  <div class="hist-tr doc-tr5" role="row">
                    <span>{y().year}<Show when={y().stage}> <small class="muted">{y().stage}</small></Show></span>
                    <span class="num">{y().months}</span>
                    <b class="num">{money(y().net, "UYU")}</b>
                    <span class="num">{money(y().avg, "UYU")}</span>
                    <span class="num">{y().change === null ? "—" : pct(y().change!)}</span>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </section>
      </Show>
    </>
  );
}

// ---- Tarjetas.

function Cards() {
  const months = createMemo(() => metric("tarjetas")?.months ?? []);
  const balances = () => metric("tarjetas")?.balances ?? [];
  const years = createMemo(() => [...new Set(months().map((m) => m.month.slice(0, 4)))]);
  const [picked, setPicked] = createSignal<string | null>(null);
  const year = () => picked() ?? years()[years().length - 1];
  const shown = createMemo(() => months().filter((m) => m.month.startsWith(year())));
  const last = () => months()[months().length - 1];
  const order = createMemo(() => d.cardOrder(months(), usd()));
  const color = (name: string) => { const i = order().indexOf(name); return i >= 0 && i < 7 ? `var(--cat-${i})` : "var(--dim)"; };
  const total = () => shown().reduce((s, m) => s + d.monthTotal(m, usd()), 0);
  const top = () => [...shown()].sort((a, b) => d.monthTotal(b, usd()) - d.monthTotal(a, usd()))[0];
  const financial = () => shown().reduce((s, m) => s + d.inPesos(m.financial, usd()), 0);
  const inYear = () => order().filter((n) => shown().some((m) => m.cards.some((x) => x.name === n)));
  const bars = () => shown().map((m): Bar => ({
    key: m.month, label: MONTHS_SHORT[Number(m.month.slice(5)) - 1], name: monthLabel(m.month), total: d.monthTotal(m, usd()),
    parts: inYear().flatMap((n) => m.cards.filter((x) => x.name === n).map((x) => ({ name: n, color: color(n), value: d.inPesos(x, usd()) }))),
    note: m.missing.length ? `Falta el resumen de ${m.missing.join(" y ")}` : undefined, query: monthLabel(m.month),
  }));
  // Cuánto se pagó de cada resumen y cuánto quedó. «Verde» junta sus dos tarjetas, igual que la gráfica de gastos.
  const debt = createMemo(() => d.debtByMonth((metric("tarjetas")?.statements ?? []).filter((s) => s.month.startsWith(year()))));
  const owner = (card: string) => order().find((n) => card.startsWith(n)) ?? card;
  const owed = (r: d.DebtRow, n: string) => r.list.filter((s) => owner(s.card) === n).reduce((t, s) => t + (s.left ? d.inPesos(s.left, usd()) : 0), 0);
  const debtors = () => order().filter((n) => debt().some((r) => owed(r, n) > 0));
  const debtBars = () => debt().map((r): Bar => ({
    key: r.month, label: MONTHS_SHORT[Number(r.month.slice(5)) - 1], name: `Quedó sin pagar del resumen de ${monthLabel(r.month)}`, total: r.left ? d.inPesos(r.left, usd()) : 0,
    parts: debtors().map((n) => ({ name: n, color: color(n), value: owed(r, n) })),
    note: r.unknown.length ? `No se sabe cuánto se pagó de ${r.unknown.join(" y ")}` : undefined, query: monthLabel(r.month),
  }));
  const sumDebt = (k: "paid" | "interest") => debt().reduce((s, r) => s + (r[k] ? d.inPesos(r[k]!, usd()) : 0), 0);
  const bad = () => debt().flatMap((r) => r.bad);
  const full = () => debt().flatMap((r) => r.list).filter((s) => s.status === "FULL" || s.status === "ZERO").length;
  const known = () => debt().flatMap((r) => r.list).filter((s) => s.paid).length;
  return (
    <Show when={months().length}>
      <Hero label={`Gastos con tarjeta en ${monthLabel(last().month)}${last().missing.length ? ` (falta el resumen de ${last().missing.join(" y ")})` : ""}`} value={d.monthTotal(last(), usd())}>
        <For each={balances()} keyed={(b) => b.name}>
          {(b) => (
            <>
              <dt>{b().name}, a pagar en el resumen de {MONTHS_SHORT[Number(b().month.slice(5)) - 1]}{b().due ? ` (vence ${d.shortDate(b().due!)})` : ""}</dt>
              <dd class="num">{money(b().uyu, "UYU")}<Show when={b().usd}> + {money(b().usd, "USD")}</Show></dd>
            </>
          )}
        </For>
      </Hero>
      <section class="ledger">
        <Head title={`Gastos con tarjeta en ${year()}`} fold="doc:cards" note="sin contar los pagos; los dólares, pasados a pesos al dólar de hoy">
          <div class={["seg filter-seg", { hide: expFolded("doc:cards") }]}>
            <For each={years()}>{(y) => <button type="button" class={{ on: year() === y }} onClick={() => setPicked(y)}>{y}</button>}</For>
          </div>
        </Head>
        <Show when={!expFolded("doc:cards")}>
          <div class="stats">
            <div><small>Total del año</small><b class="num">{money(total(), "UYU")}</b></div>
            <div><small>Promedio por mes</small><b class="num">{money(total() / Math.max(1, shown().length), "UYU")}</b></div>
            <div><small>Mes con más gasto</small><b class="num">{money(top() ? d.monthTotal(top(), usd()) : 0, "UYU")}</b><small>{top() ? monthLabel(top().month) : ""}</small></div>
            <div><small>Intereses y comisiones</small><b class="num">{money(financial(), "UYU")}</b><small>{total() > 0 ? `${Math.round((financial() / total()) * 100)} % del total` : ""}</small></div>
          </div>
          <div class="chart">
            <div class="chart-legend"><For each={inYear()}>{(n) => <span><i style={{ background: color(n) }} />{n}</span>}</For></div>
            <Bars bars={bars()} label={`Gastos con tarjeta por mes en ${year()}`} />
          </div>
          <Show when={d.missingLabel(shown())}><p class="doc-missing">Faltan resúmenes, así que esos meses dan menos de lo real: {d.missingLabel(shown())}.</p></Show>
          <div class="shares">
            <ShareList title="Por tipo de gasto" noCount items={d.cardShares(shown(), "categories", usd())} />
            <ShareList title="Por tarjeta" noCount items={d.cardShares(shown(), "cards", usd())} color={color} />
          </div>
        </Show>
      </section>
      <Show when={debt().length}>
        <section class="ledger">
          <Head title={`Pagos y deuda en ${year()}`} fold="doc:debt" note="cuánto pagaste de cada resumen y cuánto quedó" />
          <Show when={!expFolded("doc:debt")}>
            <div class="stats">
              <div><small>Pagado a las tarjetas</small><b class="num">{money(sumDebt("paid"), "UYU")}</b></div>
              <div><small>Intereses por no pagar todo</small><b class="num">{money(sumDebt("interest"), "UYU")}</b></div>
              <div><small>Resúmenes pagados enteros</small><b class="num">{full()} de {known()}</b></div>
              <div><small>Tarde o menos del mínimo</small><b class="num">{bad().length}</b><small>{bad().map((s) => `${s.card} (${MONTHS_SHORT[Number(s.month.slice(5)) - 1]})`).join(", ")}</small></div>
            </div>
            <Show when={debtors().length}>
              <div class="chart">
                <div class="chart-legend"><span class="muted">Lo que quedó sin pagar de cada mes</span><For each={debtors()}>{(n) => <span><i style={{ background: color(n) }} />{n}</span>}</For></div>
                <Bars bars={debtBars()} label={`Lo que quedó sin pagar por mes en ${year()}`} />
              </div>
            </Show>
            <div class="hist-table doc-table" role="table">
              <div class="hist-tr hist-th doc-tr5" role="row"><span>Resumen</span><span>Total</span><span>Pagaste</span><span>Quedó sin pagar</span><span>Interés</span></div>
              <For each={[...debt()].reverse()} keyed={(r) => r.month}>
                {(r) => (
                  <div class="hist-tr doc-tr5" role="row">
                    <span><span class="hist-month">{monthLabel(r().month)}</span><Show when={r().unknown.length}> <small class="muted">sin contar pagos de {r().unknown.join(" y ")}</small></Show></span>
                    <Two v={r().total} /><Two v={r().paid} /><Two v={r().left} class={some(r().left) ? "down" : ""} /><Two v={r().interest} />
                  </div>
                )}
              </For>
            </div>
          </Show>
        </section>
      </Show>
    </Show>
  );
}

// ---- AFAP.

function Afap() {
  const points = createMemo(() => [...(metric("afap")?.points ?? [])].sort((a, b) => a.date.localeCompare(b.date)));
  const last = () => points()[points().length - 1];
  const t = createMemo(() => d.afapTotals(points()));
  const label = (iso: string) => `${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(2, 4)}`;
  const bars = () => points().map((p): Bar => ({ key: p.date, label: label(p.date), name: `Saldo al ${d.longDate(p.date)}`, parts: [{ name: "Saldo", color: ONE, value: p.balance }], total: p.balance, query: monthLabel(p.date.slice(0, 7)) }));
  return (
    <Show when={points().length}>
      <Hero label={`Saldo en la AFAP al ${d.longDate(last().date)}`} value={last().balance}>
        <dt>Aportado desde {monthLabel(points()[0].date.slice(0, 7))}</dt><dd class="num">{money(t().contributed, "UYU")}</dd>
        <dt>Rentabilidad</dt><dd class="num up">{money(t().gain, "UYU")}</dd>
        <dt>Comisiones y seguro</dt><dd class="num">{money(t().fees, "UYU")}</dd>
      </Hero>
      <section class="ledger">
        <Head title="Saldo por semestre" fold="doc:afap" note="en pesos de cada momento" />
        <Show when={!expFolded("doc:afap")}>
          <div class="chart"><Bars bars={bars()} label="Saldo de la AFAP por semestre" /></div>
          <div class="hist-table doc-table" role="table">
            <div class="hist-tr hist-th doc-tr5" role="row"><span>Semestre hasta</span><span>Aportes</span><span>Rentabilidad</span><span>Comisiones y seguro</span><span>Saldo</span></div>
            <For each={[...points()].reverse()} keyed={(p) => p.date}>
              {(p) => (
                <div class="hist-tr doc-tr5" role="row">
                  <span class="hist-month">{monthLabel(p().date.slice(0, 7))}</span>
                  <span class="num">{money(p().contributed, "UYU")}</span>
                  <span class="num">{money(p().gain, "UYU")}</span>
                  <span class="num">{money(p().fees, "UYU")}</span>
                  <b class="num">{money(p().balance, "UYU")}</b>
                </div>
              )}
            </For>
          </div>
        </Show>
      </section>
    </Show>
  );
}

// ---- La lista de documentos.

const DATE_WORD: Record<DocKind, string> = { SALARY: "cobrado el", CARD: "vence el", AFAP: "al", RECEIPT: "del" };

function DocRow(props: { doc: Doc }) {
  const groups = () => d.amountGroups(props.doc);
  const sum = (g: { amounts: DocAmount[] }) => g.amounts.map((a) => money(a.value, a.currency)).join(" + ");
  /** En Tarjetas todos se llaman igual: el título es la tarjeta. */
  const names = () => (props.doc.kind === "CARD" ? [props.doc.entity, props.doc.title] : [free(props.doc.title), props.doc.entity]);
  return (
    <div class="doc-row">
      <span class="exp-day">{MONTHS_SHORT[Number(props.doc.month.slice(5)) - 1]}</span>
      <span class="exp-name">
        <b title={names()[0]}>{names()[0]}</b>
        <small>{names()[1]}<Show when={props.doc.date}>, {DATE_WORD[props.doc.kind]} {d.shortDate(props.doc.date!)}</Show></small>
        <Show when={props.doc.note}><small class="doc-note" title={free(props.doc.note)}>{free(props.doc.note)}</small></Show>
      </span>
      <span class="exp-amount">
        <Show when={groups().length}>
          <small>{groups()[0].label}</small>
          <b class="num">{sum(groups()[0])}</b>
        </Show>
        <Show when={groups().length > 1}><small class="num">{groups().slice(1).map((g) => `${g.label} ${sum(g)}`).join(", ")}</small></Show>
      </span>
      <span class="doc-files">
        <For each={props.doc.files} keyed={(f) => f.id}>
          {(f, i) => (
            <button type="button" class="btn tiny" title={`Abrir ${free(f().name)}`} aria-label={`Abrir ${d.fileLabel(props.doc.files, i())} de ${names().join(", ")}, ${monthLabel(props.doc.month)}`} disabled={openingFile() === f().id} onClick={() => openFile(f().id)}>
              {openingFile() === f().id ? "Abriendo…" : `Abrir ${d.fileLabel(props.doc.files, i())}`}
            </button>
          )}
        </For>
      </span>
    </div>
  );
}

function DocList() {
  const found = createMemo(() => d.findDocs(documents(), section(), query()));
  const groups = createMemo(() => d.byYear(found()));
  /** Años que se tocaron: sin tocar, está abierto solo el más nuevo (o todos, si se busca algo). */
  const [touched, setTouched] = createSignal<Record<string, boolean>>({});
  const id = (year: string) => `${section()}:${query() ? "q" : ""}:${year}`;
  const isOpen = (year: string) => touched()[id(year)] ?? (!!query() || year === groups()[0]?.year);
  return (
    <section class="ledger doc-list">
      <Head title="Documentos" note={query() ? `${found().length} con esa búsqueda` : `${found().length} en total`}>
        <span class="doc-search">
          <input type="text" placeholder="Buscar por mes, lugar o monto" aria-label="Buscar documentos" value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
          <Show when={query()}><button type="button" class="btn tiny" onClick={() => setQuery("")}>Borrar</button></Show>
        </span>
      </Head>
      <For each={groups()} keyed={(g) => g.year} fallback={<p class="ledger-empty">{query() ? "Ningún documento tiene eso." : "Todavía no hay documentos de este tipo."}</p>}>
        {(g) => (
          <div class="exp-group">
            <button type="button" class="exp-group-head" aria-expanded={isOpen(g().year) ? "true" : "false"} onClick={() => setTouched((t) => ({ ...t, [id(g().year)]: !isOpen(g().year) }))}>
              <Icon d={isOpen(g().year) ? PATHS.up : PATHS.down} size={18} /><b>{g().year}</b><span class="muted">{g().docs.length}</span>
            </button>
            <Show when={isOpen(g().year)}><div class="rows"><For each={g().docs} keyed={(x) => x.id}>{(x) => <DocRow doc={x()} />}</For></div></Show>
          </div>
        )}
      </For>
    </section>
  );
}

export function Documents() {
  const count = (k: DocKind) => documents().filter((x) => x.kind === k && !x.deleted).length;
  return (
    <div class="home modern documents">
      <div class="seg doc-sections">
        <For each={d.SECTIONS}>
          {([k, name]) => <button type="button" class={{ on: section() === k }} aria-pressed={section() === k ? "true" : "false"} onClick={() => { setSection(k); setQuery(""); document.querySelector(".main")?.scrollTo({ top: 0 }); }}>{name} <span class="doc-count">{count(k)}</span></button>}
        </For>
      </div>
      <Switch>
        <Match when={section() === "SALARY"}><Salary /></Match>
        <Match when={section() === "CARD"}><Cards /></Match>
        <Match when={section() === "AFAP"}><Afap /></Match>
      </Switch>
      <DocList />
    </div>
  );
}
