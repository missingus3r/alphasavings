import { createEffect, For, on, Show } from "solid-js";
import { render } from "solid-js/web";
import { askNextExpired, Dialogs } from "./Dialogs";
import { Home } from "./Home";
import { HomeClassic } from "./HomeClassic";
import { Settings } from "./Settings";
import { classicHome, data, page, ready, setData, start, toasts } from "./store";
import { applyTheme, savedTheme } from "./themes";
import { TitleBar } from "./TitleBar";
import { dialog, setDialog } from "./ui";
import "./styles.css";

applyTheme(savedTheme());

function App() {
  // Al abrir la app, preguntar por los plazos fijos vencidos (una vez; los siguientes se encadenan al resolver).
  createEffect(on(ready, (r) => { if (r) setTimeout(() => { if (!dialog()) askNextExpired(); }, 600); }, { defer: true }));
  return (
    <>
      <TitleBar />
      <main class="main">
        <Show when={ready()} fallback={<div class="boot">Abriendo…</div>}>
          <Show when={page() === "home"} fallback={<Settings />}>
            <Show when={classicHome()} fallback={<Home />}><HomeClassic /></Show>
          </Show>
        </Show>
      </main>
      <Dialogs />
      <div class="toasts" aria-live="polite">
        <For each={toasts()}>{(t) => <div class={`toast ${t.kind}`}>{t.text}</div>}</For>
      </div>
    </>
  );
}

render(() => <App />, document.getElementById("root")!);
// Solo en desarrollo: para pruebas por CDP.
if (import.meta.env.DEV) Object.assign(window, { __as: { data, setData, setDialog } });
start();
