// Notas con formato sencillo (markdown chico): títulos con #, **negrita**, *cursiva*, `código`, listas con - o 1.
// y líneas de ---. Se arma una estructura y la interfaz la dibuja con JSX: nada del texto pasa como HTML.

export type Inline = string | { b: Inline[] } | { i: Inline[] } | { code: string };
export type Item = { depth: number; text: Inline[] };
export type Block =
  | { kind: "h"; level: number; text: Inline[] }
  | { kind: "p"; lines: Inline[][] }
  | { kind: "ul"; items: Item[] }
  | { kind: "ol"; start: number; items: Item[] }
  | { kind: "hr" };

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^(\s*)[-*+•]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

/** Sangría en niveles: cada 2 espacios (o un tab) es un nivel más, hasta 3. */
const depthOf = (indent: string) => Math.min(3, Math.floor(indent.replace(/\t/g, "  ").length / 2));

export function parseNote(text: string): Block[] {
  const blocks: Block[] = [];
  let para: Inline[][] | null = null;
  let list: Extract<Block, { kind: "ul" | "ol" }> | null = null;
  const flush = () => {
    para = null;
    list = null;
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      flush();
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ kind: "hr" });
      continue;
    }
    const h = HEADING.exec(line.trim());
    if (h) {
      flush();
      blocks.push({ kind: "h", level: h[1].length, text: parseInline(h[2]) });
      continue;
    }
    const n = NUMBERED.exec(line);
    const b = n ? null : BULLET.exec(line);
    if (n || b) {
      const kind = n ? "ol" : "ul";
      const depth = depthOf((n ?? b)![1]);
      const item = { depth, text: parseInline(n ? n[3] : b![2]) };
      // Un ítem con sangría sigue la lista de arriba aunque cambie el tipo de viñeta.
      if (list && (list.kind === kind || depth > 0)) list.items.push(item);
      else {
        para = null;
        list = kind === "ol" ? { kind, start: Number(n![2]), items: [item] } : { kind, items: [item] };
        blocks.push(list);
      }
      continue;
    }
    // Una línea suelta pegada a una lista la continúa (texto largo partido en dos renglones).
    if (list && /^\s+/.test(line)) {
      list.items[list.items.length - 1].text.push(" ", ...parseInline(line.trim()));
      continue;
    }
    list = null;
    if (!para) {
      para = [];
      blocks.push({ kind: "p", lines: para });
    }
    para.push(parseInline(line.trim()));
  }
  return blocks;
}

/** Negrita (** o __), cursiva (* o _ pegados a la palabra) y `código`. Lo que no cierra queda como texto. */
export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const push = (x: Inline) => {
    if (buf) out.push(buf);
    buf = "";
    out.push(x);
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length && "*_`#\\-".includes(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = s.indexOf("`", i + 1);
      if (end > i + 1) {
        push({ code: s.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && s[i + 1] === ch) {
      const mark = ch + ch;
      const end = closing(s, mark, i + 2);
      if (end > 0) {
        push({ b: parseInline(s.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      // `_` solo abre al empezar una palabra, para no romper nombres_con_guiones.
      const opens = ch === "*" || i === 0 || !/[\p{L}\p{N}]/u.test(s[i - 1]);
      const end = opens ? closing(s, ch, i + 1) : -1;
      if (end > 0 && (ch === "*" || end + 1 >= s.length || !/[\p{L}\p{N}]/u.test(s[end + 1]))) {
        push({ i: parseInline(s.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  if (buf) out.push(buf);
  return out;
}

/** Dónde cierra la marca: el contenido no empieza ni termina con espacio (así «5 * 3 * 2» queda como texto). */
function closing(s: string, mark: string, from: number): number {
  if (from >= s.length || /\s/.test(s[from])) return -1;
  let j = from;
  while ((j = s.indexOf(mark, j + 1)) > 0) {
    // Una sola * no cierra donde empieza una ** (negrita adentro de la cursiva).
    if (mark.length === 1 && s[j + 1] === mark) {
      const inner = s.indexOf(mark + mark, j + 2);
      if (inner < 0) return -1;
      j = inner + 1;
      continue;
    }
    if (!/\s/.test(s[j - 1])) return j;
  }
  return -1;
}

const flat = (xs: Inline[]): string => xs.map((x) => (typeof x === "string" ? x : "code" in x ? x.code : flat("b" in x ? x.b : x.i))).join("");

/** La nota en un solo renglón y sin marcas, para mostrarla cortada con «…». */
export function notePreview(text: string): string {
  const parts: string[] = [];
  for (const b of parseNote(text)) {
    if (b.kind === "h") parts.push(flat(b.text));
    else if (b.kind === "p") parts.push(...b.lines.map(flat));
    else if (b.kind !== "hr") parts.push(...b.items.map((it) => flat(it.text)));
  }
  return parts.map((p) => p.trim()).filter(Boolean).join(" · ");
}
