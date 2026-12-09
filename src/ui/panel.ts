import type { Entry } from "../history";
import type { RewindResult, Session } from "../session";
import { OURS, h, setInputValue } from "./dom";
import { REG_NAMES, hex4 } from "./features";
import { layoutToggle } from "./layout";

/** Opaque versions of the change colours, for the legend on the orange header. */
const SWATCH = { last: "#ffbe00", recent: "#5096ff" };

const ROW_WINDOW = 300;

/** One-line description of what produced entry j. */
export function describeEntry(entries: Entry[], j: number): { what: string; chg: string; title: string } {
  const e = entries[j];
  const prev = entries[j - 1];
  let what: string;
  const a = e.meta.action;
  if (e.reason === "step" && prev) {
    const insn = String(prev.meta.next ?? "").replace(/^(?:[0-9a-f]{4} ?)+\s+/i, "").replace(/\s+/g, " ");
    what = `${hex4(prev.regs[0])} ${insn}`;
  } else if (a?.kind === "input") {
    what = `input ${JSON.stringify(String(a.args[0])).slice(0, 24)}`;
  } else {
    what = `${e.reason} → ${hex4(e.regs[0])}`;
  }
  const regs = e.changedRegs.filter((i) => i !== 0).map((i) => `${REG_NAMES[i]}=${hex4(e.regs[i])}`);
  const n = e.memDiff.addrs.length;
  if (n) {
    const first = e.memDiff.addrs[0];
    regs.push(n === 1 ? `[${hex4(first)}]` : `[${hex4(first)}…]×${n}`);
  }
  if (e.meta.badReturn) regs.push(`⚠ ret to ${hex4(e.meta.badReturn.actual)}, expected ${hex4(e.meta.badReturn.expected)}`);
  const title = [
    `#${e.seq} ${e.reason}, cycles ${e.meta.steps ?? "?"}`,
    `next: ${e.meta.next ?? "?"}`,
    REG_NAMES.map((r, i) => `${r} ${hex4(e.regs[i])}`).join("  "),
  ].join("\n");
  return { what, chg: regs.join(" "), title };
}

/**
 * The history box: back/forward controls, a timeline slider, and a clickable
 * list of steps. Clicking anywhere rewinds the CPU to that point.
 */
