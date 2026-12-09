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
  meta: Record<string, any>;
  time: number;
}

export interface HistoryOptions {
  /** Maximum number of entries kept; oldest are dropped. */
  limit?: number;
}

/**
 * A sequence of CPU states plus a cursor marking which one the CPU is in now.
 * Stored compactly: the full memory image only for the newest entry, and a
 * byte diff per entry to walk back in time. Moving the cursor back keeps the
 * later entries (so you can go forward again) until a new state is recorded,
 * which drops them, like undo/redo.
 */
export class History {
  entries: Entry[] = [];
  cursor = -1;
  private head: Uint8Array | null = null;
  private nextSeq = 0;
  private limit: number;
  private listeners = new Set<() => void>();

  constructor(opts: HistoryOptions = {}) {
    this.limit = opts.limit ?? 200_000;
  }

  get length() {
    return this.entries.length;
  }

  get latest(): Entry | undefined {
    return this.entries[this.entries.length - 1];
  }

  /** The entry the CPU is currently at. */
  get current(): Entry | undefined {
    return this.entries[this.cursor];
  }

  get atLatest() {
    return this.cursor === this.entries.length - 1;
  }

  /**
   * Record a new state after the cursor. Returns null (and records nothing) if
   * it equals the current state, unless `force` is set.
   */
  record(
    reason: string,
    regs: number[],
    mem: Uint8Array,
    meta: Record<string, unknown> = {},
    opts: { force?: boolean } = {},
  ): Entry | null {
    const prev = this.current;
    let memDiff = EMPTY_DIFF;
    let changedRegs: number[] = [];
    const base = prev ? (this.atLatest ? this.head! : this.memoryAt(this.cursor)) : null;
    if (prev && base) {
      memDiff = diffBytes(base, mem);
      for (let i = 0; i < 16; i++) if (prev.regs[i] !== regs[i]) changedRegs.push(i);
      if (!opts.force && memDiff.addrs.length === 0 && changedRegs.length === 0) return null;
    }
    if (!this.atLatest) this.entries.splice(this.cursor + 1);
    const entry: Entry = {
      seq: prev ? prev.seq + 1 : this.nextSeq,
      reason,
      regs: regs.slice(0, 16),
      changedRegs,
      memDiff,
      meta,
      time: Date.now(),
    };
    this.nextSeq = entry.seq + 1;
    this.entries.push(entry);
    this.head = mem.slice();
    if (this.entries.length > this.limit) {
      this.entries.splice(0, this.entries.length - this.limit);
      // The oldest kept entry has no predecessor any more.
      this.entries[0] = { ...this.entries[0], changedRegs: [], memDiff: EMPTY_DIFF };
    }
    this.cursor = this.entries.length - 1;
    this.emit();
    return entry;
  }

  setCursor(i: number): void {
    if (this.entries.length === 0) return;
    this.cursor = Math.max(0, Math.min(this.entries.length - 1, i));
    this.emit();
  }

  clear(): void {
    this.entries = [];
    this.cursor = -1;
    this.head = null;
    this.nextSeq = 0;
    this.emit();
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

  /** Up to n entries before the cursor, newest first. */
  recent(n: number): Entry[] {
    const out: Entry[] = [];
    for (let j = this.cursor - 1; j >= 0 && out.length < n; j--) out.push(this.entries[j]);
    return out;
  }

  /** Called whenever entries or the cursor change. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (err) {
        console.error("[mc+] history listener failed", err);
      }
    }
  }
}
