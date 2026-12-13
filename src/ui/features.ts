import type { Session } from "../session";
import { assignLanes, branchTaken, memColumns, parseBranch, tokenize, type TokenType } from "./asm";
import { OURS, textRange } from "./dom";
import { dynamicStyle } from "./styles";

const hasHighlights = typeof CSS !== "undefined" && "highlights" in CSS && typeof (globalThis as any).Highlight === "function";

/** Register (or clear) a named CSS highlight. Higher priority paints on top. */
export function setHighlight(name: string, ranges: Range[], priority = 0) {
  if (!hasHighlights) return;
  const reg = (CSS as any).highlights as Map<string, unknown>;
  if (ranges.length === 0) reg.delete(name);
  else {
    const hl = new (globalThis as any).Highlight(...ranges);
    hl.priority = priority;
    reg.set(name, hl);
  }
}

/** Calls fn for every byte visible in the memory dump, with its text ranges (hex + ascii). */
export function forEachVisibleByte(fn: (addr: number, ranges: () => Range[]) => void) {
  for (const pre of document.querySelectorAll("#memorybox pre")) {
    const text = pre.textContent ?? "";
    const cols = memColumns(text);
    if (!cols) continue;
    const base = parseInt(text.slice(0, 4), 16);
    for (let b = 0; b < 16; b++) {
      fn(base + b, () => {
        const out: Range[] = [];
        for (const [s, e] of [cols.hex(b), cols.ascii(b)]) {
          const r = textRange(pre, s, e);
          if (r) out.push(r);
        }
        return out;
      });
    }
  }
}

export const hex4 = (n: number) => n.toString(16).padStart(4, "0");
export const REG_NAMES = ["pc", "sp", "sr", "cg", ...Array.from({ length: 12 }, (_, i) => `r${i + 4}`)];
/** DOM ids the site uses for register spans. */
const regId = (i: number) => (i < 4 ? `r${i}` : `r${String(i).padStart(2, "0")}`);

// ---------------------------------------------------------------- syntax ----

/** Colours the disassembly listing and the current-instruction box. */
export function refreshSyntax(enabled = true) {
  const byType = new Map<TokenType, Range[]>();
  const add = (el: Element, text: string) => {
    for (const t of tokenize(text)) {
      const r = textRange(el, t.start, t.end);
      if (r) (byType.get(t.type) ?? byType.set(t.type, []).get(t.type)!).push(r);
    }
  };
  if (enabled) {
    for (const pre of document.querySelectorAll("#asmbox pre")) add(pre, pre.textContent ?? "");
    const cur = document.getElementById("insndecoded");
    if (cur) add(cur, cur.textContent ?? "");
  }
  const types: TokenType[] = ["addr", "bytes", "label", "mnemonic", "flow", "stack", "compare", "reg", "imm", "abs", "num", "rel", "sym", "str", "comment"];
  for (const t of types) setHighlight(`mc-${t}`, byType.get(t) ?? []);
}

// --------------------------------------------------------------- changes ----

const regStyle = (() => {
  let set: ((css: string) => void) | null = null;
  return (css: string) => (set ??= dynamicStyle())(css);
})();

/**
 * Highlights registers and memory bytes changed by the current history entry
 * (one colour) and by the few entries before it (another colour).
 */
export function refreshChanges(session: Session, recentCount = 3, regNote: (i: number, v: number) => string = () => "", enabled = true) {
  const h = session.history;
  const cur = h.current;
  if (!cur || !enabled) {
    regStyle("");
    setHighlight("mc-mem-last", []);
    setHighlight("mc-mem-recent", []);
    return;
  }
  const recent = h.recent(recentCount);

  // registers (pc changes every step, so it is not highlighted)
  const lastRegs = new Set(cur.changedRegs.filter((i) => i !== 0));
  const recentRegs = new Set(recent.flatMap((e) => e.changedRegs).filter((i) => i !== 0 && !lastRegs.has(i)));
  const sel = (s: Set<number>) => [...s].map((i) => `#registers #${regId(i)}`).join(", ");
  let css = "";
  if (recentRegs.size) css += `${sel(recentRegs)} { background: var(--mcplus-recent); border-radius: 2px; }\n`;
  if (lastRegs.size) css += `${sel(lastRegs)} { background: var(--mcplus-last); border-radius: 2px; color: var(--mcplus-last-fg); }\n`;
  regStyle(css);

  // register tooltips: previous value and when it last changed
  const prev = h.cursor > 0 ? h.entries[h.cursor - 1] : undefined;
  for (let i = 0; i < 16; i++) {
    const el = document.getElementById(regId(i));
    if (!el) continue;
    let when = "";
    for (let j = h.cursor, n = 0; j > 0 && n < 5000; j--, n++) {
      if (h.entries[j].changedRegs.includes(i)) {
        when = `last changed at #${h.entries[j].seq} (${hex4(h.entries[j - 1].regs[i])} → ${hex4(h.entries[j].regs[i])})`;
        break;
      }
    }
    const note = regNote(i, cur.regs[i]);
    const title =
      `${REG_NAMES[i]} = ${hex4(cur.regs[i])}` + (prev ? `, before this step ${hex4(prev.regs[i])}` : "") + (when ? `\n${when}` : "") + (note ? `\n${note}` : "");
    if (el.title !== title) el.title = title;
  }

  // memory bytes
  const lastMem = new Set<number>(cur.memDiff.addrs);
  const recentMem = new Set<number>();
  for (const e of recent) for (const a of e.memDiff.addrs) if (!lastMem.has(a)) recentMem.add(a);
  const lastR: Range[] = [];
  const recentR: Range[] = [];
  if (lastMem.size || recentMem.size) {
    forEachVisibleByte((a, ranges) => {
      if (lastMem.has(a)) lastR.push(...ranges());
      else if (recentMem.has(a)) recentR.push(...ranges());
    });
  }
  setHighlight("mc-mem-last", lastR, 2);
  setHighlight("mc-mem-recent", recentR, 1);
}

