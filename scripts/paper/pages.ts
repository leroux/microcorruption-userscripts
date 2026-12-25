/**
 * Lays a level out on pages. The text is monospace, so lines and columns are
 * counted here rather than left to the browser: each page can then say which
 * addresses it holds, and nothing can be cut off unnoticed.
 */
import { tokenize } from "../../src/ui/asm";
import { PALETTES } from "../../src/ui/palettes";
import type { Role } from "../../src/ui/theme";
import { hex, jumpTarget, landings, levelManual, linkTarget, numbered, shownBytes, summarize, type Level, type Row } from "./level";

export interface Line {
  html: string;
  /** Must not be the last line of a column (a label belongs with its code). */
  keep?: boolean;
  /** Blank line that separates blocks; left out at the top of a column. */
  gap?: boolean;
  addr?: number;
  /** Link target for headings that have no address. */
  id?: string;
}

export type Version = "print" | "tablet";

interface Format {
  /** Page size and margin in points. */
  width: number;
  height: number;
  margin: number;
  columns: number;
  gap: number;
  /** Width of one listing column. */
  column: number;
  font: number;
  /** Least and greatest line height. */
  tight: number;
  loose: number;
}

const HEADER = 14;
export const FORMATS: Record<Version, Format> = {
  print: { width: 612, height: 792, margin: 26, columns: 2, gap: 14, column: 273, font: 7, tight: 7, loose: 12 },
  tablet: { width: 792, height: 612, margin: 28, columns: 1, gap: 0, column: 382, font: 10, tight: 13, loose: 18 },
};
/** Character width of the monospace fonts below, relative to their size. */
const CHAR = 0.6022;
const FONT = 'Menlo, "DejaVu Sans Mono", monospace';

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Break text into lines of at most `width`, after a space if possible, indenting the continuations. */
export function wrap(text: string, width: number, indent: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (true) {
    const pad = out.length ? " ".repeat(indent) : "";
    const room = width - pad.length;
    if (rest.length <= room) return [...out, pad + rest];
    const space = rest.lastIndexOf(" ", room - 1);
    // a break near the start would waste the line (or, in the address columns, split them)
    const cut = space >= room / 2 ? space + 1 : room;
    out.push(pad + rest.slice(0, cut));
    rest = rest.slice(cut);
  }
}

/** Fill columns, then pages: result[page][column][line]. */
export function paginate(lines: Line[], perColumn: number, columns: number): Line[][][] {
  const cols: Line[][] = [[]];
  for (const line of lines) {
    let col = cols.at(-1)!;
    if (line.gap && col.length % perColumn === 0) continue;
    if (col.length === perColumn) {
      const held: Line[] = [];
      while (col.length > 1 && col.at(-1)!.keep) held.unshift(col.pop()!);
      cols.push((col = held));
    }
    col.push(line);
  }
  const pages: Line[][][] = [];
  for (let i = 0; i < cols.length; i += columns) pages.push(cols.slice(i, i + columns));
  return pages;
}

/** Use as few pages as the tightest lines allow, then space the lines out until the text fills them. */
function fill(lines: Line[], space: number, f: Format): { pages: Line[][][]; line: number } {
  let rows = Math.floor(space / f.tight);
  let pages = paginate(lines, rows, f.columns);
  while (space / (rows - 1) <= f.loose) {
    const looser = paginate(lines, rows - 1, f.columns);
    if (looser.length > pages.length) break;
    pages = looser;
    rows--;
  }
  return { pages, line: space / rows };
}

/** Syntax colours; the characters from `from` to `to` become a link to `href`. */
function colour(line: string, link?: { href: string; from: number; to: number }): string {
  const theme = PALETTES.light;
  const tokens = [...tokenize(line)];
  const part = (from: number, to: number) => {
    let html = "";
    let at = from;
    for (const t of tokens) {
      const [start, end] = [Math.max(t.start, from), Math.min(t.end, to)];
      if (start >= end) continue;
      html += escapeHtml(line.slice(at, start));
      html += `<span style="color:${theme[`syn-${t.type}` as Role]}">${escapeHtml(line.slice(start, end))}</span>`;
      at = end;
    }
    return html + escapeHtml(line.slice(at, to));
  };
  const from = Math.max(0, link?.from ?? 0);
  const to = Math.min(line.length, link?.to ?? 0);
  if (!link || from >= to) return part(0, line.length);
  return `${part(0, from)}<a href="${link.href}">${part(from, to)}</a>${part(to, line.length)}`;
}

/** Characters before a row's instruction, and before a string or label. */
const CODE_START = 21;
const TEXT_START = 6;

/**
 * A listing row as plain text: address, bytes, instruction. Jumps end with the address
 * they go to, and ">" marks the rows in `targets`, which jumps land on.
 */
