/**
 * A fake msp430_* API with the same calling conventions and quirks as the
 * real one: JSON string results, string states, and output/reason/unlocked
 * that are consumed when read via snapshot_all.
 */
export class FakeCpu {
  regs = new Array(16).fill(0);
  mem = new Uint8Array(0x10000);
  steps = 0;
  count = 0;
  state = 0;
  output = "";
  reason = "";
  unlocked = false;
  /** Whether the CPU unlocks the door when it turns off. */
  unlocksAtOff = false;
  /** Instruction index at which the program asks for input. */
  promptAt = 20;
  /** Instruction index at which the CPU turns off. */
  offAt = 60;
  breakpoints = new Set<number>();
  /** Disassembly returned by msp430_insns for an address. */
  insnText: (addr: number) => string = (addr) => `${addr.toString(16)} nop`;
  /** Runs after each executed instruction (to emulate calls etc.). */
  afterExec: (count: number) => void = () => {};

  constructor() {
    this.reset();
  }

  reset() {
    this.regs.fill(0);
    this.regs[0] = 0x4400;
    this.mem.fill(0);
    this.steps = this.count = this.state = 0;
    this.output = this.reason = "";
    this.unlocked = false;
  }

  /** Executes one instruction; false if it can't run. */
  exec(): boolean {
    if (this.state === 4 || this.state === 2) return false;
    if (this.count === this.promptAt && this.mem[0x3000] === 0) {
      this.state = 4;
      this.output += "prompt> ";
      return false;
    }
    this.count++;
    this.regs[0] = (this.regs[0] + 2) & 0xffff;
    this.regs[15] = (this.regs[15] + this.mem[0x3000] + 1) & 0xffff;
    this.mem[0x2400 + (this.count % 16)] = this.count & 0xff;
    this.steps += (this.count % 3) + 1;
    this.afterExec(this.count);
    if (this.count === this.offAt) {
      this.state = 2;
      this.output += "bye";
      this.reason = this.unlocksAtOff ? "Door Unlocked." : "CPUOFF flag set";
      this.unlocked = this.unlocksAtOff;
    }
    return true;
  }

  runUntilStop(max = 1e6) {
    for (let i = 0; i < max; i++) {
      if (i > 0 && this.breakpoints.has(this.regs[0])) break;
      if (!this.exec()) break;
    }
    if (this.state === 1) this.state = 0;
  }

  api() {
    const J = (data: unknown) => JSON.stringify({ data });
    const self = this;
    return {
      msp430_reset: () => (self.reset(), J({ success: true })),
      msp430_step: () => (self.exec(), J({})),
      msp430_step_over: () => (self.exec(), J({})),
      msp430_stepn: (_c: string, n: string) => {
        const k = parseInt(n, 16);
        for (let i = 0; i < k; i++) {
          if (i > 0 && self.breakpoints.has(self.regs[0])) break;
          if (!self.exec()) break;
        }
        return J({});
      },
      msp430_continue: () => {
        self.state = 1;
        return undefined;
      },
      msp430_send_input: (_c: string, hex: string) => {
        for (let i = 0; i < hex.length / 2; i++) self.mem[0x3000 + i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
        self.state = 0;
        return J({});
      },
      msp430_getregs: () => J({ regs: self.regs.slice() }),
      msp430_setregs: (_c: string, json: string) => {
        self.regs = JSON.parse(json).data.regs.slice();
        return J({ success: true });
      },
      msp430_updatememory: (_c: string, json: string) => {
        const { addr, val } = JSON.parse(json).data;
        self.mem[addr] = val & 0xff;
        self.mem[(addr + 1) & 0xffff] = (val >> 8) & 0xff;
        return J({ success: true });
      },
      msp430_memory: () => {
        let s = "";
        for (let i = 0; i < self.mem.length; i++) s += String.fromCharCode(self.mem[i]);
        return JSON.stringify({ raw: btoa(s) });
      },
      msp430_state: () => J({ state: String(self.state), isdebug: "true", reason: "" }),
      msp430_snapshot_all: () => {
        const d = {
          regs: self.regs.slice(),
          state: String(self.state === 1 ? 1 : self.state),
          steps: self.steps,
          output: self.output,
          reason: self.reason,
          unlocked: self.unlocked,
        };
        self.output = "";
        self.reason = "";
        self.unlocked = false;
        return J(d);
      },
      msp430_insns: (_c: string, addr: string) => J({ insns: [self.insnText(Number(addr))] }),
    };
  }
}
