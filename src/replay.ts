import { CpuState } from "./emu";

/** A user action that changed CPU state outside of execution. */
export interface Action {
  kind: "input" | "setregs" | "setmem";
  /** Arguments to the emulator call, without the cpu id. */
  args: any[];
}

/** Minimal control surface replay needs. */
export interface Machine {
  reset(): void;
  /** Execute up to n instructions; may stop early (breakpoint, input wait, CPU off). */
  stepn(n: number): void;
  step(): void;
  status(): { steps: number; state: number; pc?: number };
  apply(action: Action): void;
}

/** Replay target: run until the cycle counter reaches `steps`, then apply `action` if any. */
export interface Waypoint {
  steps: number;
  /**
   * Expected pc at that point. Some instructions take no cycles, so the cycle
   * count alone can match several consecutive instructions.
   */
  pc?: number;
  action?: Action;
}

type RunResult = "ok" | "overshoot" | "stuck";

/**
 * Run until the cycle counter equals target. stepn counts instructions but
 * the counter is in cycles, so step in chunks of remaining/divisor
 * instructions (never overshooting if no instruction costs more than
 * `divisor` cycles), then single-step the rest.
 */
export function runTo(m: Machine, target: number, divisor: number, pc?: number): RunResult {
  for (let guard = 0; guard < 1_000_000; guard++) {
    const { steps, state } = m.status();
    if (steps === target) return pc === undefined ? "ok" : alignPc(m, target, pc);
    if (steps > target) return "overshoot";
    if (state === CpuState.Off || state === CpuState.WaitingInput) return "stuck";
    const rem = target - steps;
    if (rem > divisor * 4) m.stepn(Math.floor(rem / divisor));
    else m.step();
    if (m.status().steps === steps) {
      // stopped on a breakpoint without moving; single-step past it
      m.step();
      if (m.status().steps === steps) return "stuck";
    }
  }
  return "stuck";
}

/** At the right cycle count; single-step through zero-cycle instructions until pc matches. */
function alignPc(m: Machine, target: number, pc: number): RunResult {
  for (let i = 0; i < 32; i++) {
    const s = m.status();
    if (s.pc === undefined || s.pc === pc) return "ok";
    if (s.steps !== target || s.state === CpuState.Off || s.state === CpuState.WaitingInput) return "stuck";
    m.step();
    if (m.status().steps !== target) return "stuck";
  }
  return "stuck";
}

/**
 * Reset the machine and re-execute up to the last waypoint, re-applying
 * actions (input, register/memory edits) at the cycle counts they happened.
 * Returns false if the machine could not be brought to that point.
 */
export function replay(m: Machine, waypoints: Waypoint[], divisors = [8, 32, 128]): boolean {
  attempt: for (const divisor of divisors) {
    m.reset();
    for (const wp of waypoints) {
      const r = runTo(m, wp.steps, divisor, wp.pc);
      if (r === "overshoot") continue attempt;
      if (r === "stuck") return false;
      if (wp.action?.kind === "input" && m.status().state !== CpuState.WaitingInput) {
        // stepn stops at the input routine without entering the waiting
        // state; one more step starts waiting (without using cycles).
        const before = m.status().steps;
        m.step();
        const s = m.status();
        if (s.state !== CpuState.WaitingInput || s.steps !== before) return false;
      }
      if (wp.action) m.apply(wp.action);
    }
    return true;
  }
  return false;
}
