/**
 * Lays a level out on pages. The text is monospace, so lines and columns are
 * counted here rather than left to the browser: each page can then say which
 * addresses it holds, and nothing can be cut off unnoticed.
 */
import { tokenize } from "../../src/ui/asm";
import { PALETTES } from "../../src/ui/palettes";
import type { Role } from "../../src/ui/theme";
import { hex, jumpTarget, landings, levelManual, numbered, shownBytes, summarize, type Level, type Row } from "./level";

export interface Line {
  html: string;
  /** Must not be the last line of a column (a label belongs with its code). */
  keep?: boolean;
  /** Blank line that separates blocks; left out at the top of a column. */
  gap?: boolean;
  addr?: number;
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
  line: number;
}

const HEADER = 14;
/** Space between the end of the text and a trace grid below it. */
const GRID_GAP = 10;
export const FORMATS: Record<Version, Format> = {
  print: { width: 612, height: 792, margin: 26, columns: 2, gap: 14, column: 273, font: 7, line: 8.05 },
  tablet: { width: 792, height: 612, margin: 28, columns: 1, gap: 0, column: 370, font: 10, line: 13 },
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

function colour(line: string): string {
  const theme = PALETTES.light;
  let html = "";
  let at = 0;
  for (const t of tokenize(line)) {
    html += escapeHtml(line.slice(at, t.start));
    html += `<span style="color:${theme[`syn-${t.type}` as Role]}">${escapeHtml(line.slice(t.start, t.end))}</span>`;
    at = t.end;
  }
  return html + escapeHtml(line.slice(at));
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

function rowLines(row: Row, targets: Set<number>, width: number, version: Version): Line[] {
  const text = rowText(row, targets);
  if (row.kind === "label") return [{ html: "", gap: true }, { html: `<h2>${escapeHtml(text)}</h2>`, keep: true, addr: row.addr }];
  const split = row.kind === "code" ? CODE_START : TEXT_START;
  const lines = wrap(text, width, split);
  return lines.map((l, i) => {
    let html = escapeHtml(l);
    if (version === "tablet") {
      // colour the instruction on its own: the site's listing format is what tokenize knows
      const insn = row.kind === "code" ? colour(l.slice(split)) : `<span style="color:${PALETTES.light["syn-str"]}">${escapeHtml(l.slice(split))}</span>`;
      html = `<span style="color:${PALETTES.light["syn-addr"]}">${escapeHtml(l.slice(0, split))}</span>${insn}`;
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
    { html: "<h2>At the start</h2>", keep: true },
    ...text.flatMap((t) => wrap(t, width, 6).map((l) => ({ html: escapeHtml(l) }))),
  ];
}

function manualLines(level: Level, width: number): Line[] {
  const { lock, paragraphs } = levelManual(level.name, level.manual);
  if (!paragraphs.length) return [];
  return [
    { html: "", gap: true },
    { html: `<h2>From the manual of the ${escapeHtml(lock)}</h2>`, keep: true },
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

export function levelHtml(level: Level, version: Version): string {
  const f = FORMATS[version];
  const width = Math.floor(f.column / (f.font * CHAR));
  const perColumn = Math.floor((f.height - 2 * f.margin - HEADER) / f.line);
  const targets = landings(level.rows);
  const lines: Line[] = [
    ...level.rows.flatMap((r) => rowLines(r, targets, width, version)),
    ...memoryLines(level, width),
    ...manualLines(level, width),
  ];
  const pages = paginate(lines, perColumn, f.columns);
  // A last page less than half full is spread over the columns and shares its page with the trace grid.
  let tail: Line[][] = [];
  const rest = lines.slice(lines.indexOf(pages.at(-1)![0][0]));
  if (rest.length <= (perColumn * f.columns) / 2) {
    pages.pop();
    let rows = Math.ceil(rest.length / f.columns);
    while (paginate(rest, rows, f.columns).length > 1) rows++;
    tail = paginate(rest, rows, f.columns)[0];
  }
  const tailHeight = Math.max(0, ...tail.map((c) => c.length)) * f.line;
  const total = pages.length + 1;
  const page = (n: number, about: string, body: string) =>
    `<section><header><b>${escapeHtml(numbered(level))}</b><span>${about}</span><span>${n}/${total}</span></header>${body}</section>`;
  const range = (cols: Line[][]) => {
    const addrs = cols.flat().flatMap((l) => (l.addr === undefined ? [] : [l.addr]));
    return addrs.length ? `${hex(addrs[0])}-${hex(addrs.at(-1)!)}` : "";
  };
  const columns = (cols: Line[][], height: number) =>
    `<main style="height: ${height}pt">${cols.map((c) => `<div class="col">${c.map((l) => `<div class="line">${l.html}</div>`).join("")}</div>`).join("")}</main>`;
  const space = f.height - 2 * f.margin - HEADER;
  const body = pages.map((cols, i) => page(i + 1, range(cols), columns(cols, space)));
  body.push(
    tail.length
      ? page(total, range(tail), columns(tail, tailHeight + GRID_GAP) + grid(space - tailHeight - GRID_GAP))
      : page(total, "trace grid (reprint this page for more)", grid(space)),
  );
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeHtml(numbered(level))}</title><style>
@page { size: ${f.width}pt ${f.height}pt; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; color: #000; font: ${f.font}pt/${f.line}pt ${FONT}; font-variant-ligatures: none }
section { width: ${f.width}pt; height: ${f.height}pt; padding: ${f.margin}pt; overflow: hidden; break-after: page }
section:last-child { break-after: auto }
header { height: ${HEADER}pt; display: flex; justify-content: space-between; font-size: 7pt; line-height: 9pt }
main { display: flex; gap: ${f.gap}pt }
.col { width: ${f.column}pt; flex: none; ${version === "tablet" ? "border-right: .5pt solid #ccc" : ""} }
.line { height: ${f.line}pt; white-space: pre }
h2 { font: inherit; font-weight: bold; margin: 0 }
.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 8pt; font-size: 7pt; line-height: 9pt }
.grid caption { text-align: left; font-weight: bold; height: 12pt }
.grid th, .grid td { border: .4pt solid #888; height: 17pt; padding: 0 2pt }
.grid th { font-weight: normal; text-align: left }
</style>${body.join("")}</html>`;
}
