import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { createSignal, For, onSettled, Show } from "solid-js";
import * as c from "./calc";
import { classicHome, config, data, rate, saveGoalSplit, saveSavingsStart, status, syncNow, toast, today, toggleClassicHome, usd } from "./store";
import type { GoalSplit } from "./model";
import { applyTheme, PALETTES, savedTheme, varsOf } from "./themes";
import { syncLabel } from "./TitleBar";

interface DbConfig { uri: string | null; masked: string | null; source: "app" | "dashboard" | "none"; db: string }
interface Probe { ok: boolean; ms: number | null; error: string | null }

const SOURCE: Record<DbConfig["source"], string> = {
  app: "guardada en esta app",
  dashboard: "la del System Dashboard (financesMongoUri)",
  none: "ninguna: escribila abajo",
};

const SPLITS: { key: GoalSplit; label: string; help: string }[] = [
  { key: "NONE", label: "Sin reparto", help: "Cada meta sin % cuenta el saldo entero (de su cuenta o de todas), como antes." },
  { key: "SEQUENTIAL", label: "Secuencial", help: "El saldo llena la meta #1 hasta su objetivo y lo que sobra pasa a la #2, y así. El orden es el de la lista (se cambia arrastrando)." },
  { key: "PERCENT", label: "Por %", help: "Cada meta recibe el % que le pongas. Las que no tienen % se reparten en partes iguales lo que falta para llegar a 100." },
];

/** Reparto del saldo disponible (después del fondo de emergencia) entre las metas. Viaja con los datos. */
function GoalSplitBlock() {
  const mode = () => config().goalSplit ?? "NONE";
  const sum = () => c.assignedPercent(data.goals);
  return (
    <section class="card settings-block">
      <h3>Reparto entre metas</h3>
      <div class="seg" role="radiogroup" aria-label="Reparto entre metas">
        <For each={SPLITS}>
          {(s) => (
            <button type="button" role="radio" aria-checked={mode() === s.key ? "true" : "false"} class={{ on: mode() === s.key }}
              onClick={() => mode() !== s.key && saveGoalSplit(s.key).catch((e) => toast(String(e)))}>{s.label}</button>
          )}
        </For>
      </div>
      <small class="muted">{SPLITS.find((s) => s.key === mode())?.help} Se aplica al saldo que queda después del fondo de emergencia y viaja con los datos (también en el celular).</small>
      <Show when={mode() === "PERCENT" && sum() > 100.0001}><small class="down">Los % de las metas suman {c.number(sum())} %: pasan de 100.</small></Show>
    </section>
  );
}

/** Desde cuándo se ahorra: se elige una fecha y se guarda al toque (viaja con los datos, también al celular). */
function SavingsStart() {
  const start = () => config().savingsStart ?? "";
  const save = async (v: string, input?: HTMLInputElement) => {
    // Si no se guardó (fecha futura), el campo no vuelve solo a la guardada (la señal no cambió): se la devolvemos a mano.
    if (!(await saveSavingsStart(v || null)) && input) input.value = start();
  };
  return (
    <section class="card settings-block">
      <h3>Ahorro</h3>
      <div class="row start-row">
        <label class="row" for="savings-start">Ahorrando desde</label>
        <input id="savings-start" type="date" class="num" value={start()} max={today()} onChange={(e) => void save(e.currentTarget.value, e.currentTarget)} />
        <Show when={start()}>
          <button type="button" class="btn" onClick={() => void save("")}>Quitar</button>
        </Show>
      </div>
      <small class="muted">
        La fecha en que empezaste a ahorrar. El inicio muestra cuánto tiempo pasó y el promedio ahorrado por mes. Viaja con los datos, así que también la ve el celular.
      </small>
    </section>
  );
}

