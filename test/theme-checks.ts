/**
 * Readability checks shared by test/theme.test.ts and scripts/tune-theme.ts:
 * every text role, the backgrounds it appears on, and the contrast it needs.
 */
import { ROLES, type Role } from "../src/ui/theme";

// ------------------------------------------------------------ colour maths ----

export type RGBA = [number, number, number, number];
const NAMED: Record<string, RGBA> = { red: [255, 0, 0, 1], white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0] };

export function parseColor(s: string): RGBA {
  s = s.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p[3] ?? 1];
  }
  throw new Error(`can't parse colour ${s}`);
}

/** Paints each layer over the one before it. */
export function composite(layers: string[]): RGBA {
  let [r, g, b] = [0, 0, 0];
  for (const c of layers) {
    const [r2, g2, b2, a] = parseColor(c);
    [r, g, b] = [r2 * a + r * (1 - a), g2 * a + g * (1 - a), b2 * a + b * (1 - a)];
  }
  return [r, g, b, 1];
}

export const lum = ([r, g, b]: RGBA) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

export function contrast(fg: string, bg: string[]): number {
  const back = composite(bg);
  const front = composite([...bg, fg]);
  const [a, b] = [lum(front), lum(back)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

// --------------------------------------------------------- readable pairs ----

/** Text roles, the backgrounds each appears on (as layers), and the minimum contrast. */
const BODY = 4.5; // normal text (WCAG AA)
const SECONDARY = 3; // de-emphasised text, large text, and graphics such as arrows
const SYN = (Object.keys(ROLES) as Role[]).filter((r) => r.startsWith("syn-"));
const QUIET = new Set<Role>(["syn-addr", "syn-bytes", "syn-sym"]);

export type Check = { fg: Role; on: Role[]; min: number; where: string };
export const checks: Check[] = [];
const add = (fgs: Role[], ons: Role[][], min: number, where: string) => {
  for (const fg of fgs) for (const on of ons) checks.push({ fg, on, min, where });
};
const box: Role[] = ["page-bg", "box-bg"];
// disassembly: plain rows, the current instruction, breakpoints
const listingBgs: Role[][] = [box, [...box, "pc-bg"], [...box, "bp-bg"]];
add(SYN.filter((r) => !QUIET.has(r)), listingBgs, BODY, "disassembly");
add(SYN.filter((r) => QUIET.has(r)), listingBgs, SECONDARY, "disassembly");
add(["insn", "insn-label", "note"], listingBgs, BODY, "disassembly, syntax off");
add(["pc-fg"], [[...box, "pc-bg"], [...box, "bp-bg"]], BODY, "current instruction");
add(["bp-fg"], [[...box, "bp-bg"]], BODY, "breakpoint");
// memory dump and registers
const memBgs: Role[][] = [box, [...box, "chg-recent"], [...box, "mem-frame-a"], [...box, "mem-frame-b"], [...box, "mem-frame-a", "chg-recent"]];
add(["page-fg"], memBgs, BODY, "memory / registers");
add(["chg-last-fg"], [[...box, "chg-last"], [...box, "mem-frame-a", "chg-last"]], BODY, "changed by the last step");
add(["retslot"], [box, [...box, "mem-frame-a"], [...box, "mem-frame-b"]], SECONDARY, "saved return address");
add(["retbad-fg"], [[...box, "retbad"]], BODY, "overwritten return address");
// history and call stack
add(["row", "warn", "bad", "status", "syn-label", "syn-reg"], [box], BODY, "history / call stack");
add(["row", "warn", "bad"], [[...box, "cur-row"]], BODY, "current history row");
add(["row-cur"], [[...box, "cur-row"]], BODY, "current history row");
add(["dim"], [box, [...box, "cur-row"]], SECONDARY, "history / call stack");
add(["error-fg", "page-fg"], [box], BODY, "console");
add(["link"], [["page-bg"]], BODY, "links");
// our windows
add(["panel-fg", "heading", "good", "bad"], [["page-bg", "panel"]], BODY, "settings / popups");
add(["muted"], [["page-bg", "panel"]], SECONDARY, "settings hints");
add(["fg"], [["page-bg", "panel", "btn"], ["page-bg", "panel", "btn-hover"]], BODY, "buttons");
add(["input-fg"], [["page-bg", "panel", "input"]], BODY, "text boxes");
add(["accent-fg"], [["page-bg", "accent"]], BODY, "settings title bar");
add(["danger-fg"], [["page-bg", "panel", "danger"], ["page-bg", "panel", "danger-hover"]], BODY, "danger button");
add(["dialog-fg"], [["page-bg", "dialog-bg"]], BODY, "site dialogs");
add(["console-fg"], [["page-bg", "console-bg"]], BODY, "console input");
// box header bars (bold 16px: large text)
add(["box-head-fg"], [["page-bg", "box-gold"], ["page-bg", "box-teal"]], SECONDARY, "box headers");
// graphics drawn on the boxes
add(["good", "bad", "br-fwd-head", "br-back-head", "frame-a", "frame-b", "bp-bar", "pc-bar", "watch"], [box], SECONDARY, "arrows and markers");

