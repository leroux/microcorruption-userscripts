import { describe, expect, test } from "bun:test";
import { assignLanes, branchTaken, memColumns, parseBranch, tokenize, type TokenType } from "../src/ui/asm";

const show = (line: string) => tokenize(line).map((t) => [line.slice(t.start, t.end), t.type] as [string, TokenType]);

describe("tokenize", () => {
  test("listing line with immediate and register", () => {
    expect(show("4400:  3140 0044      mov\t#0x4400, sp")).toEqual([
      ["4400:", "addr"],
      ["3140 0044", "bytes"],
      ["mov", "mnemonic"],
      ["#0x4400", "imm"],
      ["sp", "reg"],
    ]);
  });

  test("jump with relative target and symbol", () => {
    expect(show("4414:  0724           jz\t$+0x10 <__do_clear_bss+0x0>")).toEqual([
      ["4414:", "addr"],
      ["0724", "bytes"],
      ["jz", "flow"],
      ["$+0x10", "rel"],
      ["<__do_clear_bss+0x0>", "sym"],
    ]);
  });

  test("indexed, absolute, byte-suffixed", () => {
    expect(show("441c:  9f4f f246 0024 mov\t0x46f2(r15), 0x2400(r15)").slice(2)).toEqual([
      ["mov", "mnemonic"],
      ["0x46f2", "num"],
      ["r15", "reg"],
      ["0x2400", "num"],
      ["r15", "reg"],
    ]);
    expect(show("4416:  8245 5c01      mov\tr5, &0x015c").slice(3)).toEqual([
      ["r5", "reg"],
      ["&0x015c", "abs"],
    ]);
    expect(show("4408:  75f3           and.b\t#-0x1, r5").slice(2, 4)).toEqual([
      ["and.b", "mnemonic"],
      ["#-0x1", "imm"],
    ]);
  });

  test("mnemonics made of hex letters are not bytes", () => {
    expect(show("4500:  0f63           addc\tr15").slice(1, 3)).toEqual([
      ["0f63", "bytes"],
      ["addc", "mnemonic"],
    ]);
  });

  test("indirect autoincrement, stack, compare, call", () => {
    expect(show("mov @r15+, r14")).toEqual([
      ["mov", "mnemonic"],
      ["@r15+", "reg"],
      ["r14", "reg"],
    ]);
    expect(show("push r11")[0][1]).toBe("stack");
    expect(show("cmp #0x7f, r15")[0][1]).toBe("compare");
    expect(show("call #0x45c6")).toEqual([
      ["call", "flow"],
      ["#0x45c6", "imm"],
    ]);
  });

  test("string literals", () => {
    expect(show("4448:  b140 0645 0000 mov\t#0x4506 \">> \", 0x0(sp)").slice(3, 5)).toEqual([
      ["#0x4506", "imm"],
      ['">> "', "str"],
    ]);
  });

  test("label lines and overwritten lines", () => {
    expect(show("4400 <__init_stack>")).toEqual([
      ["4400", "addr"],
      ["<__init_stack>", "label"],
    ]);
    expect(show("4400:    [overwritten]")[1]).toEqual(["[overwritten]", "comment"]);
  });
});

describe("parseBranch", () => {
  test("relative jumps forward and back", () => {
    expect(parseBranch("4414:  0724           jz\t$+0x10 <__do_clear_bss+0x0>")).toEqual({
      from: 0x4414,
      to: 0x4424,
      mnemonic: "jz",
      conditional: true,
    });
    expect(parseBranch("4422:  f923           jnz\t$-0xc <__do_copy_data+0x8>")!.to).toBe(0x4416);
    expect(parseBranch("4500:  ff3f           jmp\t$+0x0")!.conditional).toBe(false);
  });

  test("absolute br, and non-branches", () => {
    expect(parseBranch("4500:  3040 4044      br\t#0x4440")!.to).toBe(0x4440);
    expect(parseBranch("4400:  3140 0044      mov\t#0x4400, sp")).toBeNull();
    expect(parseBranch("4500:  b012 c645      call\t#0x45c6")).toBeNull();
  });
});

describe("branchTaken", () => {
  test("flags", () => {
    expect(branchTaken("jz", 2)).toBe(true);
    expect(branchTaken("jnz", 2)).toBe(false);
    expect(branchTaken("jc", 1)).toBe(true);
    expect(branchTaken("jlo", 1)).toBe(false);
    expect(branchTaken("jn", 4)).toBe(true);
    expect(branchTaken("jge", 4 | 0x100)).toBe(true);
    expect(branchTaken("jl", 4)).toBe(true);
    expect(branchTaken("jmp", 0)).toBe(true);
    expect(branchTaken("mov", 0)).toBeNull();
  });
});

describe("assignLanes", () => {
  test("overlapping spans get different lanes, disjoint ones share", () => {
    const lanes = assignLanes([
      { a: 0, b: 10 },
      { a: 2, b: 4 },
      { a: 12, b: 14 },
      { a: 3, b: 8 },
    ]);
    expect(lanes[1]).toBe(0);
    expect(lanes[2]).toBe(0);
    expect(new Set([lanes[0], lanes[1], lanes[3]]).size).toBe(3);
  });
});

describe("memColumns", () => {
  const line = "4400: 3140 0044 1542 5c01 75f3 35d0 085a 3f40   1@.D.B\\.u.5..Z?@";
  test("hex and ascii columns", () => {
    const c = memColumns(line)!;
    expect(line.slice(...c.hex(0))).toBe("31");
    expect(line.slice(...c.hex(1))).toBe("40");
    expect(line.slice(...c.hex(7))).toBe("01");
    expect(line.slice(...c.hex(15))).toBe("40");
    expect(line.slice(...c.ascii(0))).toBe("1");
    expect(line.slice(...c.ascii(15))).toBe("@");
  });
  test("collapsed lines have no columns", () => {
    expect(memColumns("0030: *")).toBeNull();
  });
});