export function rowText(row: Row, targets: Set<number>): string {
  if (row.kind !== "code") return ` ${hex(row.addr)} ${row.text}`;
  const target = jumpTarget(row);
  return `${targets.has(row.addr) ? ">" : " "}${hex(row.addr)} ${row.bytes.padEnd(14)} ${row.text}${target === undefined ? "" : ` \u2192 ${hex(target)}`}`;
}

function rowLines(row: Row, targets: Set<number>, listed: Set<number>, width: number, version: Version): Line[] {
  const text = rowText(row, targets);
  if (row.kind === "label") return [{ html: "", gap: true }, { html: `<h2>${escapeHtml(text)}</h2>`, keep: true, addr: row.addr }];
  const split = row.kind === "code" ? CODE_START : TEXT_START;
  const lines = wrap(text, width, split);
  const link = linkTarget(row);
  // a jump's link also covers the address added at its end
  const end = link && link.to === row.text.length ? text.length - split : link?.to;
  let done = 0; // characters of the instruction on the lines before this one
  return lines.map((l, i) => {
    let html = escapeHtml(l);
    if (version === "tablet") {
      // colour the instruction on its own: the site's listing format is what tokenize knows
      const insn = row.kind === "code" ? colour(l.slice(split), link && listed.has(link.addr) ? { href: `#a${hex(link.addr)}`, from: link.from - done, to: end! - done } : undefined) : `<span style="color:${PALETTES.light["syn-str"]}">${escapeHtml(l.slice(split))}</span>`;
      html = `<span style="color:${PALETTES.light["syn-addr"]}">${escapeHtml(l.slice(0, split))}</span>${insn}`;
      done += l.length - split;
    }
    return { html, addr: row.addr, keep: i < lines.length - 1 };
  });
}

const REGS = ["pc", "sp", "sr", "cg", ...Array.from({ length: 12 }, (_, i) => `r${String(i + 4).padStart(2, "0")}`)];

function memoryLines(level: Level, width: number): Line[] {
  const regs = level.regs.map((v, i) => [REGS[i], v] as const).filter(([, v]) => v);
  const text = [
    `Registers: ${regs.map(([r, v]) => `${r} ${hex(v)}`).join(", ")}, others 0000`,
    "Memory the listing doesn't show:",
    ...summarize(level.mem, shownBytes(level.rows, level.mem)),
    "Everything else is 0000.",
  ];
  return [
    { html: "", gap: true },
    { html: "<h2>At the start</h2>", keep: true, id: "start" },
    ...text.flatMap((t) => wrap(t, width, 6).map((l) => ({ html: escapeHtml(l) }))),
  ];
}

function manualLines(level: Level, width: number): Line[] {
  const { lock, paragraphs } = levelManual(level.name, level.manual);
  if (!paragraphs.length) return [];
  return [
    { html: "", gap: true },
    { html: `<h2>From the manual of the ${escapeHtml(lock)}</h2>`, keep: true, id: "manual" },
    ...paragraphs.flatMap((p, i) => [
      ...(i && !p.startsWith("- ") ? [{ html: "", gap: true }] : []),
      ...wrap(p, width, p.startsWith("- ") ? 2 : 0).map((l) => ({ html: escapeHtml(l) })),
    ]),
  ];
}

/** Blank tables for tracing: registers after each step, and memory. Fills `available` points of height. */
function grid(available: number): string {
  const rows = (n: number, cells: number, first = "") => `<tr>${first}${"<td></td>".repeat(cells)}</tr>`.repeat(n);
  // less two header rows, two captions and the space between the tables
  const total = Math.floor((available - 40) / 17) - 2;
  const regRows = Math.round(total * 0.32);
  const memRows = total - regRows;
  return `<table class="grid"><caption>Registers</caption>
<tr><th style="width:16%">after</th>${["pc", "sp", "sr", ...REGS.slice(4)].map((r) => `<th>${r}</th>`).join("")}</tr>${rows(regRows, 16)}</table>
<table class="grid"><caption>Memory</caption>
<tr><th style="width:9%">addr</th>${["+0", "+2", "+4", "+6", "+8", "+a", "+c", "+e"].map((r) => `<th>${r}</th>`).join("")}<th style="width:24%">ascii / notes</th></tr>${rows(memRows, 10)}</table>`;
}

