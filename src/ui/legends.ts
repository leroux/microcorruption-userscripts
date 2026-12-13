/**
 * Colour keys on each box header: a few inline swatches where they fit, and
 * a "?" button that shows the full key in a popup (hover, or click to pin).
 * Each key only lists features that are switched on in Settings.
 */
import type { Settings } from "../settings";
import { OURS, h } from "./dom";
import { syn as synColor, v } from "./theme";

/** How an item is drawn: a colour square, sample text, or an arrow line. */
export type Swatch =
  | { kind: "box"; bg: string }
  | { kind: "text"; text: string; style: string }
  | { kind: "line"; color: string; dash?: boolean; width?: number };

export interface Item {
  sw: Swatch;
  label: string;
}

export interface Legend {
  /** Small swatches shown in the header itself. */
  inline: Item[];
  /** Full key in the popup. */
  items: Item[];
  notes: string[];
}

const box = (bg: string): Swatch => ({ kind: "box", bg });
const text = (t: string, style: string): Swatch => ({ kind: "text", text: t, style });
const line = (color: string, dash = false, width = 1.6): Swatch => ({ kind: "line", color, dash, width });

const changeItems = (s: Settings): Item[] => [
  { sw: box(v("chg-last")), label: "Changed by the last step" },
  {
    sw: box(v("chg-recent")),
    label: s.recentSteps ? `Changed in the ${s.recentSteps} step${s.recentSteps > 1 ? "s" : ""} before that` : "(earlier steps not highlighted: see Settings)",
  },
];
const changeInline: Item[] = [
  { sw: box(v("sw-last")), label: "last step" },
  { sw: box(v("sw-recent")), label: "before" },
];

