import { CpuState, type Snapshot } from "./emu";
import type { History } from "./history";

export interface EmuLike {
  regs(cpu: string): number[];
  memory(cpu: string): Uint8Array;
  snapshot(cpu: string): Snapshot;
  insnAt(cpu: string, addr: number): string | undefined;
}

/** Calls that change CPU state synchronously (or start an async run). */
const MUTATING: Record<string, string> = {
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

/**
 * Turns observed emulator API calls into history entries. Synchronous actions
 * are captured right after they return; actions that leave the CPU running
 * (continue, step over a long call, ...) are captured when the page's own
 * polling of msp430_snapshot_all sees the CPU stop.
 */
export class Recorder {
  /** cpu id with an action still running, if any. */
  private pending: { cpu: string; reason: string } | null = null;
  cpu: string | null = null;
  enabled = true;

  constructor(private emu: EmuLike, private history: History) {}

  onCall(name: string, args: any[], result: any): void {
    if (!this.enabled) return;
    const cpu = args[0];
    if (typeof cpu !== "string") return;

    if (name === "msp430_load") {
      this.cpu = cpu;
      this.pending = null;
      this.history.clear();
      return;
    }

    if (name === "msp430_snapshot_all") {
      if (this.pending && this.pending.cpu === cpu) {
        const state = parseState(result);
        if (state !== undefined && state !== CpuState.Running) {
          const { reason } = this.pending;
          this.pending = null;
          this.capture(cpu, reason);
        }
      }
      return;
    }

    const reason = MUTATING[name];
    if (!reason) return;
    this.cpu = cpu;
    if (name === "msp430_reset") {
      this.pending = null;
      this.history.clear();
    }
    const snap = this.emu.snapshot(cpu);
    if (Number(snap.state) === CpuState.Running) {
      this.pending = { cpu, reason };
    } else {
      this.pending = null;
      this.capture(cpu, reason, snap);
    }
  }

  capture(cpu: string, reason: string, snap?: Snapshot) {
    const regs = this.emu.regs(cpu);
    const mem = this.emu.memory(cpu);
    snap ??= this.emu.snapshot(cpu);
    return this.history.record(reason, regs, mem, {
      steps: snap.steps,
      state: Number(snap.state),
      /** The instruction PC now points at (i.e. the next one to execute). */
      next: this.emu.insnAt(cpu, regs[0]),
    });
  }
}

function parseState(result: unknown): number | undefined {
  try {
    const obj = typeof result === "string" ? JSON.parse(result) : result;
    const state = (obj as any)?.data?.state;
    return state === undefined ? undefined : Number(state);
  } catch {
    return undefined;
  }
}
