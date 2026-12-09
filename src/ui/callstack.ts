import { locate, parseListing, symbolize, viewFrames, type FrameView, type Listing } from "../frames";
import type { Session } from "../session";
import { OURS, h } from "./dom";
import { origText } from "./notes-ui";
import { REG_NAMES, forEachVisibleByte, hex4, setHighlight } from "./features";

/** Reads the disassembly listing from the page (cached until it changes). */
export class ListingReader {
  private key = "";
  listing: Listing | null = null;

  read(): Listing | null {
    const box = document.getElementById("asmbox");
    if (!box) return this.listing;
    const rows = box.querySelectorAll(".insn pre");
    const key = rows.length + ":" + (box.textContent?.length ?? 0);
    if (key !== this.key) {
      this.key = key;
      this.listing = parseListing(
        [...rows].map((r) => origText(r)),
        [...box.querySelectorAll(".insnlabel pre")].map((r) => origText(r)),
      );
    }
    return this.listing;
  }
}

/** Frames for the history entry the CPU is at, or [] if unknown. */
export function currentFrames(session: Session): FrameView[] {
  const h = session.history;
  const cur = h.current;
  if (!cur) return [];
  return viewFrames(session.listing, cur.meta.frames ?? [], cur.regs, h.memoryAt(h.cursor));
}

/** "main frame (#1) +0x4" for a stack address, or "" if it isn't in a frame. */
export function describeStackAddr(views: FrameView[], addr: number): string {
  const loc = locate(views, addr);
  if (!loc) return "";
  return `→ ${loc.frame.fn} frame (#${loc.frame.depth}) +0x${loc.offset.toString(16)}`;
}

/**
 * The call stack box: one row per frame (innermost first) plus which
 * registers point into which frame. Clicking a frame shows its code in the
 * disassembly and its bytes in the memory dump.
 */
export class CallStackBox {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private regsLine: HTMLElement;
  private summary: HTMLElement;
  private key = "";

  constructor(private session: Session) {
    this.summary = h("small", {});
    this.body = h("div", { class: "mcplus-frames", role: "list", "aria-label": "Call stack" });
    this.regsLine = h("div", { class: "mcplus-frame-regs" });
    this.el = h(
      "div",
      { class: "gold-box mcplus-box mcplus-callstack", [OURS]: "" },
      h("h2", { class: "h2hide" }, h("span", {}, "Call Stack"), this.summary),
      this.body,
      this.regsLine,
    );
    this.body.addEventListener("click", (ev) => {
      const row = (ev.target as Element).closest<HTMLElement>("[data-depth]");
      if (row) this.reveal(+row.dataset.depth!);
    });
  }

  mount(after: Element | null): boolean {
    if (this.el.isConnected) return true;
    if (!after?.parentElement) return false;
    after.after(this.el);
    this.key = "";
    return true;
  }

  private views: FrameView[] = [];

