import { createEffect, For, Match, Show, Switch } from "solid-js";
import { render } from "@solidjs/web";
import { askNextExpired, Dialogs } from "./Dialogs";
import { Documents } from "./DocumentsPage";
import { Expenses } from "./ExpensesPage";
import { Home } from "./Home";
import { HomeClassic } from "./HomeClassic";
import { Loans } from "./LoansPage";
import { Settings } from "./Settings";
import { classicHome, data, page, ready, setData, start, status, toasts } from "./store";
import { applyTheme, savedTheme } from "./themes";
import { TitleBar } from "./TitleBar";
import { Footer } from "./Footer";
import { dialog, setDialog } from "./ui";
import { UpdateNotice } from "./UpdateNotice";
import "./styles.css";

applyTheme(savedTheme());

function App() {
  // Al abrir la app, preguntar por los plazos fijos vencidos, una vez y después de la primera sync (bien o mal):
  // así no pregunta por uno que ya se resolvió en otro dispositivo. Tope de 10 s por si la sync no contesta.
  let asked = false;
  const askOnce = () => {
    if (asked) return;
    asked = true;
    setTimeout(() => { if (!dialog()) askNextExpired(); }, 300);
  };
  createEffect(
    () => ready() && (status().state === "ok" || status().state === "failed"),
    (synced) => { if (synced) askOnce(); },
  );
  createEffect(
    () => ready(),
    (r) => { if (r) setTimeout(askOnce, 10_000); },
    { defer: true },
  );
  return (
    <>
      <TitleBar />
      <main class="main">
        <Show when={ready()} fallback={<div class="boot">Abriendo…</div>}>
          <Switch fallback={<Settings />}>
            <Match when={page() === "home"}><Show when={classicHome()} fallback={<Home />}><HomeClassic /></Show></Match>
            <Match when={page() === "expenses"}><Expenses /></Match>
            <Match when={page() === "loans"}><Loans /></Match>
            <Match when={page() === "documents"}><Documents /></Match>
          </Switch>
        </Show>
      </main>
      <Footer />
      <Dialogs />
      <UpdateNotice />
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
