import { CpuState, Emu, type Snapshot } from "./emu";
import { EMPTY_LISTING, updateFrames, type Executed, type Listing } from "./frames";
import { History } from "./history";
import { replay, type Action, type Machine, type Waypoint } from "./replay";

/** Calls that change CPU state, and the history label for each. */
export const MUTATING: Record<string, string> = {
  msp430_step: "step",
  msp430_step_over: "step over",
  msp430_step_out: "step out",
  msp430_stepn: "step n",
  msp430_continue: "continue",
  msp430_send_input: "input",
  msp430_setregs: "set reg",
  msp430_updatememory: "set mem",
  msp430_reset: "reset",
};

const ACTIONS: Record<string, Action["kind"]> = {
  msp430_send_input: "input",
  msp430_setregs: "setregs",
  msp430_updatememory: "setmem",
};

/** How the page's React UI can be told to redraw (see ReactBridge). */
export interface PageUi {
  /** Clear console output, cycle counter and unlocked flag. */
  resetDisplay(): boolean;
  /** Make the page poll the emulator and redraw everything. */
  refresh(): boolean;
}

export type RewindMode = "replay" | "patch";

export interface RewindResult {
  ok: boolean;
  mode?: RewindMode;
  reason?: string;
}

/**
 * Observes the page's emulator calls, records history, and can move the CPU
 * to any recorded point.
 *
 * Output handling: msp430_snapshot_all hands out console output, the stop
 * reason and the "unlocked" flag once and then forgets them. When we read a snapshot ourselves we keep
 * that text in `carry` and add it to the page's next snapshot, so the page
 * still shows everything. We also keep a full transcript, so the console can
 * be restored when rewinding.
 */
export class Session {
  history = new History();
  cpu: string | null = null;
  /** Full console output, in order; entries store their offset into it. */
  transcript = "";
  private carry: Carry = NO_CARRY;
  private pending: { reason: string; action?: Action } | null = null;
  /** True while we drive the emulator ourselves (replay). */
  private busy = false;
  lastRewind: RewindResult | null = null;
  /** Current disassembly listing (for frame tracking); set by the UI. */
  listing: Listing = EMPTY_LISTING;

  constructor(
    public emu: Emu,
    public ui: PageUi | null = null,
  ) {}

  // ---- observing the page -------------------------------------------------

  /** Called after every page call to an msp430_* function. */
  onCall(name: string, args: any[], result: any): void {
    if (this.busy) return;
    const cpu = args[0];
    if (typeof cpu !== "string") return;

    if (name === "msp430_load") {
      this.cpu = cpu;
      this.pending = null;
      this.transcript = "";
      this.carry = NO_CARRY;
      this.history.clear();
      return;
    }

    if (name === "msp430_snapshot_all") {
      if (this.pending) {
        const state = parseSnapshot(result)?.state;
        if (state !== undefined && Number(state) !== CpuState.Running) {
          const { reason, action } = this.pending;
          this.pending = null;
          this.capture(cpu, reason, action);
        }
      }
      return;
    }

    const reason = MUTATING[name];
    if (!reason) return;
    this.cpu = cpu;
    if (name === "msp430_reset") {
      this.pending = null;
      this.transcript = "";
      this.history.clear();
    } else if (!this.history.atLatest) {
      // Branching off from a past point: the old future's output goes away.
      this.transcript = this.transcript.slice(0, this.history.current?.meta.outLen ?? this.transcript.length);
    }
    const kind = ACTIONS[name];
    const action = kind ? { kind, args: args.slice(1) } : undefined;
    if (this.emu.state(cpu) === CpuState.Running) {
      this.pending = { reason, action };
    } else {
      this.pending = null;
      this.capture(cpu, reason, action);
    }
  }

  /**
   * Rewrites the result of the page's msp430_snapshot_all so it includes
   * output we consumed on its behalf. Returns the (possibly new) result.
   */
  transformSnapshot(result: any): any {
    const obj = parseSnapshot(result, true);
    if (!obj) return result;
    const d = obj.data;
    const fresh: string = d.output ?? "";
    if (fresh) this.transcript += fresh;
    const c = this.carry;
    if (!c.output && !c.reason && !c.unlocked) return result;
    d.output = c.output + fresh;
    if (!d.reason) d.reason = c.reason;
    // The page shows its "Door Unlocked" dialog only if it sees this flag.
    if (c.unlocked) d.unlocked = true;
    this.carry = NO_CARRY;
    return typeof result === "string" ? JSON.stringify(obj) : obj;
  }

  /** Read a snapshot ourselves without the page losing its output. */
  snapshot(cpu: string): Snapshot {
    const s = this.emu.snapshotRaw(cpu);
    if (s.output) {
      this.transcript += s.output;
      this.carry = { ...this.carry, output: this.carry.output + s.output };
    }
    if (s.reason) this.carry = { ...this.carry, reason: s.reason };
    if (s.unlocked) this.carry = { ...this.carry, unlocked: true };
    return s;
  }

  capture(cpu: string, reason: string, action?: Action) {
    const snap = this.snapshot(cpu);
    const regs = this.emu.regs(cpu);
    const mem = this.emu.memory(cpu);
    const prev = reason === "reset" ? undefined : this.history.current;
    const executed = reason === "step" && prev ? parseExecuted(prev.regs[0], prev.meta.next) : null;
    const fr = updateFrames(this.listing, prev ? (prev.meta.frames ?? null) : [], executed, prev?.regs[1] ?? 0, regs, mem);
    return this.history.record(
      reason,
      regs,
      mem,
      {
        steps: snap.steps,
        state: snap.state,
        stopReason: snap.reason || undefined,
        unlocked: snap.unlocked || undefined,
        outLen: this.transcript.length,
        action,
        frames: fr.frames,
        badReturn: fr.badReturn,
        /** The instruction PC now points at (the next one to execute). */
        next: this.emu.insnAt(cpu, regs[0]),
      },
      { force: !!action },
    );
  }

