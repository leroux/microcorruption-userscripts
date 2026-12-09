/**
 * Puts user names and comments into the page and lets you edit them:
 *   N / Alt+N  rename whatever is under the mouse (operand, label, row, memory byte)
 *   ; / Alt+;  comment the instruction under the mouse
 *   (Alt+ works while the debugger console has focus; plain keys don't)
 *   right-click  menu with the same actions (shift+right-click: browser menu)
 *   console: name / comment / notes commands
 *
 * Renames rewrite the text of the site's <pre> rows in place. The original
 * text is kept (origText) so everything that parses the listing still sees
 * the site's own disassembly. Comments and names for unlabelled code
 * addresses are drawn with CSS pseudo-elements, so the text stays parseable.
 */
import { annotateInsn, annotateRow, describeTarget, spanAt, type Ctx, type Notes, type Span, type Target } from "../notes";
import { memColumns } from "./asm";
import { OURS, h, isOurs, setInputValue, textRange } from "./dom";

interface RowState {
  orig: string;
  shown: string;
  spans: Span[];
  addr?: number;
  label?: boolean;
}
const rows = new WeakMap<Element, RowState>();

const hex4 = (n: number) => (n & 0xffff).toString(16).padStart(4, "0");

/** The site's own text for a row we may have rewritten. */
export function origText(el: Element): string {
  const cur = el.textContent ?? "";
  const s = rows.get(el);
  return s && s.shown === cur ? s.orig : cur;
}

function setText(el: Element, text: string) {
  const n = el.firstChild;
  // Keep React's text node: React updates it in place when the row changes.
  if (n && n.nodeType === Node.TEXT_NODE && !n.nextSibling) (n as Text).nodeValue = text;
  else el.textContent = text;
}

function setAttr(el: Element, name: string, v: string | undefined) {
  if (v) {
    if (el.getAttribute(name) !== v) el.setAttribute(name, v);
  } else if (el.hasAttribute(name)) el.removeAttribute(name);
}

/** Rewrites the listing and current-instruction box; returns ranges of user names. */
export function applyNotes(ctx: Ctx, pc: number | undefined): Range[] {
  const named: Range[] = [];
  const labelAddrs = new Set(ctx.listing.labels.map((l) => l.addr));
  const apply = (el: Element, a: { text: string; spans: Span[] }, st: Omit<RowState, "shown" | "spans">, comment?: string, label?: string) => {
    if ((el.textContent ?? "") !== a.text) setText(el, a.text);
    rows.set(el, { ...st, shown: a.text, spans: a.spans });
    setAttr(el, "data-mcplus-comment", comment);
    setAttr(el, "title", comment && `; ${comment}`); // full text when the column cuts it off
    setAttr(el, "data-mcplus-label", label);
    for (const s of a.spans) {
      if (!s.named || (s.start === 0 && s.end === a.text.length && !st.label)) continue;
      const r = textRange(el, s.start, s.end);
      if (r) named.push(r);
    }
  };

  const box = document.getElementById("asmbox");
  if (box) {
    for (const pre of box.querySelectorAll("pre")) {
      if (isOurs(pre)) continue;
      const orig = origText(pre);
      const a = annotateRow(orig, ctx);
      const insn = a.addr !== undefined && !a.label;
      apply(
        pre,
        a,
        { orig, addr: a.addr, label: a.label },
        insn ? ctx.notes.comment(a.addr!) : undefined,
        insn && !labelAddrs.has(a.addr!) ? ctx.notes.name(a.addr!) : undefined,
      );
    }
  }
  const cur = document.getElementById("insndecoded");
  if (cur && pc !== undefined) {
    const orig = origText(cur);
    apply(cur, annotateInsn(orig, pc, ctx), { orig, addr: pc }, ctx.notes.comment(pc));
  }
  return named;
}

/** Ranges of memory-dump bytes that start a named address. */
export function namedMemoryRanges(notes: Notes): Range[] {
  const out: Range[] = [];
  if (!Object.keys(notes.data.names).length) return out;
  for (const pre of document.querySelectorAll("#memorybox pre")) {
    const text = pre.textContent ?? "";
    const cols = memColumns(text);
    if (!cols) continue;
    const base = parseInt(text.slice(0, 4), 16);
    const here: string[] = [];
    for (let b = 0; b < 16; b++) {
      const n = notes.name(base + b);
      if (!n) continue;
      here.push(`${hex4(base + b)} ${n}`);
      for (const [s, e] of [cols.hex(b), cols.ascii(b)]) {
        const r = textRange(pre, s, e);
        if (r) out.push(r);
      }
    }
    setAttr(pre, "title", here.join("\n") || undefined);
  }
  return out;
}

// ---------------------------------------------------------- hit testing ----

