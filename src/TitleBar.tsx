import { getCurrentWindow } from "@tauri-apps/api/window";
import { Show } from "solid-js";
import { hidden, now, page, setPage, status, syncNow, toggleHidden } from "./store";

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
        <button type="button" class={{ on: page() === "home" }} onClick={() => setPage("home")}>
          Ahorros
        </button>
        <button type="button" class={{ on: page() === "expenses" }} onClick={() => setPage("expenses")}>
          Gastos
        </button>
        <button type="button" class={{ on: page() === "loans" }} onClick={() => setPage("loans")}>
          Préstamos
        </button>
        <button type="button" class={{ on: page() === "documents" }} onClick={() => setPage("documents")}>
          Documentos
        </button>
        <button type="button" class={{ on: page() === "settings" }} onClick={() => setPage("settings")}>
          Ajustes
        </button>
      </nav>
      <span class="grow" data-tauri-drag-region />
      <Show when={page() !== "settings"}>
        <button type="button" class="icon-btn eye-btn" title={hidden() ? "Mostrar montos" : "Ocultar montos"} aria-label={hidden() ? "Mostrar montos" : "Ocultar montos"} onClick={toggleHidden}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" class="ico">
            <Show
              when={hidden()}
              fallback={<path d="M12,4.5C7,4.5 2.73,7.61 1,12c1.73,4.39 6,7.5 11,7.5s9.27,-3.11 11,-7.5c-1.73,-4.39 -6,-7.5 -11,-7.5zM12,17c-2.76,0 -5,-2.24 -5,-5s2.24,-5 5,-5 5,2.24 5,5 -2.24,5 -5,5zM12,9c-1.66,0 -3,1.34 -3,3s1.34,3 3,3 3,-1.34 3,-3 -1.34,-3 -3,-3z" />}
            >
              <path d="M12,7c2.76,0 5,2.24 5,5 0,0.65 -0.13,1.26 -0.36,1.83l2.92,2.92c1.51,-1.26 2.7,-2.89 3.43,-4.75 -1.73,-4.39 -6,-7.5 -11,-7.5 -1.4,0 -2.74,0.25 -3.98,0.7l2.16,2.16C10.74,7.13 11.35,7 12,7zM2,4.27l2.28,2.28 0.46,0.46C3.08,8.3 1.78,10.02 1,12c1.73,4.39 6,7.5 11,7.5 1.55,0 3.03,-0.3 4.38,-0.84l0.42,0.42L19.73,22 21,20.73 3.27,3 2,4.27zM7.53,9.8l1.55,1.55c-0.05,0.21 -0.08,0.43 -0.08,0.65 0,1.66 1.34,3 3,3 0.22,0 0.44,-0.03 0.65,-0.08l1.55,1.55c-0.67,0.33 -1.41,0.53 -2.2,0.53 -2.76,0 -5,-2.24 -5,-5 0,-0.79 0.2,-1.53 0.53,-2.2zM11.84,9.02l3.15,3.15 0.02,-0.16c0,-1.66 -1.34,-3 -3,-3l-0.17,0.01z" />
            </Show>
          </svg>
        </button>
      </Show>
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
