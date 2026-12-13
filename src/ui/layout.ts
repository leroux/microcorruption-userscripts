import { OURS } from "./dom";

/**
 * Optional layout that fits the debugger to the window (for tiling window
 * managers and side-by-side windows). It uses the most columns for which
 * every line of text fits its column (see updateColumns):
 *
 *  3 columns
 *   Disassembly | Registers        | Current instruction
 *               | Live memory      | History
 *               | Call stack       | Debugger console
 *               |                  | I/O console
 *
 *  2 columns
 *   Disassembly | Registers | Current instruction
 *               | Live memory
 *               | History
 *               | Call stack
 *               | Debugger console
 *               | I/O console
 *
 *  1 column (when 2 don't fit): every box in the site's order, and the page
 *  scrolls.
 *
 * The 3- and 2-column grids fill the window's height; in a window shorter
 * than 600px they keep 600px and the page scrolls.
 *
 * Done purely with CSS (a grid over the site's existing elements, with the
 * column wrappers set to display: contents), so React's DOM is untouched.
 * The column count is a class on <html> (mcplus-cols-1/2/3).
 */
const CLASS = "mcplus-3col";
const KEY = "mcplus.layout";

const COL_CLASSES = ["mcplus-cols-1", "mcplus-cols-2", "mcplus-cols-3"];

const G = `html.${CLASS}:has(#asmbox)`;
const boxes = (g: string) => ({
  ASM: `${g} #asmboxwrap`,
  REGS: `${g} .wrap .gold-box.smaller`,
  CUR: `${g} .wrap .gold-box.smaller2`,
  MEM: `${g} .wrap .gold-box:has(#memorybox)`,
  STACK: `${g} .wrap .mcplus-callstack`,
  HIST: `${g} .wrap .mcplus-history`,
  CONSOLE: `${g} .wrap .teal-box:has(.textentrywrap)`,
  IO: `${g} .wrap .teal-box:has(#ioresponses)`,
});
const G1 = `html.${CLASS}.mcplus-cols-1:has(#asmbox)`;
const G2 = `html.${CLASS}.mcplus-cols-2:has(#asmbox)`;
const G3 = `html.${CLASS}.mcplus-cols-3:has(#asmbox)`;
const B1 = boxes(G1);
const B2 = boxes(G2);
const B3 = boxes(G3);
const SCROLLERS = ["#asmbox", "#memorybox", "#registers", "#memorywatch", ".mcplus-list", ".mcplus-frames", ".teal-box > code", ".ioresponsesouter"]
  .map((s) => `${G} ${s}`)
  .join(", ");