export interface Hit {
  where: "asm" | "insn" | "mem";
  /** What N renames. */
  target?: Target;
  /** Code address that ; comments. */
  addr?: number;
}

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const d = document as any;
  if (d.caretPositionFromPoint) {
    const p = d.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  if (d.caretRangeFromPoint) {
    const r: Range | null = d.caretRangeFromPoint(x, y);
    return r ? { node: r.startContainer, offset: r.startOffset } : null;
  }
  return null;
}

export function hitAt(x: number, y: number): Hit | null {
  const under = document.elementFromPoint(x, y);
  const el = under?.closest("#asmbox pre, #insndecoded, #memorybox pre");
  if (!el || isOurs(el)) return null;
  const c = caretAt(x, y);
  const off = c && el.contains(c.node) ? c.offset : -1;
  if (el.closest("#memorybox")) {
    const text = el.textContent ?? "";
    const cols = memColumns(text);
    if (!cols || off < 0) return null;
    const base = parseInt(text.slice(0, 4), 16);
    for (let b = 0; b < 16; b++) {
      for (const [s, e] of [cols.hex(b), cols.ascii(b)]) {
        if (off >= s && off < e) return { where: "mem", target: { kind: "addr", addr: (base + b) & 0xffff } };
      }
    }
    return null;
  }
  const st = rows.get(el);
  if (!st || st.shown !== el.textContent) return null;
  const where = el.id === "insndecoded" ? "insn" : "asm";
  const span = off >= 0 ? spanAt(st.spans, off) : undefined;
  const target = span?.target ?? (st.addr !== undefined ? ({ kind: "addr", addr: st.addr } as Target) : undefined);
  return { where, target, addr: st.label ? undefined : st.addr };
}

// --------------------------------------------------------------- editing ----

export interface NotesUi {
  ctx(): Ctx;
  print(text: string): void;
}

function promptRename(t: Target, ui: NotesUi) {
  const ctx = ui.ctx();
  const base = `Name for ${describeTarget(t, ctx)} (empty to remove):`;
  let msg = base;
  for (;;) {
    const v = window.prompt(msg, ctx.notes.nameOf(t) ?? "");
    if (v === null) return;
    try {
      ctx.notes.rename(t, v);
      return;
    } catch (e) {
      msg = `${(e as Error).message}\n\n${base}`;
    }
  }
}

function promptComment(addr: number, ui: NotesUi) {
  const ctx = ui.ctx();
  const v = window.prompt(`Comment for ${describeTarget({ kind: "addr", addr }, ctx)} (empty to remove):`, ctx.notes.comment(addr) ?? "");
  if (v !== null) ctx.notes.setComment(addr, v);
}

let menu: HTMLElement | null = null;
function closeMenu() {
  menu?.remove();
  menu = null;
}