  // ---- time travel --------------------------------------------------------

  /** Whether the CPU is somewhere we can rewind from. */
  canRewind(): boolean {
    return !!this.cpu && !this.busy && !this.pending && this.history.length > 0;
  }

  /** Move the CPU (and the page) to history entry i. */
  rewind(i: number): RewindResult {
    const h = this.history;
    const cpu = this.cpu;
    if (!cpu || h.length === 0) return { ok: false, reason: "no history" };
    i = Math.max(0, Math.min(h.length - 1, i));
    if (this.pending || this.emu.state(cpu) === CpuState.Running) return { ok: false, reason: "CPU is running" };
    if (i === h.cursor) return { ok: true, mode: this.lastRewind?.mode };

    const target = h.entries[i];
    const wantRegs = h.regsAt(i);
    const wantMem = h.memoryAt(i);
    let mode: RewindMode = "patch";
    this.busy = true;
    try {
      const wps = this.waypoints(i);
      if (wps && replay(this.machine(cpu), wps) && this.matches(cpu, wantRegs, wantMem)) mode = "replay";
      if (mode === "patch") this.patch(cpu, wantRegs, wantMem);
      this.emu.snapshotRaw(cpu); // discard output produced by replay
    } finally {
      this.busy = false;
    }
    h.setCursor(i);

    // Restore the page: clear its console, then hand it the transcript up to
    // this point (plus the stop message, if the CPU had stopped) on its next poll.
    if (this.ui?.resetDisplay()) {
      this.carry = {
        output: this.transcript.slice(0, target.meta.outLen ?? 0),
        reason: target.meta.state === CpuState.Off ? (target.meta.stopReason ?? "") : "",
        // rewinding to a solved point should not pop the dialog up again
        unlocked: false,
      };
    } else {
      this.carry = NO_CARRY;
    }
    this.ui?.refresh();
    this.lastRewind = { ok: true, mode };
    return this.lastRewind;
  }

  /**
   * Replay plan for entry i, or null if history doesn't start at a reset (it
   * was trimmed) so replay can't reproduce it.
   */
  private waypoints(i: number): Waypoint[] | null {
    const e = this.history.entries;
    if (e[0].reason !== "reset" || e[0].meta.steps !== 0) return null;
    const wps: Waypoint[] = [];
    for (let j = 1; j <= i; j++) {
      if (e[j].meta.action) wps.push({ steps: e[j - 1].meta.steps, pc: e[j - 1].regs[0], action: e[j].meta.action });
      else wps.push({ steps: e[j].meta.steps, pc: e[j].regs[0] });
    }
    return wps;
  }

  private machine(cpu: string): Machine {
    const emu = this.emu;
    return {
      reset: () => emu.call("msp430_reset", cpu, "debug"),
      stepn: (n) => emu.call("msp430_stepn", cpu, n.toString(16)),
      step: () => emu.call("msp430_step", cpu),
      status: () => {
        const s = emu.snapshotRaw(cpu);
        return { steps: s.steps, state: s.state, pc: s.regs[0] };
      },
      apply: (a) => {
        const name = { input: "msp430_send_input", setregs: "msp430_setregs", setmem: "msp430_updatememory" }[a.kind];
        emu.call(name as any, cpu, ...a.args);
      },
    };
  }

  private matches(cpu: string, regs: number[], mem: Uint8Array): boolean {
    const r = this.emu.regs(cpu);
    if (r.some((v, k) => v !== regs[k])) return false;
    const m = this.emu.memory(cpu);
    for (let k = 0; k < m.length; k++) if (m[k] !== mem[k]) return false;
    return true;
  }

  /** Write registers and differing memory directly (cycle counter, RNG etc. are not restored). */
  private patch(cpu: string, regs: number[], mem: Uint8Array) {
    const cur = this.emu.memory(cpu);
    for (let a = 0; a < mem.length; a += 2) {
      if (cur[a] !== mem[a] || cur[a + 1] !== mem[a + 1]) this.emu.writeWord(cpu, a, mem[a] | (mem[a + 1] << 8));
    }
    this.emu.setRegs(cpu, regs);
  }
}

/** One-shot snapshot fields we read on the page's behalf, for its next snapshot. */
interface Carry {
  output: string;
  reason: string;
  unlocked: boolean;
}
const NO_CARRY: Carry = Object.freeze({ output: "", reason: "", unlocked: false });

/** The instruction that ran, from the disassembly recorded before it ("b012 c645      call\t#0x45c6"). */
function parseExecuted(pc: number, insn: unknown): Executed | null {
  const m = /^((?:[0-9a-f]{4} ?){1,3})\s+([a-z]+(?:\.[bw])?)/i.exec(String(insn ?? ""));
  if (!m) return null;
  return { pc, mnemonic: m[2].toLowerCase(), len: m[1].trim().split(/\s+/).length * 2 };
}

function parseSnapshot(result: unknown, wantObject = false): any {
  try {
    const obj = typeof result === "string" ? JSON.parse(result) : result;
    if (!obj || typeof obj !== "object" || !("data" in obj)) return undefined;
    return wantObject ? obj : (obj as any).data;
  } catch {
    return undefined;
  }
}
