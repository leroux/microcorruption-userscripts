import { OURS } from "./dom";

/**
 * Optional three-column layout that fits the debugger in the window:
 *
 *   Disassembly | Registers        | Current instruction
 *               | Live memory      | History
 *               | Call stack       | Debugger console
 *               |                  | I/O console
 *
 * Done purely with CSS (a grid over the site's existing elements, with the
 * column wrappers set to display: contents), so React's DOM is untouched.
 * Applies only on screens big enough for it.
 */
const CLASS = "mcplus-3col";
const KEY = "mcplus.layout";

export const LAYOUT_CSS = `
@media (min-width: 1100px) and (min-height: 600px) {
  html.${CLASS}:has(#asmbox) #footer, html.${CLASS}:has(#asmbox) #flashes { display: none; }
  html.${CLASS}:has(#asmbox) #main_content { padding: 10px 0 0 !important; }
  html.${CLASS}:has(#asmbox) #main_content > .wrap {
    display: grid; box-sizing: border-box; width: auto; max-width: none; margin: 0 !important; padding: 0 14px !important;
    grid-template-columns: minmax(0, 1fr) minmax(570px, 1.15fr) minmax(0, 0.95fr);
    grid-template-rows: repeat(12, minmax(0, 1fr));
    gap: 10px 12px;
    height: calc(100vh - var(--mcplus-top, 70px) - 10px);
  }
  html.${CLASS}:has(#asmbox) .column-1, html.${CLASS}:has(#asmbox) .column-2,
  html.${CLASS}:has(#asmbox) .column-1 > div:not([class]), html.${CLASS}:has(#asmbox) .column-2 > div:not([class]) { display: contents; }
  html.${CLASS}:has(#asmbox) .wrap .debugger_clear_both { display: none; }
  html.${CLASS}:has(#asmbox) .wrap .gold-box, html.${CLASS}:has(#asmbox) .wrap .teal-box {
    margin: 0 !important; float: none !important; width: auto !important; height: auto !important;
    min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
  }
  html.${CLASS}:has(#asmbox) .wrap .gold-box > h2, html.${CLASS}:has(#asmbox) .wrap .teal-box > h2 { flex: none; }
  html.${CLASS}:has(#asmbox) #asmbox, html.${CLASS}:has(#asmbox) #memorybox, html.${CLASS}:has(#asmbox) #registers, html.${CLASS}:has(#asmbox) #memorywatch,
  html.${CLASS}:has(#asmbox) .mcplus-list, html.${CLASS}:has(#asmbox) .mcplus-frames,
  html.${CLASS}:has(#asmbox) .teal-box > code, html.${CLASS}:has(#asmbox) .ioresponsesouter {
    flex: 1 1 auto; min-height: 0; height: auto !important; overflow: auto; resize: none;
  }
  html.${CLASS}:has(#asmbox) .replresponsesouter, html.${CLASS}:has(#asmbox) #ioresponses { height: auto !important; }

  html.${CLASS}:has(#asmbox) #asmboxwrap { grid-column: 1; grid-row: 1 / 13; }
  html.${CLASS}:has(#asmbox) .wrap .gold-box.smaller { grid-column: 2; grid-row: 1 / 3; }
  html.${CLASS}:has(#asmbox) .wrap .gold-box:has(#memorybox) { grid-column: 2; grid-row: 3 / 9; }
  html.${CLASS}:has(#asmbox) .wrap .mcplus-callstack { grid-column: 2; grid-row: 9 / 13; }
  html.${CLASS}.mcplus-nostack:has(#asmbox) .wrap .gold-box:has(#memorybox) { grid-row: 3 / 13; }
  html.${CLASS}:has(#asmbox) .wrap .gold-box.smaller2 { grid-column: 3; grid-row: 1 / 3; }
  html.${CLASS}:has(#asmbox) .wrap .mcplus-history { grid-column: 3; grid-row: 3 / 7; }
  html.${CLASS}:has(#asmbox) .wrap .teal-box:has(.textentrywrap) { grid-column: 3; grid-row: 7 / 11; }
  html.${CLASS}:has(#asmbox) .wrap .teal-box:has(#ioresponses) { grid-column: 3; grid-row: 11 / 13; }
}
`;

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

/** Small toggle button for the layout. */
export function layoutToggle(): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "mcplus-layout-toggle";
  b.setAttribute(OURS, "");
  const label = () => {
    b.textContent = layoutEnabled() ? "▥ 3 col" : "▤ classic";
    b.title = layoutEnabled() ? "Switch to the site's original layout" : "Switch to the 3-column layout that fits the window";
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
  window.addEventListener("resize", updateTop);
}