function showMenu(x: number, y: number, hit: Hit, ui: NotesUi) {
  closeMenu();
  const ctx = ui.ctx();
  const items: [string, () => void][] = [];
  const t = hit.target;
  if (t) {
    const named = ctx.notes.nameOf(t);
    items.push([`${named ? "Rename" : "Name"} ${describeTarget(t, ctx)}…   Alt+N`, () => promptRename(t, ui)]);
    if (named) items.push([`Remove name "${named}"`, () => ctx.notes.rename(t, "")]);
  }
  if (hit.addr !== undefined) {
    const a = hit.addr;
    const c = ctx.notes.comment(a);
    items.push([`${c ? "Edit comment" : "Comment"} at ${hex4(a)}…   Alt+;`, () => promptComment(a, ui)]);
    if (c) items.push(["Remove comment", () => ctx.notes.setComment(a, "")]);
  }
  if (!items.length) return;
  menu = h("div", { class: "mcplus-menu", role: "menu", [OURS]: "" });
  for (const [label, fn] of items) {
    menu.append(
      h(
        "button",
        {
          role: "menuitem",
          onclick: (ev: Event) => {
            ev.stopPropagation();
            closeMenu();
            fn();
          },
        },
        label,
      ),
    );
  }
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - r.width - 4)}px`;
  menu.style.top = `${Math.min(y, innerHeight - r.height - 4)}px`;
  (menu.firstElementChild as HTMLElement | null)?.focus();
}

const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName));

export function installNotesUi(ui: NotesUi) {
  let mx = -1;
  let my = -1;
  document.addEventListener(
    "mousemove",
    (e) => {
      mx = e.clientX;
      my = e.clientY;
    },
    { passive: true },
  );

  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Escape" && menu) {
        closeMenu();
        return;
      }
      // Plain N / ; when no text field has focus; Alt+N / Alt+; also while
      // typing in the debugger console (which usually has focus).
      if (ev.ctrlKey || ev.metaKey) return;
      if (!ev.altKey && editable(ev.target)) return;
      const comment = ev.code === "Semicolon";
      if (ev.code !== "KeyN" && !comment) return;
      const hit = mx >= 0 ? hitAt(mx, my) : null;
      if (!hit) return;
      if (comment ? hit.addr === undefined : !hit.target) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (comment) promptComment(hit.addr!, ui);
      else promptRename(hit.target!, ui);
    },
    true,
  );

  document.addEventListener("contextmenu", (ev) => {
    if (ev.shiftKey) return;
    const hit = hitAt(ev.clientX, ev.clientY);
    if (!hit) return;
    ev.preventDefault();
    showMenu(ev.clientX, ev.clientY, hit, ui);
  });
  document.addEventListener("mousedown", (ev) => {
    if (menu && !menu.contains(ev.target as Node)) closeMenu();
  });
  window.addEventListener("blur", closeMenu);
  document.addEventListener("scroll", closeMenu, true);

  installCommands(ui);
}

// -------------------------------------------------------------- commands ----

/** Resolve "2400", "password", "main" or "main:-0x4(r4)" to a target. */
export function parseWhere(s: string, ctx: Ctx): Target | null {
  const loc = /^([^:]+):(-?0x[0-9a-f]+\((?:sp|r4)\))$/i.exec(s);
  if (loc) {
    const fn = parseWhere(loc[1], ctx);
    if (!fn || fn.kind !== "addr") return null;
    return { kind: "local", fn: fn.addr, operand: loc[2].toLowerCase() };
  }
  const byName = ctx.notes.addrOf(s) ?? ctx.listing.labels.find((l) => l.name === s)?.addr;
  if (byName !== undefined) return { kind: "addr", addr: byName };
  if (/^(0x)?[0-9a-f]{1,4}$/i.test(s)) return { kind: "addr", addr: parseInt(s.replace(/^0x/i, ""), 16) };
  // a local by its name, e.g. "unlock_flag"
  for (const [k, v] of Object.entries(ctx.notes.data.locals)) {
    if (v === s) {
      const [fn, operand] = k.split(":");
      return { kind: "local", fn: parseInt(fn, 16), operand };
    }
  }
  return null;
}

/** Runs a console command; returns the reply, or null if it isn't one of ours. */
export function runCommand(line: string, ctx: Ctx): string | null {
  const m = /^\s*(name|rename|comment|notes)\b\s*(.*)$/i.exec(line);
  if (!m) return null;
  const cmd = m[1].toLowerCase();
  const rest = m[2].trim();
  const notes = ctx.notes;
  try {
    if (cmd === "notes") {
      const sub = rest.split(/\s+/)[0]?.toLowerCase() ?? "";
      if (sub === "export") return notes.export();
      if (sub === "import") {
        notes.import(rest.slice(6).trim());
        return "   Notes imported.";
      }
      if (sub === "clear") {
        if (!window.confirm("Remove all names and comments for this level?")) return "   Cancelled.";
        notes.import("{}");
        return "   Notes cleared.";
      }
      if (notes.empty) return "   No names or comments yet. Hover the listing and press Alt+N (name) or Alt+; (comment), or right-click.";
      const lines: string[] = [];
      for (const [k, v] of Object.entries(notes.data.names).sort()) lines.push(`   ${k}  ${v}`);
      for (const [k, v] of Object.entries(notes.data.locals).sort()) {
        const [fn, op] = k.split(":");
        lines.push(`   ${describeTarget({ kind: "local", fn: parseInt(fn, 16), operand: op }, ctx)}  ${v}`);
      }
      for (const [k, v] of Object.entries(notes.data.comments).sort()) lines.push(`   ${k}  ; ${v}`);
      return lines.join("\n");
    }
    const [where, ...words] = rest.split(/\s+/);
    if (!where) {
      return cmd === "comment"
        ? "   Usage: comment <addr|name> [text]   (no text removes it)"
        : "   Usage: name <addr|name|fn:-0x4(r4)> [new_name]   (no new name removes it)";
    }
    const t = parseWhere(where, ctx);
    if (!t) return `   Don't know "${where}". Use a hex address, a name, or function:-0x4(r4).`;
    if (cmd === "comment") {
      if (t.kind !== "addr") return "   Comments go on addresses, not stack variables.";
      notes.setComment(t.addr, words.join(" "));
      return words.length ? `   Commented ${hex4(t.addr)}.` : `   Removed comment at ${hex4(t.addr)}.`;
    }
    const desc = describeTarget(t, ctx);
    notes.rename(t, words[0] ?? "");
    return words[0] ? `   Named ${desc} "${words[0]}".` : `   Removed name of ${desc}.`;
  } catch (e) {
    return `   ${(e as Error).message}`;
  }
}

function installCommands(ui: NotesUi) {
  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key !== "Enter") return;
      const input = ev.target as HTMLInputElement;
      if (!input?.closest?.(".textentrywrap")) return;
      const reply = runCommand(input.value, ui.ctx());
      if (reply === null) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ui.print(`> ${input.value.trim()}\n${reply}`);
      setInputValue(input, "");
    },
    true,
  );
}