function Connection() {
  const [cfg, setCfg] = createSignal<DbConfig | null>(null);
  const [uri, setUri] = createSignal("");
  const [show, setShow] = createSignal(false);
  const [busy, setBusy] = createSignal<"" | "test" | "save">("");
  const [result, setResult] = createSignal<Probe | null>(null);
  const load = async () => {
    const d = await invoke<DbConfig>("db_config");
    setCfg(d);
    setUri(d.uri ?? "");
  };
  onSettled(() => void load());
  const edited = () => uri().trim() !== (cfg()?.uri ?? "");
  const test = async () => {
    setBusy("test");
    setResult(null);
    try {
      setResult(await invoke<Probe>("test_connection", { uri: edited() ? uri() : null }));
    } finally {
      setBusy("");
    }
  };
  const save = async (value: string) => {
    setBusy("save");
    setResult(null);
    try {
      const p = await invoke<Probe>("save_uri", { uri: value });
      setResult(p);
      if (p.ok) {
        toast(value.trim() ? "URI guardada: sincronizando" : "Se vuelve a usar la del System Dashboard");
        await load();
        setShow(false);
      }
    } finally {
      setBusy("");
    }
  };
  return (
    <section class="card settings-block">
      <h3>Conexión con la base</h3>
      <p class="muted">
        Base <b>{cfg()?.db ?? "ahorros"}</b> en Mongo, la misma que usa el celular. URI en uso: {SOURCE[cfg()?.source ?? "none"]}.
        Si la URI trae otro nombre de base, igual se usa <b>{cfg()?.db ?? "ahorros"}</b>.
      </p>
      <div class="uri-row">
        <input
          type="text"
          class="num uri"
          spellcheck="false"
          readonly={!show()}
          value={show() ? uri() : c.maskUri(uri())}
          onInput={(e) => setUri(e.currentTarget.value)}
          onFocus={() => !show() && setShow(true)}
          placeholder="mongodb+srv://<usuario>:<contraseña>@<cluster>.mongodb.net/"
          aria-label="URI de Mongo"
        />
        <button type="button" class={["btn eye", { on: show() }]} title={show() ? "Ocultar la contraseña" : "Ver y editar la URI"} onClick={() => setShow(!show())}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M1 8s2.6-5 7-5 7 5 7 5-2.6 5-7 5-7-5-7-5z" />
            <circle cx="8" cy="8" r="2.2" />
            <Show when={show()}><path d="M2 2l12 12" /></Show>
          </svg>
        </button>
      </div>
      <div class="actions">
        <button type="button" class="btn" disabled={!!busy()} onClick={test}>{busy() === "test" ? "Probando…" : "Probar conexión"}</button>
        <button type="button" class="btn primary" disabled={!!busy() || !uri().trim()} onClick={() => save(uri())}>{busy() === "save" ? "Conectando…" : "Guardar y conectar"}</button>
        <Show when={cfg()?.source === "app"}>
          <button type="button" class="btn ghost" disabled={!!busy()} onClick={() => save("")}>Usar la del System Dashboard</button>
        </Show>
      </div>
      <Show when={result()}>
        {(r) => (
          <p class={["probe", { ok: r().ok, bad: !r().ok }]}>
            {r().ok ? (r().ms !== null ? `Conexión OK · ${r().ms} ms` : "Listo") : `No conecta: ${r().error}`}
          </p>
        )}
      </Show>
      <div class="sync-row">
        <span class={`sync ${status().state}`}><i />{syncLabel()}</span>
        <button type="button" class="btn" onClick={() => syncNow()}>Sincronizar ahora</button>
      </div>
      <small class="muted">«Probar conexión» también revisa que la URI tenga usuario y contraseña. Se sincroniza al abrir, 1,5 s después de cada cambio, cada 2 minutos y al cerrar. Los datos se guardan primero en esta PC, así que funciona sin conexión.</small>
    </section>
  );
}

export function Settings() {
  const [theme, setTheme] = createSignal(savedTheme());
  const [version, setVersion] = createSignal("");
  onSettled(() => void getVersion().then(setVersion).catch(() => setVersion("")));
  const pick = (id: string) => {
    setTheme(id);
    applyTheme(id);
  };
  return (
    <div class="settings">
      <SavingsStart />
      <GoalSplitBlock />
      <section class="card settings-block">
        <h3>Pantalla de inicio</h3>
        <div class="seg" role="radiogroup" aria-label="Pantalla de inicio">
          <button type="button" role="radio" aria-checked={!classicHome() ? "true" : "false"} class={{ on: !classicHome() }} onClick={() => classicHome() && toggleClassicHome()}>Moderna</button>
          <button type="button" role="radio" aria-checked={classicHome() ? "true" : "false"} class={{ on: classicHome() }} onClick={() => !classicHome() && toggleClassicHome()}>Clásica</button>
        </div>
        <small class="muted">
          {classicHome()
            ? "Clásica: tarjetas, igual que en el celular."
            : "Moderna: una franja muestra cómo se reparte lo ahorrado (fondo, metas y lo libre), y las metas y cuentas van en filas."}{" "}
          Se cambia solo en esta PC.
        </small>
      </section>
      <section class="card settings-block">
        <h3>Tema</h3>
        <div class="themes">
          <For each={PALETTES}>
            {(t) => {
              const v = varsOf(t);
              return (
                <button type="button" class={["theme", { on: theme() === t.id }]} onClick={() => pick(t.id)} style={{ background: t.bg, color: v.text, "border-color": theme() === t.id ? v["accent-text"] : v.line }}>
                  <span class="swatches">
                    <i style={{ background: t.card }} />
                    <i style={{ background: t.accent }} />
                    <i style={{ background: t.up }} />
                    <i style={{ background: t.down }} />
                  </span>
                  {t.name}
                </button>
              );
            }}
          </For>
        </div>
      </section>
      <Connection />
      <section class="card settings-block">
        <h3>Dólar</h3>
        <p class="muted">
          1 US$ = <b class="num">{c.money(usd(), "UYU")}</b>
          {rate() ? ` · open.er-api.com, ${new Date(rate()!.at).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short", hourCycle: "h23" })}. Se renueva cada 6 horas y queda guardado para usar sin conexión.` : " · todavía no se pudo bajar la cotización: se usa 40 mientras tanto."}
        </p>
      </section>
      <section class="card settings-block">
        <h3>Acerca de</h3>
        <b>AlphaSavings</b>
        <b class="accent-text">Versión {version() || "…"}</b>
        <small class="muted">Parte de AlphaSuite · Tiny Moon Labs. Las letras de cada tema salen solas en negro o blanco, según el contraste con el fondo.</small>
      </section>
    </div>
  );
}
