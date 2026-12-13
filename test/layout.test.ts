import { describe, expect, test } from "bun:test";
import { threeColumns, twoColumns, type Needs } from "../src/ui/layout";

// widths measured on Novosibirsk at the site's default font
const n: Needs = { asm: 552, regs: 268, cur: 255, mem: 565, hist: 341, stack: 313, console: 452, io: 0 };

describe("column choice", () => {
  test("3 columns only when every column's text fits", () => {
    // 552 + 565 + 452, two 12px gaps, 28px padding
    expect(threeColumns(n, 1621)).not.toBeNull();
    expect(threeColumns(n, 1620)).toBeNull();
  });

  test("2 columns: the widest box on the right decides", () => {
    // memory (565) spans the right side: 552 + 12 + 565 + 28
    expect(twoColumns(n, 1157)).toBe("minmax(552px, 1fr) minmax(298px, 0.75fr) minmax(255px, 0.55fr)");
    expect(twoColumns(n, 1156)).toBeNull();
  });

  test("a long console line can rule out 2 columns", () => {
    expect(twoColumns({ ...n, console: 800 }, 1300)).toBeNull();
  });
});
