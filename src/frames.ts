/**
 * Call-stack (frame) tracking for MSP430.
 *
 * A `call` pushes the return address (the address right after the call
 * instruction) and jumps; `ret` pops it. We keep a list of frames, each
 * identified by the stack slot holding its return address:
 *   - exact frames are pushed when we see a single-stepped `call` happen;
 *   - scanned frames are found after transitions we couldn't watch
 *     instruction by instruction (continue, step over, ...), by looking for
 *     stack words that point just after a `call` in the listing.
 * A frame whose slot no longer holds the return address it was pushed with
 * has been clobbered (e.g. by a buffer overflow).
 */

export interface ListingInsn {
  addr: number;
  /** Length in bytes. */
  len: number;
  mnemonic: string;
  text: string;
}

export interface Label {
  addr: number;
  name: string;
}

export interface Listing {
  insns: Map<number, ListingInsn>;
  /** Sorted by address. */
  labels: Label[];
  /** Initial stack pointer (from `mov #X, sp` in the startup code). */
  stackTop: number;
}

export interface FrameRec {
  /** Stack address holding this frame's return address. */
  retSlot: number;
  /** Return address pushed by the call (what the slot should hold). */
  retAddr: number;
  /** Address of the call instruction, if known. */
  callSite?: number;
  /** Seen being pushed (true) or inferred by scanning the stack (false). */
  exact: boolean;
}

const ROW = /^([0-9a-f]{4}):\s{2}((?:[0-9a-f]{4} ?){1,3})\s+([a-z]+(?:\.[bw])?)/i;

export function parseListing(rows: string[], labelRows: string[]): Listing {
  const insns = new Map<number, ListingInsn>();
  let stackTop = 0x4400;
  let sawTop = false;
  for (const text of rows) {
    const m = ROW.exec(text);
    if (!m) continue;
    const addr = parseInt(m[1], 16);
    const len = m[2].trim().split(/\s+/).length * 2;
    const mnemonic = m[3].toLowerCase();
    insns.set(addr, { addr, len, mnemonic, text });
    const sp = /mov\s+#0x([0-9a-f]+),\s*sp\b/i.exec(text);
    if (sp && !sawTop) {
      stackTop = parseInt(sp[1], 16);
      sawTop = true;
    }
  }
  const labels: Label[] = [];
  for (const t of labelRows) {
    const m = /^([0-9a-f]{4})\s+(?:<([^>]+)>|(\S+?):?\s*$)/i.exec(t.trim());
    if (m) labels.push({ addr: parseInt(m[1], 16), name: m[2] ?? m[3] });
  }
  labels.sort((a, b) => a.addr - b.addr);
  return { insns, labels, stackTop };
}

export const EMPTY_LISTING: Listing = { insns: new Map(), labels: [], stackTop: 0x4400 };

/** "main+0x32" for an address inside a labelled function. */
export function symbolize(l: Listing, addr: number): string {
  let best: Label | undefined;
  for (const lab of l.labels) {
    if (lab.addr <= addr) best = lab;
    else break;
  }
  if (!best || best.name.startsWith(".")) return addr.toString(16).padStart(4, "0");
  const off = addr - best.addr;
  return off ? `${best.name}+0x${off.toString(16)}` : best.name;
}

export function functionAt(l: Listing, addr: number): Label | undefined {
  let best: Label | undefined;
  for (const lab of l.labels) {
    if (lab.addr <= addr) best = lab;
    else break;
  }
  return best;
}

/** The call instruction a return address returns to, if any. */
export function callBefore(l: Listing, retAddr: number): ListingInsn | undefined {
  for (const back of [4, 2, 6]) {
    const i = l.insns.get((retAddr - back) & 0xffff);
    if (i && i.len === back && i.mnemonic === "call") return i;
  }
  return undefined;
}

export const word = (mem: Uint8Array, a: number) => mem[a & 0xffff] | (mem[(a + 1) & 0xffff] << 8);

