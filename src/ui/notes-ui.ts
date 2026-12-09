/**
 * Comments on instructions:
 *   ; / Alt+;  comment the instruction under the mouse
 *   (Alt+ works while the debugger console has focus; plain ; doesn't)
 *   right-click  menu with the same action (shift+right-click: browser menu)
 *   console: comment / notes commands
 *
 * Comments are drawn with a CSS pseudo-element, so the site's row text is
 * never changed.
 */
import type { Notes } from "../notes";
import { OURS, h, isOurs, setInputValue } from "./dom";

const hex4 = (n: number) => (n & 0xffff).toString(16).padStart(4, "0");

function setAttr(el: Element, name: string, v: string | undefined) {
  if (v) {
    if (el.getAttribute(name) !== v) el.setAttribute(name, v);
  } else if (el.hasAttribute(name)) el.removeAttribute(name);
}

/** Instruction address of a listing row ("4458:  ..."), if it is one. */
const rowAddr = (text: string) => {
  const m = /^([0-9a-f]{4}):/i.exec(text);
  return m ? parseInt(m[1], 16) : undefined;
};

/** Shows comments on the listing rows and the current-instruction box. */
export function applyComments(notes: Notes, pc: number | undefined) {
  const show = (el: Element, addr: number | undefined) => {
    const c = addr === undefined ? undefined : notes.comment(addr);
    setAttr(el, "data-mcplus-comment", c);
    setAttr(el, "title", c && `; ${c}`); // full text when the column cuts it off
  };
  for (const pre of document.querySelectorAll("#asmbox .insn pre")) show(pre, rowAddr(pre.textContent ?? ""));
  const cur = document.getElementById("insndecoded");
  if (cur) show(cur, pc);
}

/** Code address of the listing row or current-instruction box at (x, y). */
export function addrAt(x: number, y: number, pc: number | undefined): number | undefined {
  const el = document.elementFromPoint(x, y)?.closest("#asmbox .insn, #insndecoded");
  if (!el || isOurs(el)) return undefined;
  if (el.id === "insndecoded") return pc;
  return rowAddr(el.textContent ?? "");
}

export interface NotesUi {
  notes(): Notes;
  pc(): number | undefined;
  print(text: string): void;
}

function promptComment(addr: number, ui: NotesUi) {
  const notes = ui.notes();
  const v = window.prompt(`Comment for ${hex4(addr)} (empty to remove):`, notes.comment(addr) ?? "");
  if (v !== null) notes.setComment(addr, v);
}

let menu: HTMLElement | null = null;
function closeMenu() {
  menu?.remove();
  menu = null;
}

function showMenu(x: number, y: number, addr: number, ui: NotesUi) {
  closeMenu();
  const notes = ui.notes();
  const c = notes.comment(addr);
  const items: [string, () => void][] = [[`${c ? "Edit comment" : "Comment"} at ${hex4(addr)}…   Alt+;`, () => promptComment(addr, ui)]];
  if (c) items.push(["Remove comment", () => notes.setComment(addr, "")]);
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
      if (ev.code !== "Semicolon" || ev.ctrlKey || ev.metaKey) return;
      if (!ev.altKey && editable(ev.target)) return;
      const addr = mx >= 0 ? addrAt(mx, my, ui.pc()) : undefined;
      if (addr === undefined) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      promptComment(addr, ui);
    },
    true,
  );

  document.addEventListener("contextmenu", (ev) => {
    if (ev.shiftKey) return;
    const addr = addrAt(ev.clientX, ev.clientY, ui.pc());
    if (addr === undefined) return;
    ev.preventDefault();
    showMenu(ev.clientX, ev.clientY, addr, ui);
  });
  document.addEventListener("mousedown", (ev) => {
    if (menu && !menu.contains(ev.target as Node)) closeMenu();
  });
  window.addEventListener("blur", closeMenu);
  document.addEventListener("scroll", closeMenu, true);

  installCommands(ui);
}

/** Runs a console command; returns the reply, or null if it isn't one of ours. */
export function runCommand(line: string, notes: Notes): string | null {
  const m = /^\s*(comment|notes)\b\s*(.*)$/i.exec(line);
  if (!m) return null;
  const rest = m[2].trim();
  try {
    if (m[1].toLowerCase() === "notes") {
      const sub = rest.split(/\s+/)[0]?.toLowerCase() ?? "";
      if (sub === "export") return notes.export();
      if (sub === "import") {
        notes.import(rest.slice(6).trim());
        return "   Comments imported.";
      }
      if (sub === "clear") {
        if (!window.confirm("Remove all comments for this level?")) return "   Cancelled.";
        notes.import("{}");
        return "   Comments cleared.";
      }
      if (notes.empty) return "   No comments yet. Hover an instruction and press Alt+; (or right-click it).";
      return Object.entries(notes.data.comments)
        .sort()
        .map(([k, v]) => `   ${k}  ; ${v}`)
        .join("\n");
    }
    const [where, ...words] = rest.split(/\s+/);
    if (!where || !/^(0x)?[0-9a-f]{1,4}$/i.test(where)) return "   Usage: comment <hex addr> [text]   (no text removes it)";
    const addr = parseInt(where.replace(/^0x/i, ""), 16);
    notes.setComment(addr, words.join(" "));
    return words.length ? `   Commented ${hex4(addr)}.` : `   Removed comment at ${hex4(addr)}.`;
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
      const reply = runCommand(input.value, ui.notes());
      if (reply === null) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ui.print(`> ${input.value.trim()}\n${reply}`);
      setInputValue(input, "");
    },
    true,
  );
}