/** The key for each box, or null if nothing in it is coloured by us. */
export function legendFor(which: string, s: Settings): Legend | null {
  switch (which) {
    case "registers": {
      if (!s.changes && !s.callStack) return null;
      return {
        inline: s.changes ? changeInline : [],
        items: s.changes ? changeItems(s) : [],
        notes: [
          ...(s.changes ? ["pc isn't highlighted, since it changes every step."] : []),
          `Hover a register to see its previous value, when it last changed${s.callStack ? ", and which stack frame it points into" : ""}.`,
        ],
      };
    }
    case "memory": {
      const items: Item[] = [];
      if (s.changes) items.push(...changeItems(s));
      if (s.callStack) {
        items.push(
          { sw: box(v("frame-a-bg")), label: "A stack frame's bytes" },
          { sw: box(v("frame-b-bg")), label: "The next frame's bytes (frames alternate tints)" },
          { sw: text("[ #1", `color:${v("frame-b")};font-weight:bold`), label: "Frame extent, numbered like the Call Stack (hover for its name)" },
          { sw: text("5c45", `color:${v("good")};text-decoration:underline 1px ${v("good")}`), label: "Saved return address of a frame" },
          { sw: text("4141", `background:${v("retbad")};color:${v("retbad-fg")}`), label: "Return address overwritten (overflow!)" },
        );
      }
      if (!items.length) return null;
      items.push({ sw: text("sp", `border:1px dashed ${v("watch")};color:${v("row")};padding:0 3px`), label: "Where a tracked register points (the site's track command)" });
      return {
        inline: s.changes ? changeInline : [],
        items,
        notes: [
          "Colours apply to both the hex bytes and their ASCII column.",
          ...(s.callStack ? ["The site folds all-zero rows into *, so a big frame may show few bytes; its bracket still spans it."] : []),
        ],
      };
    }
    case "disassembly": {
      const items: Item[] = [
        { sw: text("4400: mov", `color:${v("pc-fg")};font-weight:bold;background:${v("pc-bg")};box-shadow:inset 2px 0 ${v("pc-bar")};padding-left:3px`), label: "Current instruction (pc)" },
        { sw: text("4558: call", `background:${v("bp-bg")};color:${v("bp-fg")};font-weight:bold;box-shadow:inset 3px 0 ${v("bp-bar")};padding-left:4px`), label: "Breakpoint (click a row, or: break 4558)" },
      ];
      if (s.arrows) {
        items.push(
          { sw: line(v("br-fwd-head")), label: "Jump forward" },
          { sw: line(v("br-back-head")), label: "Jump backward (a loop)" },
          { sw: line(v("good"), false, 2.2), label: "Jump at pc: will be taken (flags in sr)" },
          { sw: line(v("bad"), true), label: "Jump at pc: won't be taken" },
        );
      }
      if (s.comments) items.push({ sw: text("; note", `color:${v("note")};font-style:italic`), label: "Your comment (Alt+; or right-click to add)" });
      if (s.syntax) {
        const syn: [string, string, string][] = [
          ["4400:", "addr", "Address"],
          ["3140 0044", "bytes", "Instruction bytes"],
          ["<main>", "label", "Function label"],
          ["mov add", "mnemonic", "Instruction"],
          ["call jz ret", "flow", "Control flow"],
          ["push pop", "stack", "Stack"],
          ["cmp tst", "compare", "Compare / test"],
          ["r15 sp", "reg", "Register"],
          ["#0x4400", "imm", "Immediate value"],
          ["&0x015c", "abs", "Absolute address"],
          ["0x2(sp)", "num", "Offset / number"],
          ['">> "', "str", "String at that address"],
          ["[overwritten]", "comment", "Code changed since it was loaded"],
        ];
        for (const [t, k, label] of syn) items.push({ sw: text(t, `color:${synColor(k as Parameters<typeof synColor>[0])}`), label });
      }
      return { inline: [], items, notes: s.arrows ? ["Arrows are drawn in the gutter left of the addresses."] : [] };
    }
    case "current": {
      const items: Item[] = [];
      if (s.comments) items.push({ sw: text("; note", `color:${v("note")};font-style:italic`), label: "Your comment on this instruction" });
      if (!items.length && !s.syntax) return null;
      return { inline: [], items, notes: s.syntax ? ["Syntax colours are the same as in the Disassembly key."] : [] };
    }
    case "callstack": {
      if (!s.callStack) return null;
      return {
        inline: [],
        items: [
          { sw: text("main", `color:${synColor("label")}`), label: "Frame seen being called (exact)" },
          { sw: text("~getsn", `color:${synColor("label")}`), label: "Found by scanning the stack after a continue or step over (best guess)" },
          { sw: text("returns to …", `color:${v("dim")}`), label: "Where the frame returns, and where that address is saved" },
          { sw: text("⚠ overwritten", `color:${v("bad")};font-weight:bold`), label: "Its saved return address was overwritten" },
          { sw: text("sp→#0+4", `color:${synColor("reg")}`), label: "Register points into frame #0, 4 bytes in" },
        ],
        notes: ["Innermost frame first. Click a frame to show its code and its stack bytes."],
      };
    }
    case "history":
      return {
        inline: [],
        items: [
          { sw: text("#3 4404 mov", `background:${v("cur-row")};color:${v("row-cur")}`), label: "Where the CPU is now" },
          { sw: text("#4 4408 and", `opacity:.45;color:${v("row")}`), label: "Later steps (dropped if you step from here)" },
          { sw: text("r15=0001", `color:${v("warn")}`), label: "What the step changed" },
          { sw: text("⚠ ret to 4141", `color:${v("bad")};font-weight:bold`), label: "A ret didn't go back to its caller" },
        ],
        notes: ["Click a row, drag the slider, or use Alt+[ / Alt+] to move the CPU there."],
      };
  }
  return null;
}

// ------------------------------------------------------------- rendering ----

function swatchEl(sw: Swatch): HTMLElement {
  if (sw.kind === "box") return h("span", { class: "mcplus-sw", style: `background:${sw.bg}` });
  if (sw.kind === "text") return h("span", { class: "mcplus-sample", style: sw.style }, sw.text);
  const s = h("span", { class: "mcplus-line" });
  s.innerHTML = `<svg width="26" height="10" viewBox="0 0 26 10"><path d="M1 5 H20" stroke="${sw.color}" stroke-width="${sw.width ?? 1.6}" ${
    sw.dash ? 'stroke-dasharray="3 2"' : ""
  } fill="none"/><path d="M25 5 l-5 -3.5 v7 z" fill="${sw.color}"/></svg>`;
  return s;
}

