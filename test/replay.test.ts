import { describe, expect, test } from "bun:test";
import { CpuState } from "../src/emu";
import { replay, runTo, type Action, type Machine } from "../src/replay";

/**
 * Toy CPU: instruction i costs cost(i) cycles. At instruction `promptAt` it
 * waits for input; the input value is added to an accumulator. Breakpoints
 * stop stepn before executing the instruction at that index.
 */
class Toy implements Machine {
  pcIdx = 0;
  steps = 0;
  acc = 0;
  waiting = false;
  resets = 0;
  constructor(
    private cost: (i: number) => number,
    private promptAt = -1,
    public breakpoints = new Set<number>(),
    private offAt = Infinity,
    /** Like the real emulator: stepn stops before the prompt without waiting; the next step starts waiting. */
    public lazyPrompt = false,
  ) {}
  get state() {
    if (this.pcIdx >= this.offAt) return CpuState.Off;
    return this.waiting ? CpuState.WaitingInput : CpuState.Stopped;
  }
  reset() {
    this.pcIdx = this.steps = this.acc = 0;
    this.waiting = false;
    this.resets++;
  }
  private exec(): boolean {
    if (this.waiting || this.pcIdx >= this.offAt) return false;
    if (this.pcIdx === this.promptAt) {
      this.waiting = true;
      return false;
    }
    this.steps += this.cost(this.pcIdx);
    this.acc = (this.acc * 31 + this.pcIdx) | 0;
    this.pcIdx++;
    return true;
  }
  step() {
    this.exec();
  }
  stepn(n: number) {
    for (let i = 0; i < n; i++) {
      if (this.lazyPrompt && this.pcIdx === this.promptAt) return;
      if (i > 0 && this.breakpoints.has(this.pcIdx)) return;
      if (!this.exec()) return;
    }
  }
  status() {
    return { steps: this.steps, state: this.state, pc: this.pcIdx };
  }
  apply(a: Action) {
    if (a.kind === "input") {
      if (!this.waiting) return; // the real emulator ignores input it isn't waiting for
      this.acc += Number(a.args[0]);
      this.waiting = false;
      this.promptAt = -1;
      this.pcIdx++;
    } else if (a.kind === "setregs") {
      this.acc = a.args[0];
    }
  }
}

const cost = (i: number) => 1 + ((i * 7) % 5); // 1..5 cycles

/** Execute a toy run directly, returning the cycle count after each instruction. */
function trace(n: number) {
  const t = new Toy(cost);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    t.step();
    out.push(t.steps);
  }
  return out;
}

describe("runTo", () => {
  test("reaches an exact cycle count without overshooting", () => {
    const tr = trace(5000);
    for (const target of [tr[0], tr[10], tr[999], tr[4999]]) {
      const t = new Toy(cost);
      expect(runTo(t, target, 8)).toBe("ok");
      expect(t.steps).toBe(target);
    }
  });

  test("reports overshoot when instructions cost more than the divisor", () => {
    const t = new Toy(() => 20);
    expect(runTo(t, 20 * 500, 8)).toBe("overshoot");
  });

  test("gets past breakpoints", () => {
    const tr = trace(3000);
    const t = new Toy(cost, -1, new Set([100, 101, 2000]));
    expect(runTo(t, tr[2999], 8)).toBe("ok");
  });

  test("is stuck when waiting for input before the target", () => {
    const t = new Toy(cost, 50);
    expect(runTo(t, trace(200)[199], 8)).toBe("stuck");
  });
});

describe("replay", () => {
  test("re-applies input at the right point", () => {
    // Original run: 50 instructions, input "7", then 100 more.
    const orig = new Toy(cost, 50);
    orig.stepn(1000);
    const atPrompt = orig.steps;
    orig.apply({ kind: "input", args: ["7"] });
    orig.stepn(100);

    const t = new Toy(cost, 50);
    t.stepn(10); // somewhere else entirely
    const ok = replay(t, [{ steps: atPrompt, action: { kind: "input", args: ["7"] } }, { steps: orig.steps }]);
    expect(ok).toBe(true);
    expect(t.steps).toBe(orig.steps);
    expect(t.acc).toBe(orig.acc);
  });

  test("triggers the input prompt with a step when stepn stopped short of it", () => {
    const orig = new Toy(cost, 50, new Set(), Infinity, true);
    orig.stepn(1000);
    orig.step(); // now waiting, like the page's continue
    const atPrompt = orig.steps;
    orig.apply({ kind: "input", args: ["3"] });
    orig.stepn(100);

    const t = new Toy(cost, 50, new Set(), Infinity, true);
    const ok = replay(t, [{ steps: atPrompt, action: { kind: "input", args: ["3"] } }, { steps: orig.steps }]);
    expect(ok).toBe(true);
    expect(t.acc).toBe(orig.acc);
  });

  test("zero-cycle instructions: matches the pc too, not just the cycle count", () => {
    const zero = (i: number) => (i >= 40 && i < 43 ? 0 : 2);
    const orig = new Toy(zero);
    orig.stepn(43); // ends after three zero-cycle instructions
    const t = new Toy(zero);
    expect(replay(t, [{ steps: orig.steps, pc: orig.pcIdx }])).toBe(true);
    expect(t.pcIdx).toBe(orig.pcIdx);
  });

  test("retries with a larger divisor after overshooting", () => {
    const big = (i: number) => (i % 3 === 0 ? 40 : 1);
    const orig = new Toy(big);
    orig.stepn(3000);
    const t = new Toy(big);
    expect(replay(t, [{ steps: orig.steps }])).toBe(true);
    expect(t.steps).toBe(orig.steps);
    expect(t.resets).toBeGreaterThan(1);
  });

  test("fails when the target is unreachable", () => {
    const t = new Toy(cost, -1, new Set(), 10);
    expect(replay(t, [{ steps: 10_000 }])).toBe(false);
  });
});