  render(views: FrameView[]) {
    this.views = views;
    const cur = this.session.history.current;
    const key = JSON.stringify(views) + (cur?.regs.join(",") ?? "");
    if (key === this.key) return;
    this.key = key;
    const exact = views.every((v) => v.exact);
    this.summary.textContent = views.length ? `${views.length} frame${views.length > 1 ? "s" : ""}${exact ? "" : " · ~ = found by scanning"}` : "";
    const rows = views.map((v) => {
      const range = v.hi > v.lo ? `${hex4(v.lo)}–${hex4(v.hi - 1)} (${v.hi - v.lo} B)` : "empty";
      const kids: (Node | string)[] = [
        h("span", { class: "d" }, `#${v.depth}`),
        h("span", { class: "fn" }, (v.exact ? "" : "~") + v.fn),
        h("span", { class: "at" }, `${v.depth === 0 ? "pc" : "at"} ${hex4(v.at)}`),
        h("span", { class: "rng" }, range),
      ];
      const row = h("div", { class: "mcplus-frame" + (v.clobbered !== undefined ? " bad" : ""), "data-depth": String(v.depth), role: "listitem" }, ...kids);
      if (v.retSlot !== undefined) {
        const ret =
          v.clobbered !== undefined
            ? `⚠ return address at [${hex4(v.retSlot)}] overwritten: ${hex4(v.clobbered)}, was ${hex4(v.retAddr!)}`
            : `returns to ${symbolize(this.session.listing, v.retAddr!)} (${hex4(v.retAddr!)}) via [${hex4(v.retSlot)}]`;
        row.title = `${v.exact ? "Seen being called" : "Found by scanning the stack for return addresses"}${v.callSite !== undefined ? `; called from ${hex4(v.callSite)}` : ""}`;
        return [row, h("div", { class: "mcplus-frame-ret" + (v.clobbered !== undefined ? " bad" : "") }, ret)];
      }
      row.title = "Outermost frame";
      return [row];
    });
    this.body.replaceChildren(...rows.flat());
    if (!views.length) this.body.append(h("div", { class: "mcplus-frame-ret" }, "No stack yet (sp not set)."));

    // registers pointing into the stack
    const notes: string[] = [];
    if (cur) {
      for (let i = 1; i < 16; i++) {
        if (i === 2 || i === 3) continue;
        const loc = locate(views, cur.regs[i]);
        if (loc) notes.push(`${REG_NAMES[i]}→#${loc.frame.depth}+${loc.offset.toString(16)}`);
      }
    }
    this.regsLine.textContent = notes.length ? notes.join("  ") : "";
    this.regsLine.title = "Registers that point into a stack frame (frame #, offset from the frame's lowest address)";
  }

  /** Scroll the disassembly to the frame's code and the memory dump to its bytes. */
  reveal(depth: number) {
    const v = this.views[depth];
    if (!v) return;
    const target = v.depth === 0 ? v.at : this.views[depth - 1]?.callSite ?? v.at;
    const box = document.getElementById("asmbox");
    let row: HTMLElement | null = null;
    for (let a = target; a >= target - 6 && !row; a -= 2) row = document.getElementById(`insn${hex4(a & 0xffff)}`);
    if (box && row) box.scrollTop = row.offsetTop - box.clientHeight / 2;
    scrollMemoryTo(this.session, v.lo);
  }
}

/** Scroll the (virtualised, 18px-per-line) memory dump to the line holding addr. */
export function scrollMemoryTo(session: Session, addr: number) {
  const box = document.getElementById("memorybox");
  const cpu = session.cpu;
  if (!box || !cpu) return;
  try {
    const lines: { addr: number }[] = session.emu.call("msp430_renderable_memory", cpu).lines;
    let idx = 0;
    for (let i = 0; i < lines.length; i++) if (lines[i].addr <= addr) idx = i;
    box.scrollTop = Math.max(0, idx * 18 - 36);
  } catch {
    /* emulator not ready */
  }
}

/** Shade stack bytes by frame and mark return-address slots in the memory dump. */
export function refreshFrameMemory(views: FrameView[]) {
  const a: Range[] = [];
  const b: Range[] = [];
  const slot: Range[] = [];
  const bad: Range[] = [];
  if (views.length) {
    const lo = Math.min(...views.map((v) => v.lo));
    const hi = Math.max(...views.map((v) => v.hi));
    const slots = new Map<number, boolean>();
    for (const v of views) if (v.retSlot !== undefined) for (const x of [v.retSlot, v.retSlot + 1]) slots.set(x, v.clobbered !== undefined);
    forEachVisibleByte((addr, ranges) => {
      if (addr < lo || addr >= hi) return;
      const v = views.find((f) => addr >= f.lo && addr < f.hi);
      if (!v) return;
      const r = ranges();
      if (slots.has(addr)) (slots.get(addr) ? bad : slot).push(...r);
      else (v.depth % 2 ? b : a).push(...r);
    });
  }
  setHighlight("mc-frame-a", a, 0);
  setHighlight("mc-frame-b", b, 0);
  setHighlight("mc-retslot", slot, 0);
  setHighlight("mc-retbad", bad, 3);
}