export class HistoryPanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private slider: HTMLInputElement;
  private pos: HTMLElement;
  private status: HTMLElement;
  private btns: HTMLButtonElement[];
  private renderedKey = "";

  constructor(
    private session: Session,
    headerExtras: Node[] = [],
  ) {
    const btn = (label: string, title: string, fn: () => void) => h("button", { type: "button", title, onClick: fn }, label);
    this.btns = [
      btn("⏮", "Back to start (reset point)", () => this.go(0)),
      btn("◀", "Step back  (Alt+[  or console: back)", () => this.go(this.session.history.cursor - 1)),
      btn("▶", "Step forward  (Alt+]  or console: fwd)", () => this.go(this.session.history.cursor + 1)),
      btn("⏭", "Forward to newest", () => this.go(this.session.history.length - 1)),
    ];
    this.slider = h("input", { type: "range", min: "0", max: "0", value: "0", title: "Timeline" });
    this.slider.addEventListener("input", () => (this.pos.textContent = this.posText(+this.slider.value)));
    this.slider.addEventListener("change", () => this.go(+this.slider.value));
    this.pos = h("span", { class: "mcplus-pos" });
    this.status = h("div", { class: "mcplus-status" });
    this.list = h("div", { class: "mcplus-list", role: "listbox", "aria-label": "Execution history" });
    this.list.addEventListener("click", (ev) => {
      const row = (ev.target as Element).closest<HTMLElement>("[data-i]");
      if (row) this.go(+row.dataset.i!);
    });
    const legend = h(
      "small",
      {},
      h("span", { class: "mcplus-legend", style: `background:${SWATCH.last}` }),
      "last step",
      h("span", { class: "mcplus-legend", style: `background:${SWATCH.recent}` }),
      "before",
    );
    this.el = h(
      "div",
      { class: "gold-box mcplus-box mcplus-history", [OURS]: "" },
      h("h2", { class: "h2hide" }, h("span", {}, "History"), h("span", {}, legend, layoutToggle(), ...headerExtras)),
      h("div", { class: "mcplus-controls" }, ...this.btns, this.slider, this.pos),
      this.status,
      this.list,
    );
    session.history.subscribe(() => this.render());
    this.render();
  }

  /** Insert under the "Current Instruction" box if not already there. */
  mount(): boolean {
    if (this.el.isConnected) return true;
    const anchor = document.querySelector(".gold-box.smaller2");
    if (!anchor?.parentElement) return false;
    anchor.after(this.el);
    this.render(true);
    return true;
  }

  go(i: number) {
    const s = this.session;
    if (s.history.length === 0) return;
    const r = s.rewind(i);
    this.showResult(r);
    this.render(true);
  }

  showResult(r: RewindResult) {
    if (!r.ok) {
      this.status.textContent = `Can't rewind: ${r.reason}`;
      this.status.className = "mcplus-status warn";
    } else if (r.mode === "patch") {
      this.status.textContent = "Restored registers + memory (cycle count / RNG not restored)";
      this.status.className = "mcplus-status warn";
      this.status.title = "Exact replay wasn't possible (e.g. history was trimmed or the level uses random numbers).";
    } else {
      this.status.textContent = "Rewound exactly (replayed from reset)";
      this.status.className = "mcplus-status";
      this.status.title = "";
    }
  }

  private posText(i: number) {
    const hh = this.session.history;
    if (hh.length === 0) return "–";
    const e = hh.entries[i];
    return `#${e.seq} / ${hh.latest!.seq}`;
  }

  render(force = false) {
    const hh = this.session.history;
    const n = hh.length;
    const key = `${n}:${hh.cursor}:${hh.latest?.seq}`;
    if (!force && key === this.renderedKey) return;
    this.renderedKey = key;
    const can = this.session.canRewind();
    this.btns[0].disabled = this.btns[1].disabled = !can || hh.cursor <= 0;
    this.btns[2].disabled = this.btns[3].disabled = !can || hh.atLatest;
    this.slider.max = String(Math.max(0, n - 1));
    this.slider.value = String(Math.max(0, hh.cursor));
    this.slider.disabled = !can || n < 2;
    this.pos.textContent = this.posText(Math.max(0, hh.cursor));
    if (n === 0) this.status.textContent = "Waiting for the CPU…";
    else if (hh.atLatest && this.status.textContent?.startsWith("Waiting")) this.status.textContent = "";

    // rows: a window around the cursor, newest at the bottom
    const lo = Math.max(0, Math.min(hh.cursor - ROW_WINDOW / 2, n - ROW_WINDOW));
    const hi = Math.min(n, lo + ROW_WINDOW);
    const frag = document.createDocumentFragment();
    for (let j = lo; j < hi; j++) {
      const d = describeEntry(hh.entries, j);
      const cls = "mcplus-row" + (j === hh.cursor ? " cur" : j > hh.cursor ? " future" : "");
      frag.append(
        h(
          "div",
          { class: cls, "data-i": String(j), title: d.title, role: "option" },
          h("span", { class: "seq" }, `#${hh.entries[j].seq}`),
          h("span", { class: "what" }, d.what),
          h("span", { class: "chg" + (hh.entries[j].meta.badReturn ? " bad" : "") }, d.chg),
        ),
      );
    }
    this.list.replaceChildren(frag);
    const cur = this.list.querySelector<HTMLElement>(".cur");
    if (cur) {
      const top = cur.offsetTop - this.list.offsetTop;
      if (top < this.list.scrollTop || top > this.list.scrollTop + this.list.clientHeight - 18)
        this.list.scrollTop = top - this.list.clientHeight / 2;
    }
  }
}

/**
 * Keyboard shortcuts (Alt+[ / Alt+]) and debugger console commands
 * ("back [n]", "fwd [n]", "history") handled before the site sees them.
 */
export function installShortcuts(panel: HistoryPanel, session: Session) {
  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.code === "BracketLeft" || ev.code === "BracketRight")) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        panel.go(session.history.cursor + (ev.code === "BracketLeft" ? -1 : 1));
        return;
      }
      if (ev.key !== "Enter") return;
      const input = ev.target as HTMLInputElement;
      if (!input?.closest?.(".textentrywrap")) return;
      const m = /^\s*(back|rewind|rw|fwd|forward|ff)(?:\s+([0-9a-f]+))?\s*$/i.exec(input.value);
      if (!m) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const n = m[2] ? parseInt(m[2], 16) : 1;
      const dir = /^(back|rewind|rw)$/i.test(m[1]) ? -1 : 1;
      panel.go(session.history.cursor + dir * n);
      setInputValue(input, "");
    },
    true,
  );
}