export const LAYOUT_CSS = `
/* every width: a grid over the site's boxes */
${G} #footer, ${G} #flashes { display: none; }
${G} #main_content { padding: 10px 0 0 !important; }
${G} #main_content > .wrap {
  display: grid; box-sizing: border-box; width: auto; max-width: none; margin: 0 !important; padding: 0 14px !important; gap: 10px 12px;
}
${G} .column-1, ${G} .column-2, ${G} .column-1 > div:not([class]), ${G} .column-2 > div:not([class]) { display: contents; }
${G} .wrap .debugger_clear_both { display: none; }
${G} .wrap .gold-box, ${G} .wrap .teal-box {
  margin: 0 !important; float: none !important; width: auto !important; height: auto !important;
  min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
}
${G} .wrap .gold-box > h2, ${G} .wrap .teal-box > h2 { flex: none; }
${SCROLLERS} { flex: 1 1 auto; min-height: 0; height: auto !important; overflow: auto; resize: none; }
${G} .replresponsesouter, ${G} #ioresponses { height: auto !important; }

/* 3 and 2 columns: fill the window's height (at least 600px) */
${G2} #main_content > .wrap, ${G3} #main_content > .wrap {
  grid-template-rows: repeat(12, minmax(0, 1fr));
  height: max(600px, calc(100vh - var(--mcplus-top, 70px) - 10px));
}

/* column widths come from the measured text (updateColumns) */
${G3} #main_content > .wrap { grid-template-columns: var(--mcplus-cols, minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 0.95fr)); }
${B3.ASM} { grid-column: 1; grid-row: 1 / 13; }
${B3.REGS} { grid-column: 2; grid-row: 1 / 3; }
${B3.MEM} { grid-column: 2; grid-row: 3 / 9; }
${B3.STACK} { grid-column: 2; grid-row: 9 / 13; }
html.${CLASS}.mcplus-cols-3.mcplus-nostack:has(#asmbox) .wrap .gold-box:has(#memorybox) { grid-row: 3 / 13; }
${B3.CUR} { grid-column: 3; grid-row: 1 / 3; }
${B3.HIST} { grid-column: 3; grid-row: 3 / 7; }
${B3.CONSOLE} { grid-column: 3; grid-row: 7 / 11; }
${B3.IO} { grid-column: 3; grid-row: 11 / 13; }

/* 2 columns: the registers row fits its text, the rest share the height */
${G2} #main_content > .wrap {
  grid-template-columns: var(--mcplus-cols, minmax(0, 1fr) minmax(0, 0.75fr) minmax(0, 0.55fr));
  grid-template-rows: auto minmax(0, 4fr) minmax(0, 2.8fr) minmax(0, 1.4fr) minmax(0, 1.8fr) minmax(0, 1fr);
}
${B2.ASM} { grid-column: 1; grid-row: 1 / 7; }
${B2.REGS} { grid-column: 2; grid-row: 1; }
${B2.CUR} { grid-column: 3; grid-row: 1; }
${B2.MEM} { grid-column: 2 / 4; grid-row: 2; }
${B2.HIST} { grid-column: 2 / 4; grid-row: 3; }
${B2.STACK} { grid-column: 2 / 4; grid-row: 4; }
html.${CLASS}.mcplus-cols-2.mcplus-nostack:has(#asmbox) .wrap .mcplus-history { grid-row: 3 / 5; }
${B2.CONSOLE} { grid-column: 2 / 4; grid-row: 5; }
${B2.IO} { grid-column: 2 / 4; grid-row: 6; }

/* 1 column: the site's order, each box a fixed height, the page scrolls
   (!important: the rule for every width sets height: auto !important) */
${G1} #main_content > .wrap { grid-template-columns: minmax(0, 1fr); padding: 0 8px 10px !important; }
${B1.ASM} { order: 1; height: 60vh !important; }
${B1.REGS} { order: 2; min-height: 110px !important; }
${B1.CUR} { order: 3; min-height: 110px !important; }
${B1.MEM} { order: 4; height: 50vh !important; }
${B1.HIST} { order: 5; height: 260px !important; }
${B1.STACK} { order: 6; height: 200px !important; }
${B1.CONSOLE} { order: 7; height: 280px !important; }
${B1.IO} { order: 8; height: 160px !important; }

/* fewer than 3 columns: tighten the site's top bar so it fits */
${G1} #nav li a, ${G2} #nav li a { padding: 0 7px; font-size: 11px; }
`;

// ------------------------------------------------------- measuring text ----

/** Gap between grid columns, and the grid's side padding (both sides). */
const GAP = 12;
const PAD = 28;
/** History and call-stack rows cut long text off with "…"; this many characters always show. */
const HISTORY_CH = 44;
const STACK_CH = 40;
/**
 * The current instruction changes every step; reserving room for a long
 * one ("mov.b 0x46f2(r15), 0x2400(r15)") keeps the layout from switching
 * as you step.
 */
const CURRENT_CH = 32;

/**
 * Width a box needs so that none of its text is cut off: from the box's
 * left edge to the right end of its longest line, plus the space to the
 * right of the text (padding, scroll bar, border).
 */
function boxNeed(box: Element | null, scroller: Element | null, extra = ""): number {
  if (!box || !scroller) return 0;
  const left = box.getBoundingClientRect().left;
  let right = 0;
  // measure text, not elements: an empty block inside a <pre> spans the box
  const range = document.createRange();
  for (const el of scroller.querySelectorAll(`pre${extra ? `, ${extra}` : ""}`)) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.nodeValue?.trim()) continue;
      range.selectNodeContents(t);
      for (const r of range.getClientRects()) if (r.width) right = Math.max(right, r.right + scroller.scrollLeft);
    }
  }
  if (!right) return 0;
  const cs = getComputedStyle(scroller);
  const s = scroller as HTMLElement;
  const scrollbar = s.offsetWidth - s.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
  return Math.ceil(right - left + parseFloat(cs.paddingRight) + Math.max(0, scrollbar) + 8);
}

/** Width of n characters of the monospace font our panels use. */
function chars(n: number): number {
  const ref = document.querySelector(".mcplus-list") ?? document.body;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return n * 7.2;
  ctx.font = getComputedStyle(ref).font;
  return Math.ceil((ctx.measureText("0".repeat(100)).width / 100) * n + 24);
}

/** The width each box needs for its text to fit. */
export interface Needs {
  asm: number;
  regs: number;
  cur: number;
  mem: number;
  hist: number;
  stack: number;
  console: number;
  io: number;
}

