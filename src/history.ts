import { applyDiff, diffBytes, EMPTY_DIFF, type MemDiff } from "./diff";

export interface Entry {
  /** Monotonic sequence number since the last clear (survives trimming). */
  seq: number;
  /** What produced this state: "reset", "step", "continue", ... */
  reason: string;
  /** r0..r15 after the action. */
  regs: number[];
  /** Registers that differ from the previous entry. */
  changedRegs: number[];
  /** Memory changes from the previous entry to this one. */
  memDiff: MemDiff;
  /** Free-form extras (instruction text, step count, ...). */
  meta: Record<string, unknown>;
  time: number;
}

export interface HistoryOptions {
  /** Maximum number of entries kept; oldest are dropped. */
  limit?: number;
}

/**
 * Stores a sequence of CPU states compactly: the full memory image only for
 * the newest entry, and a byte diff per entry to walk back in time.
 */
export class History {
  entries: Entry[] = [];
  private head: Uint8Array | null = null;
  private nextSeq = 0;
  private limit: number;
  private listeners = new Set<(e: Entry | null) => void>();

  constructor(opts: HistoryOptions = {}) {
    this.limit = opts.limit ?? 200_000;
  }

  get length() {
    return this.entries.length;
  }

  get latest(): Entry | undefined {
    return this.entries[this.entries.length - 1];
  }

  /** Record a new state. Returns null (and records nothing) if it equals the latest. */
  record(reason: string, regs: number[], mem: Uint8Array, meta: Record<string, unknown> = {}): Entry | null {
    const prev = this.latest;
    let memDiff = EMPTY_DIFF;
    let changedRegs: number[] = [];
    if (prev && this.head) {
      memDiff = diffBytes(this.head, mem);
      for (let i = 0; i < 16; i++) if (prev.regs[i] !== regs[i]) changedRegs.push(i);
      if (memDiff.addrs.length === 0 && changedRegs.length === 0) return null;
    }
    const entry: Entry = {
      seq: this.nextSeq++,
      reason,
      regs: regs.slice(0, 16),
      changedRegs,
      memDiff,
      meta,
      time: Date.now(),
    };
    this.entries.push(entry);
    this.head = mem.slice();
    if (this.entries.length > this.limit) {
      this.entries.splice(0, this.entries.length - this.limit);
      // The oldest kept entry has no predecessor any more.
      this.entries[0] = { ...this.entries[0], changedRegs: [], memDiff: EMPTY_DIFF };
    }
    this.emit(entry);
    return entry;
  }

  clear(): void {
    this.entries = [];
    this.head = null;
    this.nextSeq = 0;
    this.emit(null);
  }

  regsAt(i: number): number[] {
    return this.entries[i].regs.slice();
  }

  /** Full memory image as it was at entry i. */
  memoryAt(i: number): Uint8Array {
    if (!this.head || i < 0 || i >= this.entries.length) throw new RangeError(`no entry ${i}`);
    const mem = this.head.slice();
    for (let j = this.entries.length - 1; j > i; j--) applyDiff(mem, this.entries[j].memDiff, "backward");
    return mem;
  }

  /** Called with each new entry, or null when history is cleared. */
  subscribe(fn: (e: Entry | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: Entry | null) {
    for (const fn of this.listeners) {
      try {
        fn(e);
      } catch (err) {
        console.error("[mc+] history listener failed", err);
      }
    }
  }
}