function popupContent(title: string, l: Legend): HTMLElement {
  return h(
    "div",
    {},
    h("b", { class: "mcplus-pop-title" }, `${title} colours`),
    h("div", { class: "mcplus-pop-grid" }, ...l.items.flatMap((i) => [swatchEl(i.sw), h("span", {}, i.label)])),
    ...l.notes.map((n) => h("p", {}, n)),
  );
}

let pop: HTMLElement | null = null;
let pinned: HTMLElement | null = null;

function hidePop() {
  pop?.remove();
  pop = null;
  pinned?.setAttribute("aria-expanded", "false");
  pinned = null;
}

function showPop(btn: HTMLElement, content: HTMLElement) {
  pop?.remove();
  pop = h("div", { class: "mcplus-pop", role: "tooltip", [OURS]: "" }, content);
  document.body.append(pop);
  const b = btn.getBoundingClientRect();
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.max(4, Math.min(b.right - r.width, innerWidth - r.width - 4))}px`;
  pop.style.top = `${b.bottom + 6 + r.height > innerHeight ? Math.max(4, b.top - r.height - 6) : b.bottom + 6}px`;
}

function keyEl(title: string, l: Legend): HTMLElement {
  const btn = h("button", { type: "button", class: "mcplus-key-btn", "aria-label": `${title} colour key`, "aria-expanded": "false" }, "?");
  const content = () => popupContent(title, l);
  btn.addEventListener("mouseenter", () => !pinned && showPop(btn, content()));
  btn.addEventListener("mouseleave", () => !pinned && hidePop());
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (pinned === btn) return hidePop();
    hidePop();
    showPop(btn, content());
    pinned = btn;
    btn.setAttribute("aria-expanded", "true");
  });
  return h(
    "span",
    { class: "mcplus-key", [OURS]: "" },
    ...l.inline.flatMap((i) => [swatchEl(i.sw), h("span", { class: "mcplus-key-label" }, i.label)]),
    btn,
  );
}

/** Box headers by key: how to find each one in the page. */
const HEADERS: [string, string, () => HTMLElement | null][] = [
  ["registers", "Register State", () => headerByText("Register State")],
  ["memory", "Memory", () => headerByText("Live Memory Dump")],
  ["disassembly", "Disassembly", () => headerByText("Disassembly")],
  ["current", "Current Instruction", () => headerByText("Current Instruction")],
  ["callstack", "Call Stack", () => document.querySelector<HTMLElement>(".mcplus-callstack > h2")],
  ["history", "History", () => document.querySelector<HTMLElement>(".mcplus-history > h2")],
];

function headerByText(t: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(".gold-box > h2, .teal-box > h2, h2.h2hide")) {
    if (el.firstChild?.textContent?.trim() === t) return el;
  }
  return null;
}

let installed = false;

/** Adds or updates the key on every box header (cheap when nothing changed). */
export function refreshLegends(s: Settings) {
  if (!installed) {
    installed = true;
    document.addEventListener("mousedown", (ev) => {
      if (pinned && pop && !pop.contains(ev.target as Node) && ev.target !== pinned) hidePop();
    });
    window.addEventListener("keydown", (ev) => ev.key === "Escape" && pop && hidePop());
    document.addEventListener("scroll", () => pinned || hidePop(), true);
  }
  const sig = JSON.stringify(s);
  for (const [which, title, find] of HEADERS) {
    const h2 = find();
    if (!h2) continue;
    const old = h2.querySelector<HTMLElement>(":scope .mcplus-key");
    if (old?.dataset.sig === sig) continue;
    old?.remove();
    const l = legendFor(which, s);
    if (!l) continue;
    const el = keyEl(title, l);
    el.dataset.sig = sig;
    // before the header's own buttons (memory: Download; history: layout/settings)
    const tail = h2.lastElementChild;
    if (tail && tail !== h2.firstElementChild && tail.tagName === "SPAN" && tail.querySelector("button, input")) tail.prepend(el);
    else h2.append(el);
  }
}
