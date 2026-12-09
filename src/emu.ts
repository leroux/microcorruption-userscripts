/**
 * Typed access to the page's Go/WASM emulator API (window.msp430_*).
 * Every function takes a cpu id first and returns a JSON string.
 */

export const API_NAMES = [
  "msp430_create",
  "msp430_load",
  "msp430_reset",
  "msp430_state",
  "msp430_step",
  "msp430_step_over",
  "msp430_step_out",
  "msp430_stepn",
  "msp430_continue",
  "msp430_send_input",
  "msp430_getregs",
  "msp430_setregs",
  "msp430_memory",
  "msp430_updatememory",
  "msp430_printable_memory",
  "msp430_renderable_memory",
  "msp430_snapshot_all",
  "msp430_insns",
  "msp430_disasm",
  "msp430_event",
  "msp430_events",
  "msp430_get_rand_sequence",
] as const;

export type ApiName = (typeof API_NAMES)[number];
type Raw = Record<string, ((...args: any[]) => any) | undefined>;

/** CPU run state as reported by msp430_snapshot_all. */
export const CpuState = {
  Stopped: 0,
  Running: 1,
  Off: 2,
  WaitingInput: 4,
} as const;

export interface Snapshot {
  regs: number[];
  state: number;
  steps: number;
  insn?: string;
  output?: string;
  unlocked?: boolean;
  reason?: string;
}

export class Emu {
  constructor(private raw: Raw) {}

  private call(name: ApiName, ...args: any[]): any {
    const fn = this.raw[name];
    if (!fn) throw new Error(`${name} not available yet`);
    const out = fn(...args);
    return typeof out === "string" ? JSON.parse(out) : out;
  }

  regs(cpu: string): number[] {
    return this.call("msp430_getregs", cpu).data.regs.slice();
  }

  /** Full 64 KiB memory image. */
  memory(cpu: string): Uint8Array {
    const bin = atob(this.call("msp430_memory", cpu, "0", "0").raw);
    const mem = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) mem[i] = bin.charCodeAt(i);
    return mem;
  }

  snapshot(cpu: string): Snapshot {
    return this.call("msp430_snapshot_all", cpu).data;
  }

  /** Disassembly of the instruction at addr, e.g. "4400:  3140 0044  mov\t#0x4400, sp". */
  insnAt(cpu: string, addr: number): string | undefined {
    try {
      return this.call("msp430_insns", cpu, String(addr), "1", "1").data.insns[0];
    } catch {
      return undefined;
    }
  }
}
