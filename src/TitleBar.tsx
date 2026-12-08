import { getCurrentWindow } from "@tauri-apps/api/window";
import { now, page, setPage, status, syncNow } from "./store";

const hhmm = (t: number) => new Date(t).toLocaleTimeString("es-UY", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "Sincronizado 14:05" / "Sin conexión: motivo". */
export function syncLabel(): string {
  const s = status();
  if (s.state === "running") return "Sincronizando…";
  if (s.state === "ok") return `Sincronizado ${hhmm(s.at)}`;
  if (s.state === "failed") return `Sin conexión: ${s.reason ?? "error"}`;
  return "Conectando…";
}

export function Logo(props: { size?: number }) {
  return (
    <svg viewBox="0 0 1024 1024" width={props.size ?? 18} height={props.size ?? 18} aria-hidden="true">
      <rect width="1024" height="1024" rx="224" fill="#12372A" />
      <rect x="222" y="580" width="160" height="220" rx="40" fill="#3DDC97" />
      <rect x="432" y="450" width="160" height="350" rx="40" fill="#3DDC97" />
      <rect x="642" y="320" width="160" height="480" rx="40" fill="#3DDC97" />
      <circle cx="722" cy="186" r="96" fill="#F2C14E" />
    </svg>
  );
}

export function TitleBar() {
  const win = getCurrentWindow();
  return (
    <header class="titlebar" data-tauri-drag-region>
      <span class="brand" data-tauri-drag-region>
        <Logo />
        AlphaSavings
      </span>
      <nav class="tabs">
        <button type="button" classList={{ on: page() === "home" }} onClick={() => setPage("home")}>
          Ahorros
        </button>
        <button type="button" classList={{ on: page() === "settings" }} onClick={() => setPage("settings")}>
          Ajustes
        </button>
      </nav>
      <span class="grow" data-tauri-drag-region />
      <button
        type="button"
        class={`sync ${status().state}`}
        title={`${syncLabel()}\nTocá para sincronizar ahora`}
        onClick={() => syncNow()}
        data-now={now()}
      >
        <i />
        <span class="sync-text">{syncLabel()}</span>
      </button>
      <span class="winbtns">
        <button type="button" class="winbtn" title="Minimizar" onClick={() => win.minimize()}>
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 5h10" /></svg>
        </button>
        <button type="button" class="winbtn" title="Maximizar" onClick={() => win.toggleMaximize()}>
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M.5.5h9v9h-9z" /></svg>
        </button>
        <button type="button" class="winbtn close" title="Cerrar" onClick={() => win.close()}>
          <svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 0l10 10M10 0L0 10" /></svg>
        </button>
      </span>
    </header>
  );
}
