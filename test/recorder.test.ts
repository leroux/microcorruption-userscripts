import { beforeEach, describe, expect, test } from "bun:test";
import { CpuState } from "../src/emu";
import { History } from "../src/history";
import { Recorder, type EmuLike } from "../src/recorder";

class FakeEmu implements EmuLike {
  regsV = new Array(16).fill(0);
  mem = new Uint8Array(0x10000);
  state: number = CpuState.Stopped;
  steps = 0;
  regs() {
    return this.regsV.slice();
  }
  memory() {
    return this.mem.slice();
  }
  snapshot() {
    return { regs: this.regs(), state: this.state, steps: this.steps };
  }
  insnAt(_cpu: string, addr: number) {
    return addr.toString(16) + ": nop";
  }
  /** What the page would see from msp430_snapshot_all. */
  snapJson() {
    return JSON.stringify({ data: this.snapshot() });
  }
}

let emu: FakeEmu, h: History, r: Recorder;
beforeEach(() => {
  emu = new FakeEmu();
  h = new History();
  r = new Recorder(emu, h);
});

describe("Recorder", () => {
  test("reset clears history and records initial state", () => {
    h.record("old", emu.regs(), emu.memory());
    emu.regsV[0] = 0x4400;
    r.onCall("msp430_reset", ["cpu1", "debug"], "{}");
    expect(h.length).toBe(1);
    expect(h.latest!.reason).toBe("reset");
    expect(h.latest!.meta.next).toBe("4400: nop");
  });

  test("each synchronous step records an entry with diffs", () => {
    r.onCall("msp430_reset", ["c", "debug"], "{}");
    emu.regsV[0] = 2;
    emu.regsV[15] = 7;
    emu.mem[0x2400] = 1;
    r.onCall("msp430_step", ["c"], "{}");
    expect(h.length).toBe(2);
    expect(h.latest!.reason).toBe("step");
    expect(h.latest!.changedRegs).toEqual([0, 15]);
    expect([...h.latest!.memDiff.addrs]).toEqual([0x2400]);
  });

  test("continue is captured when polling sees the CPU stop", () => {
    r.onCall("msp430_reset", ["c", "debug"], "{}");
    emu.state = CpuState.Running;
    r.onCall("msp430_continue", ["c"], undefined);
    expect(h.length).toBe(1);
    emu.regsV[0] = 0x10;
    r.onCall("msp430_snapshot_all", ["c"], emu.snapJson());
    expect(h.length).toBe(1);
    emu.state = CpuState.WaitingInput;
    r.onCall("msp430_snapshot_all", ["c"], emu.snapJson());
    expect(h.length).toBe(2);
    expect(h.latest!.reason).toBe("continue");
    r.onCall("msp430_snapshot_all", ["c"], emu.snapJson());
    expect(h.length).toBe(2);
  });

  test("handles state reported as a string (as the real emulator does)", () => {
    r.onCall("msp430_reset", ["c", "debug"], "{}");
    emu.state = "1" as any;
    r.onCall("msp430_continue", ["c"], undefined);
    expect(h.length).toBe(1);
    emu.regsV[0] = 0x10;
    r.onCall("msp430_snapshot_all", ["c"], emu.snapJson());
    expect(h.length).toBe(1);
    emu.state = "0" as any;
    r.onCall("msp430_snapshot_all", ["c"], emu.snapJson());
    expect(h.length).toBe(2);
  });

  test("read-only calls are ignored", () => {
    r.onCall("msp430_getregs", ["c"], "{}");
    r.onCall("msp430_snapshot_all", ["c"], emu.snapJson());
    expect(h.length).toBe(0);
  });

  test("load clears history", () => {
    r.onCall("msp430_reset", ["c", "debug"], "{}");
    r.onCall("msp430_load", ["c", "{}"], "{}");
    expect(h.length).toBe(0);
  });
});
