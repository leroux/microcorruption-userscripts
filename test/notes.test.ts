import { describe, expect, test } from "bun:test";
import { parseListing } from "../src/frames";
import { Notes, annotateInsn, annotateRow, notesKey, renamedListing, spanAt, type Ctx } from "../src/notes";

class MemStore {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const ROWS = [
  "440e:  3f40 0000      clr\tr15",
  "4414:  0724           jz\t$+0x10 <__do_clear_bss+0x0>",
  "441c:  9f4f f246 0024 mov\t0x46f2(r15), 0x2400(r15)",
  "4422:  f923           jnz\t$-0xc <__do_copy_data+0x8>",
  "4424:  3f40 f401      mov\t#0x1f4, r15",
  "4438:  0441           mov\tsp, r4",
  "4444:  b012 c645      call\t#0x45c6 <printf>",
  "4448:  b140 0645 0000 mov\t#0x4506 \">> \", 0x0(sp)",
  "4458:  3f40 0024      mov\t#0x2400, r15",
  "44b8:  c443 fcff      mov.b\t#0x0, -0x4(r4)",
  "4404:  1542 5c01      mov\t&0x015c, r5",
];
const LABELS = ["440e <__do_copy_data>", "4424 <__do_clear_bss>", "4438 <main>", "44b0 <conditional_unlock_door>", "45c6 <printf>"];

function ctx() {
  const store = new MemStore();
  const notes = new Notes("k", store);
  const c: Ctx = { notes, listing: parseListing(ROWS, LABELS) };
  return { store, notes, c };
}

describe("Notes store", () => {
  test("persists per key and reloads", () => {
    const { store, notes } = ctx();
    notes.rename({ kind: "addr", addr: 0x2400 }, "password");
    notes.setComment(0x4458, "  load   buffer ");
    expect(new Notes("k", store).name(0x2400)).toBe("password");
    expect(new Notes("k", store).comment(0x4458)).toBe("load buffer");
    notes.rename({ kind: "addr", addr: 0x2400 }, "");
    notes.setComment(0x4458, "");
    expect(store.m.size).toBe(0);
  });

  test("rejects bad and duplicate names", () => {
    const { notes } = ctx();
    expect(() => notes.rename({ kind: "addr", addr: 1 }, "has space")).toThrow();
    expect(() => notes.rename({ kind: "addr", addr: 1 }, "r15")).toThrow();
    expect(() => notes.rename({ kind: "addr", addr: 1 }, "0x10")).toThrow();
    notes.rename({ kind: "addr", addr: 1 }, "a");
    expect(() => notes.rename({ kind: "addr", addr: 2 }, "a")).toThrow();
    notes.rename({ kind: "addr", addr: 1 }, "a"); // same address again is fine
  });

  test("describe gives name+offset", () => {
    const { notes } = ctx();
    notes.rename({ kind: "addr", addr: 0x2400 }, "buf");
    expect(notes.describe(0x2400)).toBe("buf");
    expect(notes.describe(0x2404)).toBe("buf+0x4");
    expect(notes.describe(0x23ff)).toBeUndefined();
  });

  test("import keeps only strings", () => {
    const { notes } = ctx();
    notes.import(JSON.stringify({ names: { "2400": "buf", x: 5 }, comments: { "4400": "hi" } }));
    expect(notes.data).toEqual({ names: { "2400": "buf" }, locals: {}, comments: { "4400": "hi" } });
  });

  test("notesKey uses the level from the path", () => {
    expect(notesKey("/debugger/Novosibirsk")).toBe("mcplus.notes.Novosibirsk");
  });
});

describe("annotate", () => {
  test("unnamed rows are unchanged but have targets", () => {
    const { c } = ctx();
    for (const r of ROWS) expect(annotateRow(r, c).text).toBe(r);
    const a = annotateRow(ROWS[8], c);
    const span = spanAt(a.spans, a.text.indexOf("#0x2400") + 2)!;
    expect(span.target).toEqual({ kind: "addr", addr: 0x2400 });
    expect(spanAt(a.spans, 2)!.target).toEqual({ kind: "addr", addr: 0x4458 });
  });

  test("immediates, absolutes and indexed bases take names", () => {
    const { notes, c } = ctx();
    notes.rename({ kind: "addr", addr: 0x2400 }, "password");
    notes.rename({ kind: "addr", addr: 0x015c }, "WDTCTL");
    expect(annotateRow(ROWS[8], c).text).toBe("4458:  3f40 0024      mov\t#password, r15");
    expect(annotateRow(ROWS[2], c).text).toBe("441c:  9f4f f246 0024 mov\t0x46f2(r15), password(r15)");
    expect(annotateRow(ROWS[10], c).text).toBe("4404:  1542 5c01      mov\t&WDTCTL, r5");
    const a = annotateRow(ROWS[8], c);
    const s = spanAt(a.spans, a.text.indexOf("password"))!;
    expect(s.named).toBe(true);
    expect(a.text.slice(s.start, s.end)).toBe("#password");
  });

  test("renaming a function renames its label and every reference", () => {
    const { notes, c } = ctx();
    notes.rename({ kind: "addr", addr: 0x45c6 }, "my_printf");
    notes.rename({ kind: "addr", addr: 0x440e }, "copy");
    expect(annotateRow("45c6 <printf>", c).text).toBe("45c6 <my_printf>");
    expect(annotateRow(ROWS[6], c).text).toBe("4444:  b012 c645      call\t#my_printf");
    expect(annotateRow(ROWS[3], c).text).toBe("4422:  f923           jnz\t$-0xc <copy+0x8>");
    expect(renamedListing(c.listing, notes).labels.map((l) => l.name)).toContain("my_printf");
  });

  test("named jump targets replace the symbol", () => {
    const { notes, c } = ctx();
    notes.rename({ kind: "addr", addr: 0x4416 }, "copy_loop");
    expect(annotateRow(ROWS[3], c).text).toBe("4422:  f923           jnz\t$-0xc <copy_loop>");
  });

  test("stack variables are per function and per operand", () => {
    const { notes, c } = ctx();
    const a = annotateRow(ROWS[9], c);
    const s = spanAt(a.spans, a.text.indexOf("-0x4"))!;
    expect(s.target).toEqual({ kind: "local", fn: 0x44b0, operand: "-0x4(r4)" });
    notes.rename(s.target, "unlock_flag");
    expect(annotateRow(ROWS[9], c).text).toBe("44b8:  c443 fcff      mov.b\t#0x0, unlock_flag(r4)");
    // same operand text in another function is a different variable
    expect(annotateInsn("mov.b\t-0x4(r4), r15", 0x45d0, c).text).toBe("mov.b\t-0x4(r4), r15");
  });

  test("strings after immediates are kept", () => {
    const { notes, c } = ctx();
    notes.rename({ kind: "addr", addr: 0x4506 }, "prompt");
    expect(annotateRow(ROWS[7], c).text).toBe('4448:  b140 0645 0000 mov\t#prompt ">> ", 0x0(sp)');
  });

  test("current-instruction text (no address column)", () => {
    const { notes, c } = ctx();
    notes.rename({ kind: "addr", addr: 0x2400 }, "password");
    expect(annotateInsn("mov #0x2400, r15", 0x4458, c).text).toBe("mov #password, r15");
  });
});