export function measureNeeds(): Needs {
  const q = (s: string) => document.querySelector(s);
  const stackShown = !!q(".mcplus-callstack") && !document.documentElement.classList.contains("mcplus-nostack");
  return {
    asm: boxNeed(q("#asmboxwrap"), q("#asmbox")),
    regs: boxNeed(q(".gold-box.smaller"), q("#registers")),
    cur: Math.max(chars(CURRENT_CH), boxNeed(q(".gold-box.smaller2"), q("#memorywatch"))),
    mem: boxNeed(q(".gold-box:has(#memorybox)"), q("#memorybox"), ".watchbox"),
    hist: chars(HISTORY_CH),
    stack: stackShown ? chars(STACK_CH) : 0,
    console: boxNeed(q(".teal-box:has(.textentrywrap)"), q(".replresponsesouter")),
    io: boxNeed(q(".teal-box:has(#ioresponses)"), q(".ioresponsesouter")),
  };
}

/** Grid tracks for 3 columns, or null if some line of text wouldn't fit. */
export function threeColumns(n: Needs, width: number): string | null {
  const mid = Math.max(n.regs, n.mem, n.stack);
  const right = Math.max(n.cur, n.hist, n.console, n.io);
  if (n.asm + GAP + mid + GAP + right > width - PAD) return null;
  return `minmax(${n.asm}px, 1fr) minmax(${mid}px, 1.15fr) minmax(${right}px, 0.95fr)`;
}

/**
 * Grid tracks for 2 columns (the disassembly, then the other boxes, with
 * Registers and Current instruction side by side), or null if some line of
 * text wouldn't fit.
 */
export function twoColumns(n: Needs, width: number): string | null {
  const span = Math.max(n.mem, n.hist, n.stack, n.console, n.io); // boxes across the whole right side
  const left = Math.max(n.regs, span - GAP - n.cur);
  if (n.asm + GAP + left + GAP + n.cur > width - PAD) return null;
  return `minmax(${n.asm}px, 1fr) minmax(${left}px, 0.75fr) minmax(${n.cur}px, 0.55fr)`;
}

let cols: 1 | 2 | 3 = 3;

/** How many columns the fitted layout uses now. */
export function columnCount(): 1 | 2 | 3 {
  return cols;
}

/**
 * Uses the most columns for which the longest line in every box fits its
 * column. The text is measured each time this runs (on resize, and
 * whenever the page changes).
 */
export function updateColumns() {
  const root = document.documentElement;
  let next: 1 | 2 | 3 = 1;
  let tracks: string | null = null;
  if (document.getElementById("asmbox")) {
    const n = measureNeeds();
    tracks = threeColumns(n, innerWidth);
    if (tracks) next = 3;
    else if ((tracks = twoColumns(n, innerWidth))) next = 2;
  }
  if (tracks) root.style.setProperty("--mcplus-cols", tracks);
  else root.style.removeProperty("--mcplus-cols");
  if (next !== cols || !root.classList.contains(COL_CLASSES[next - 1])) {
    cols = next;
    COL_CLASSES.forEach((c, i) => root.classList.toggle(c, i === next - 1));
    window.dispatchEvent(new Event("mcplus-layout"));
  }
}

export function layoutEnabled(): boolean {
  return localStorage.getItem(KEY) !== "classic";
}

export function applyLayout(on = layoutEnabled()) {
  document.documentElement.classList.toggle(CLASS, on);
  localStorage.setItem(KEY, on ? "3col" : "classic");
  updateColumns();
  updateTop();
  window.dispatchEvent(new Event("mcplus-layout"));
}

/** Keep the grid's height in step with where the content starts (below the site header). */
export function updateTop() {
  const wrap = document.querySelector("#main_content > .wrap");
  if (!wrap) return;
  const top = Math.round(wrap.getBoundingClientRect().top + window.scrollY);
  document.documentElement.style.setProperty("--mcplus-top", `${top}px`);
}

/** Small toggle button for the layout; shows how many columns are in use. */
export function layoutToggle(): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "mcplus-layout-toggle";
  b.setAttribute(OURS, "");
  const label = () => {
    b.textContent = layoutEnabled() ? `▥ ${columnCount()} col` : "▤ classic";
    b.title = layoutEnabled()
      ? "Switch to the site's original layout"
      : "Switch to the layout that fits the window (as many columns as fit all the text)";
  };
  b.addEventListener("click", (ev) => {
    ev.stopPropagation();
    applyLayout(!layoutEnabled());
  });
  window.addEventListener("mcplus-layout", label);
  label();
  return b;
}

export function installLayout() {
  applyLayout();
  let queued = false;
  window.addEventListener("resize", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      updateColumns();
      updateTop();
    });
  });
}