/** Tablet only: every function with the places that call or jump to it, all linked. */
function functionList(level: Level): string {
  const link = (id: string, text: string) => `<a href="#${id}">${escapeHtml(text)}</a>`;
  const labels = level.rows.filter((r) => r.kind === "label");
  const callers = new Map<number, Map<string, number[]>>();
  let inside = "";
  for (const row of level.rows) {
    if (row.kind === "label") inside = row.text;
    const target = linkTarget(row);
    if (!target || labels.find((l) => l.addr === target.addr)?.text === inside) continue;
    const from = callers.get(target.addr) ?? new Map<string, number[]>();
    from.set(inside, [...(from.get(inside) ?? []), row.addr]);
    callers.set(target.addr, from);
  }
  const rows = labels.map((l) => {
    const from = [...(callers.get(l.addr) ?? [])].map(([name, addrs]) => `${escapeHtml(name)} ${addrs.map((a) => link(`a${hex(a)}`, hex(a))).join(" ")}`);
    return `<tr><td>${link(`a${hex(l.addr)}`, `${hex(l.addr)} ${l.text}`)}</td><td>${from.join(", ")}</td></tr>`;
  });
  const manual = levelManual(level.name, level.manual).paragraphs.length ? [link("manual", "Lock manual")] : [];
  return `<table class="list"><tr><th style="width:36%">Functions</th><th>Used by</th></tr>${rows.join("")}</table>
<p>${[link("start", "Registers and memory at the start"), ...manual, link("grid", "Trace grid")].join(" &nbsp; ")}</p>`;
}

export function levelHtml(level: Level, version: Version): string {
  const f = FORMATS[version];
  const width = Math.floor(f.column / (f.font * CHAR));
  const targets = landings(level.rows);
  const listed = new Set(level.rows.map((r) => r.addr));
  const tablet = version === "tablet";
  const lines: Line[] = [
    ...level.rows.flatMap((r) => rowLines(r, targets, listed, width, version)),
    ...memoryLines(level, width),
    ...manualLines(level, width),
  ];
  const space = f.height - 2 * f.margin - HEADER;
  const { pages, line } = fill(lines, space, f);
  const first = tablet ? 2 : 1; // the tablet version starts with the list of functions
  const total = pages.length + first;
  const page = (n: number, about: string, body: string) =>
    `<section><header><b>${escapeHtml(numbered(level))}</b><span>${about}</span><span>${tablet ? `<a href="#functions">functions</a> &nbsp; <a href="#grid">grid</a> &nbsp; ` : ""}${n}/${total}</span></header>${body}</section>`;
  const range = (cols: Line[][]) => {
    const addrs = cols.flat().flatMap((l) => (l.addr === undefined ? [] : [l.addr]));
    return addrs.length ? `${hex(addrs[0])}-${hex(addrs.at(-1)!)}` : "";
  };
  const used = new Set<string>();
  /** A label and its first instruction share an address: links go to the label. */
  const anchored = (l: Line) => {
    const id = l.id ?? (l.addr === undefined ? "" : `a${hex(l.addr)}`);
    if (!tablet || !id || used.has(id)) return l.html;
    used.add(id);
    return `<span id="${id}">${l.html}</span>`;
  };
  const columns = (cols: Line[][]) =>
    `<main>${cols.map((c) => `<div class="col">${c.map((l) => `<div class="line">${anchored(l)}</div>`).join("")}</div>`).join("")}</main>`;
  const body = pages.map((cols, i) => page(i + first, range(cols), columns(cols)));
  if (tablet) body.unshift(page(1, "", `<div id="functions">${functionList(level)}</div>`));
  body.push(page(total, "trace grid (reprint this page for more)", `${tablet ? `<div id="grid"></div>` : ""}${grid(space)}`));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(numbered(level))}</title><style>
@page { size: ${f.width}pt ${f.height}pt; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; color: #000; font: ${f.font}pt/${line}pt ${FONT}; font-variant-ligatures: none }
section { width: ${f.width}pt; height: ${f.height}pt; padding: ${f.margin}pt; overflow: hidden; break-after: page }
section:last-child { break-after: auto }
header { height: ${HEADER}pt; display: flex; justify-content: space-between; font-size: 7pt; line-height: 9pt }
main { display: flex; gap: ${f.gap}pt; height: ${space}pt }
.col { width: ${f.column}pt; flex: none; ${version === "tablet" ? "border-right: .5pt solid #ccc" : ""} }
.line { height: ${line}pt; white-space: pre }
a { color: inherit; text-decoration: underline; text-decoration-color: #999; text-underline-offset: 1.5pt }
header a { font-size: 9pt }
.list { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9pt; line-height: 11pt }
.list th, .list td { text-align: left; vertical-align: top; padding: 3pt 6pt 3pt 0; border-bottom: .4pt solid #ccc }
h2 { font: inherit; font-weight: bold; margin: 0 }
.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 8pt; font-size: 7pt; line-height: 9pt }
.grid caption { text-align: left; font-weight: bold; height: 12pt }
.grid th, .grid td { border: .4pt solid #888; height: 17pt; padding: 0 2pt }
.grid th { font-weight: normal; text-align: left }
</style>${body.join("")}</html>`;
}
