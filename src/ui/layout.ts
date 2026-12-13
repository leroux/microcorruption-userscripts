import { OURS } from "./dom";

/**
 * Optional layout that fits the debugger to the window, choosing the number
 * of columns from the window's width (for tiling window managers and
 * side-by-side windows):
 *
 *  3 columns (1100px and wider)
 *   Disassembly | Registers        | Current instruction
 *               | Live memory      | History
 *               | Call stack       | Debugger console
 *               |                  | I/O console
 *
 *  2 columns (760–1100px)
 *   Disassembly | Registers | Current instruction
 *               | Live memory
 *               | History   | Call stack
 *               | Debugger console
 *               | I/O console
 *
 *  1 column (narrower than 760px): every box in the site's order, and the
 *  page scrolls.
 *
 * The 3- and 2-column grids fill the window's height; in a window shorter
 * than 600px they keep 600px and the page scrolls.
 *
 * Done purely with CSS (a grid over the site's existing elements, with the
 * column wrappers set to display: contents), so React's DOM is untouched.
 */
const CLASS = "mcplus-3col";
const KEY = "mcplus.layout";

/** Width limits between the layouts, in CSS pixels. */
export const WIDE = 1100;
export const MEDIUM = 760;

const G = `html.${CLASS}:has(#asmbox)`;
const BOXES = `${G} .wrap .gold-box, ${G} .wrap .teal-box`;
const SCROLLERS = ["#asmbox", "#memorybox", "#registers", "#memorywatch", ".mcplus-list", ".mcplus-frames", ".teal-box > code", ".ioresponsesouter"]
  .map((s) => `${G} ${s}`)
  .join(", ");
const ASM = `${G} #asmboxwrap`;
const REGS = `${G} .wrap .gold-box.smaller`;
const CUR = `${G} .wrap .gold-box.smaller2`;
const MEM = `${G} .wrap .gold-box:has(#memorybox)`;
const STACK = `${G} .wrap .mcplus-callstack`;
const HIST = `${G} .wrap .mcplus-history`;
const CONSOLE = `${G} .wrap .teal-box:has(.textentrywrap)`;
const IO = `${G} .wrap .teal-box:has(#ioresponses)`;
const NOSTACK = `html.${CLASS}.mcplus-nostack:has(#asmbox) .wrap`;

export const LAYOUT_CSS = `
/* every width: a grid over the site's boxes */
${G} #footer, ${G} #flashes { display: none; }
${G} #main_content { padding: 10px 0 0 !important; }
${G} #main_content > .wrap {
  display: grid; box-sizing: border-box; width: auto; max-width: none; margin: 0 !important; padding: 0 14px !important; gap: 10px 12px;
}
${G} .column-1, ${G} .column-2, ${G} .column-1 > div:not([class]), ${G} .column-2 > div:not([class]) { display: contents; }
${G} .wrap .debugger_clear_both { display: none; }
${BOXES} {
  margin: 0 !important; float: none !important; width: auto !important; height: auto !important;
  min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
}
${G} .wrap .gold-box > h2, ${G} .wrap .teal-box > h2 { flex: none; }
${SCROLLERS} { flex: 1 1 auto; min-height: 0; height: auto !important; overflow: auto; resize: none; }
${G} .replresponsesouter, ${G} #ioresponses { height: auto !important; }

/* 3 and 2 columns: fill the window's height (at least 600px) */
@media (min-width: ${MEDIUM}px) {
  ${G} #main_content > .wrap {
    grid-template-rows: repeat(12, minmax(0, 1fr));
    height: max(600px, calc(100vh - var(--mcplus-top, 70px) - 10px));
  }
}

@media (min-width: ${WIDE}px) {
  ${G} #main_content > .wrap { grid-template-columns: minmax(0, 1fr) minmax(570px, 1.15fr) minmax(0, 0.95fr); }
  ${ASM} { grid-column: 1; grid-row: 1 / 13; }
  ${REGS} { grid-column: 2; grid-row: 1 / 3; }
  ${MEM} { grid-column: 2; grid-row: 3 / 9; }
  ${STACK} { grid-column: 2; grid-row: 9 / 13; }
  ${NOSTACK} .gold-box:has(#memorybox) { grid-row: 3 / 13; }
  ${CUR} { grid-column: 3; grid-row: 1 / 3; }
  ${HIST} { grid-column: 3; grid-row: 3 / 7; }
  ${CONSOLE} { grid-column: 3; grid-row: 7 / 11; }
  ${IO} { grid-column: 3; grid-row: 11 / 13; }
}

@media (min-width: ${MEDIUM}px) and (max-width: ${WIDE - 0.02}px) {
  ${G} #main_content > .wrap { grid-template-columns: minmax(0, 1fr) minmax(0, 0.75fr) minmax(0, 0.55fr); }
  ${ASM} { grid-column: 1; grid-row: 1 / 13; }
  ${REGS} { grid-column: 2; grid-row: 1 / 3; }
  ${CUR} { grid-column: 3; grid-row: 1 / 3; }
  ${MEM} { grid-column: 2 / 4; grid-row: 3 / 7; }
  ${HIST} { grid-column: 2; grid-row: 7 / 10; }
  ${STACK} { grid-column: 3; grid-row: 7 / 10; }
  ${NOSTACK} .mcplus-history { grid-column: 2 / 4; }
  ${CONSOLE} { grid-column: 2 / 4; grid-row: 10 / 12; }
  ${IO} { grid-column: 2 / 4; grid-row: 12 / 13; }
}

/* 1 column: the site's order, each box a fixed height, the page scrolls
   (!important: the rule for every width sets height: auto !important) */
@media (max-width: ${MEDIUM - 0.02}px) {
  ${G} #main_content > .wrap { grid-template-columns: minmax(0, 1fr); padding: 0 8px 10px !important; }
  ${ASM} { order: 1; height: 60vh !important; }
  ${REGS} { order: 2; min-height: 110px !important; }
  ${CUR} { order: 3; min-height: 110px !important; }
  ${MEM} { order: 4; height: 50vh !important; }
  ${HIST} { order: 5; height: 260px !important; }
  ${STACK} { order: 6; height: 200px !important; }
  ${CONSOLE} { order: 7; height: 280px !important; }
  ${IO} { order: 8; height: 160px !important; }
}

/* narrower than the 3-column layout: tighten the site's top bar so it fits */
@media (max-width: ${WIDE - 0.02}px) {
  ${G} #nav li a { padding: 0 7px; font-size: 11px; }
}
`;

/** How many columns the fitted layout uses at the current window width. */
export function columnCount(): 1 | 2 | 3 {
  const w = window.innerWidth;
  return w >= WIDE ? 3 : w >= MEDIUM ? 2 : 1;
}

export function layoutEnabled(): boolean {
  return localStorage.getItem(KEY) !== "classic";
}

export function applyLayout(on = layoutEnabled()) {
  document.documentElement.classList.toggle(CLASS, on);
  localStorage.setItem(KEY, on ? "3col" : "classic");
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
    b.title = layoutEnabled() ? "Switch to the site's original layout" : "Switch to the layout that fits the window (3, 2 or 1 columns by width)";
  };
  b.addEventListener("click", (ev) => {
    ev.stopPropagation();
    applyLayout(!layoutEnabled());
  });
  window.addEventListener("mcplus-layout", label);
  window.addEventListener("resize", label);
  label();
  return b;
}

export function installLayout() {
  applyLayout();
  window.addEventListener("resize", updateTop);
}