/** Stack words in [from, to) that look like return addresses. */
export function scanStack(l: Listing, mem: Uint8Array, from: number, to: number): FrameRec[] {
  const out: FrameRec[] = [];
  for (let a = from & ~1; a + 1 < to; a += 2) {
    const w = word(mem, a);
    const call = callBefore(l, w);
    if (call) out.push({ retSlot: a, retAddr: w, callSite: call.addr, exact: false });
  }
  return out;
}

export interface Executed {
  /** Address of the instruction that just ran. */
  pc: number;
  mnemonic: string;
  len: number;
}

export interface FrameUpdate {
  frames: FrameRec[];
  /** Set when a `ret` jumped somewhere other than where the frame's call came from. */
  badReturn?: { expected: number; actual: number };
}

/**
 * Frames after a transition.
 * @param prev frames before (innermost first), or null if unknown
 * @param executed the single instruction that ran, or null if the transition
 *   wasn't a plain single step (continue, step over, edits, ...)
 */
export function updateFrames(
  l: Listing,
  prev: FrameRec[] | null,
  executed: Executed | null,
  prevSp: number,
  regs: number[],
  mem: Uint8Array,
): FrameUpdate {
  const sp = regs[1];
  const pc = regs[0];
  let frames = (prev ?? []).slice();
  let badReturn: FrameUpdate["badReturn"];

  if (executed?.mnemonic === "call" && sp === ((prevSp - 2) & 0xffff) && word(mem, sp) === ((executed.pc + executed.len) & 0xffff)) {
    frames = frames.filter((f) => f.retSlot > sp);
    frames.unshift({ retSlot: sp, retAddr: word(mem, sp), callSite: executed.pc, exact: true });
    return { frames };
  }
  if (executed && (executed.mnemonic === "ret" || executed.mnemonic === "reti")) {
    const popped = frames.find((f) => f.retSlot === ((sp - 2) & 0xffff));
    if (popped && popped.exact && pc !== popped.retAddr) badReturn = { expected: popped.retAddr, actual: pc };
  }
  frames = frames.filter((f) => f.retSlot >= sp && sp !== 0);
  if (!executed || prev === null) {
    // Couldn't watch every instruction: look for frames created meanwhile
    // below the ones we still know about.
    const limit = frames.length ? frames[0].retSlot : l.stackTop;
    if (sp !== 0 && sp < limit) frames = [...scanStack(l, mem, sp, limit), ...frames];
  }
  return { frames, badReturn };
}

export interface FrameView {
  /** 0 = innermost (current function). */
  depth: number;
  fn: string;
  /** Where execution is in this frame: pc for the innermost, else the return address. */
  at: number;
  /** Stack bytes belonging to this frame: [lo, hi). */
  lo: number;
  hi: number;
  retSlot?: number;
  retAddr?: number;
  callSite?: number;
  exact: boolean;
  /** Slot no longer holds the pushed return address. */
  clobbered?: number;
}

/** Full call stack, innermost first, including the outermost frame (no return slot). */
export function viewFrames(l: Listing, frames: FrameRec[], regs: number[], mem: Uint8Array): FrameView[] {
  const sp = regs[1];
  if (sp === 0) return [];
  const out: FrameView[] = [];
  let lo = sp;
  let at = regs[0];
  for (const f of frames) {
    const cur = word(mem, f.retSlot);
    out.push({
      depth: out.length,
      fn: symbolize(l, at).replace(/\+0x[0-9a-f]+$/, ""),
      at,
      lo,
      hi: f.retSlot + 2,
      retSlot: f.retSlot,
      retAddr: f.retAddr,
      callSite: f.callSite,
      exact: f.exact,
      clobbered: f.exact && cur !== f.retAddr ? cur : undefined,
    });
    lo = f.retSlot + 2;
    at = f.retAddr;
  }
  out.push({ depth: out.length, fn: symbolize(l, at).replace(/\+0x[0-9a-f]+$/, ""), at, lo, hi: Math.max(lo, l.stackTop), exact: true });
  return out;
}

/** Which frame a stack address falls in, e.g. for "r15 → main frame +0x4". */
export function locate(views: FrameView[], addr: number): { frame: FrameView; offset: number } | undefined {
  const f = views.find((v) => addr >= v.lo && addr < v.hi);
  return f ? { frame: f, offset: addr - f.lo } : undefined;
}
