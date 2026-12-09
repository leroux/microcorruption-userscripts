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
export type Raw = Record<string, ((...args: any[]) => any) | undefined>;

/** CPU run state as reported by msp430_snapshot_all / msp430_state (as a string). */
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
  /** Console output since the last snapshot. Reading it consumes it. */
  output?: string;
  unlocked?: boolean;
  /** Why the CPU stopped, if it just did. Reading it consumes it. */
  reason?: string;
}

/** Thin wrappers over the unwrapped (unobserved) emulator functions. */
export class Emu {
  constructor(private raw: Raw) {}

  call(name: ApiName, ...args: any[]): any {
    const fn = this.raw[name];
    if (!fn) throw new Error(`${name} not available yet`);
    const out = fn(...args);
    return typeof out === "string" && /^[[{]/.test(out) ? JSON.parse(out) : out;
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

  /** Note: consumes pending output and stop reason. Use Session.snapshot instead. */
  snapshotRaw(cpu: string): Snapshot {
    const d = this.call("msp430_snapshot_all", cpu).data;
    return { ...d, state: Number(d.state) };
  }

  state(cpu: string): number {
    return Number(this.call("msp430_state", cpu).data.state);
  }

  /** Disassembly at addr, e.g. "3140 0044      mov\t#0x4400, sp". */
  insnAt(cpu: string, addr: number): string | undefined {
    try {
      return this.call("msp430_insns", cpu, String(addr), "1", "1").data.insns[0];
    } catch {
      return undefined;
    }
  }

  setRegs(cpu: string, regs: number[]) {
    this.call("msp430_setregs", cpu, JSON.stringify({ data: { regs } }));
  }

  /** Writes a little-endian word at addr (any alignment). */
  writeWord(cpu: string, addr: number, val: number) {
    this.call("msp430_updatememory", cpu, JSON.stringify({ data: { addr, val } }));
  }
}
