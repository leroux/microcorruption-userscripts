import { describe, expect, test } from "bun:test";
import { DEFAULTS } from "../src/settings";
import { legendFor } from "../src/ui/legends";

const labels = (w: string, s = DEFAULTS) => legendFor(w, s)?.items.map((i) => i.label) ?? null;

describe("legends", () => {
  test("every box has a key with everything on", () => {
    for (const w of ["registers", "memory", "disassembly", "current", "callstack", "history"]) expect(legendFor(w, DEFAULTS)).not.toBeNull();
  });

  test("keys follow the settings", () => {
    expect(labels("disassembly")!.some((l) => l.includes("loop"))).toBe(true);
    expect(labels("disassembly", { ...DEFAULTS, arrows: false })!.some((l) => l.includes("loop"))).toBe(false);
    expect(labels("memory", { ...DEFAULTS, callStack: false })!.some((l) => l.includes("frame"))).toBe(false);
    expect(legendFor("memory", { ...DEFAULTS, callStack: false, changes: false })).toBeNull();
    expect(legendFor("callstack", { ...DEFAULTS, callStack: false })).toBeNull();
    expect(legendFor("registers", DEFAULTS)!.inline).toHaveLength(2);
    expect(labels("registers", { ...DEFAULTS, recentSteps: 5 })![1]).toContain("5 steps");
  });
});