// ---------------------------------------------------------------- arrows ----

const LANE = 6;
const MAX_LANES = 8;
let arrowsKey = "";

/** Draws jump arrows in a gutter left of the disassembly listing. */
export function refreshArrows(session: Session, enabled = true) {
  const box = document.getElementById("asmbox");
  if (!box) return;
  if (!enabled) {
    box.querySelector(`:scope > svg[${OURS}]`)?.remove();
    box.style.removeProperty("--mcplus-gutter");
    arrowsKey = "";
    return;
  }
  const rows = [...box.querySelectorAll<HTMLElement>(".insn")];
  const cur = session.history.current;
  const pc = cur?.regs[0] ?? -1;
  const sr = cur?.regs[2] ?? 0;
  const key = rows.length + ":" + pc + ":" + sr + ":" + box.scrollHeight + ":" + rows.map((r) => r.textContent).join("|").length;
  let svg = box.querySelector<SVGSVGElement>(`:scope > svg[${OURS}]`);
  if (svg && key === arrowsKey) return;
  arrowsKey = key;

  const index = new Map<number, number>();
  rows.forEach((r, i) => index.set(parseInt(r.id.slice(4), 16), i));
  const branches = rows
    .map((r, i) => ({ i, b: parseBranch(r.textContent ?? "") }))
    .filter((x): x is { i: number; b: NonNullable<typeof x.b> } => !!x.b && index.has(x.b.to) && index.get(x.b.to) !== x.i);
  const lanes = assignLanes(branches.map((x) => ({ a: x.i, b: index.get(x.b.to)! }))).map((l) => Math.min(l, MAX_LANES - 1));
  const used = branches.length ? Math.max(...lanes) + 1 : 0;
  const gutter = used ? used * LANE + 10 : 0;
  box.style.setProperty("--mcplus-gutter", `${gutter}px`);

  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute(OURS, "");
    box.prepend(svg);
  }
  svg.setAttribute("width", String(gutter));
  svg.setAttribute("height", String(box.scrollHeight));
  const mid = (el: HTMLElement) => el.offsetTop + el.offsetHeight / 2;
  const parts: string[] = [];
  const active: string[] = [];
  branches.forEach((x, k) => {
    const from = rows[x.i];
    const to = rows[index.get(x.b.to)!];
    const y1 = mid(from);
    const y2 = mid(to);
    const lx = gutter - 8 - lanes[k] * LANE;
    const end = gutter - 2;
    let cls = y2 < y1 ? "back" : "fwd";
    const atPc = parseInt(from.id.slice(4), 16) === pc;
    if (atPc) cls = branchTaken(x.b.mnemonic, sr) === false ? "nottaken" : "taken";
    const d = `M${end - 2},${y1} H${lx} V${y2} H${end - 4}`;
    const head = `M${end},${y2} l-4,-3 v6 z`;
    const s = `<path class="br ${cls}" d="${d}"/><path class="head ${cls}" d="${head}"/>`;
    (atPc ? active : parts).push(s);
  });
  svg.innerHTML = parts.join("") + active.join(""); // active arrow drawn on top
  const t = svg.querySelector(".nottaken") ? "not taken" : svg.querySelector(".taken") ? "taken" : "";
  svg.setAttribute("aria-label", t ? `branch at pc ${t}` : "branches");
}
