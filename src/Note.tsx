// Notas de metas y gastos: en la fila, un solo renglón cortado con «…»; al tocarlo, un modal con la nota
// entera y su formato (títulos, negritas, listas). La lógica del formato está en `notes.ts`.
import { For, Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { type Block, type Inline, notePreview, parseNote } from "./notes";
import { type Dialog, open } from "./ui";

function Inlines(props: { xs: Inline[] }): JSX.Element {
  return (
    <For each={props.xs}>
      {(x) =>
        typeof x === "string" ? x
        : "code" in x ? <code>{x.code}</code>
        : "b" in x ? <strong><Inlines xs={x.b} /></strong>
        : <em><Inlines xs={x.i} /></em>
      }
    </For>
  );
}

function Items(props: { items: { depth: number; text: Inline[] }[] }) {
  return <For each={props.items}>{(it) => <li class={`d${it.depth}`}><Inlines xs={it.text} /></li>}</For>;
}

function BlockView(props: { b: Block }) {
  const b = props.b;
  return (
    <Switch>
      <Match when={b.kind === "h" && b}>{(h) => <div class={`note-h h${Math.min(h().level, 3)}`}><Inlines xs={h().text} /></div>}</Match>
      <Match when={b.kind === "p" && b}>
        {(p) => <p><For each={p().lines}>{(l, i) => <>{i() > 0 && <br />}<Inlines xs={l} /></>}</For></p>}
      </Match>
      <Match when={b.kind === "ul" && b}>{(l) => <ul><Items items={l().items} /></ul>}</Match>
      <Match when={b.kind === "ol" && b}>{(l) => <ol start={l().start}><Items items={l().items} /></ol>}</Match>
      <Match when={b.kind === "hr"}><hr /></Match>
    </Switch>
  );
}

/** La nota entera, con formato. */
export function NoteView(props: { text: string }) {
  return <div class="note-view"><For each={parseNote(props.text)}>{(b) => <BlockView b={b} />}</For></div>;
}

/**
 * Un renglón con el principio de la nota. Va adentro de filas que son botones (abren la edición): el clic acá no
 * sigue hasta la fila y abre solo la nota; desde el modal se puede ir a editar.
 */
export function NoteLine(props: { text: string; title: string; edit: Dialog }) {
  const show = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    open({ type: "note", title: props.title, text: props.text, edit: props.edit });
  };
  return (
    <Show when={props.text.trim()}>
      <small class="note-line" title="Ver la nota" onClick={show}>{notePreview(props.text)}</small>
    </Show>
  );
}
