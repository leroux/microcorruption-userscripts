import { describe, expect, test } from "bun:test";
import { fileName } from "../scripts/paper";
import { findLevel, jumpTarget, landings, levelManual, linkTarget, parseListing, shownBytes, summarize } from "../scripts/paper/level";
import { levelHtml, paginate, rowText, wrap } from "../scripts/paper/pages";

const LISTING = `4400 <__init_stack>
4400:  3140 0044      mov\t#0x4400, sp
4404:  2f83           decd\tr15
4406 .strings:
4406: "Say \\"hi\\".\\n"
`;

describe("parseListing", () => {
  test("labels, code and strings", () => {
    expect(parseListing(LISTING)).toEqual([
      { kind: "label", addr: 0x4400, bytes: "", text: "<__init_stack>" },
      { kind: "code", addr: 0x4400, bytes: "3140 0044", text: "mov #0x4400, sp" },
      { kind: "code", addr: 0x4404, bytes: "2f83", text: "decd r15" },
      { kind: "label", addr: 0x4406, bytes: "", text: ".strings:" },
      { kind: "string", addr: 0x4406, bytes: "", text: '"Say \\"hi\\".\\n"' },
    ]);
  });
  test("rejects a line it doesn't understand", () => {
    expect(() => parseListing("what is this")).toThrow("what is this");
  });
});

test("shownBytes covers code bytes and strings", () => {
  const mem = new Uint8Array(0x10000);
  mem.set(Buffer.from('Say "hi".\n'), 0x4406);
  const shown = shownBytes(parseListing(LISTING), mem);
  expect([...shown].slice(0, 6)).toEqual([[0x4400, 0x31], [0x4401, 0x40], [0x4402, 0x00], [0x4403, 0x44], [0x4404, 0x2f], [0x4405, 0x83]]);
  const text = [...shown].filter(([a]) => a >= 0x4406).map(([, b]) => String.fromCharCode(b)).join("");
  expect(text).toBe('Say "hi".\n');
});

test("shownBytes ignores a string that doesn't match memory", () => {
  const mem = new Uint8Array(0x10000).fill(0xe0, 0x4406, 0x4420);
  expect([...shownBytes(parseListing(LISTING), mem).keys()].some((a) => a >= 0x4406)).toBe(false);
});

describe("summarize", () => {
  test("skips shown and zero bytes, folds repeats", () => {
    const mem = new Uint8Array(0x10000);
    mem.set([0x31, 0x40], 0x4400);
    mem.set([0x00, 0x44, 0x41, 0x42], 2);
    for (let a = 0xff80; a < 0xfffe; a += 2) mem.set([0x7e, 0x44], a);
    mem.set([0x00, 0x44], 0xfffe);
    expect(summarize(mem, new Map([[0x4400, 0x31], [0x4401, 0x40]]))).toEqual([
      "0002: 0044 4142  .DAB",
      "ff80-fffd: 7e44 repeated",
      "fffe: 0044  .D",
    ]);
  });
  test("a single unshown byte next to shown ones is reported", () => {
    const mem = new Uint8Array(0x10000);
    mem.set([0x41, 0x05], 0x5000);
    expect(summarize(mem, new Map([[0x5000, 0x41]]))).toEqual(["5000: 4105  A."]);
  });
});

test("findLevel ignores case and punctuation", () => {
  const names = ["New Orleans", "St. John's"];
  expect(findLevel("st johns", names)).toBe("St. John's");
  expect(findLevel("neworleans", names)).toBe("New Orleans");
  expect(findLevel("Atlantis", names)).toBeUndefined();
});

test("wrap keeps every character and indents continuations", () => {
  const text = '451f "' + "word ".repeat(12) + "x".repeat(40) + '"';
  const lines = wrap(text, 30, 5);
  expect(lines.length).toBeGreaterThan(3);
  expect(lines.every((l) => l.length <= 30)).toBe(true);
  expect(lines[0] + lines.slice(1).map((l) => l.slice(5)).join("")).toBe(text);
  expect(wrap("short", 30, 5)).toEqual(["short"]);
});

test("paginate fills columns in order and keeps a label with its code", () => {
  const line = (html: string, keep = false) => ({ html, keep });
  const pages = paginate([line("a"), line("b"), line("L", true), line("c"), line("d")], 3, 1);
  expect(pages.map((p) => p.map((c) => c.map((l) => l.html)))).toEqual([[["a", "b"]], [["L", "c", "d"]]]);
  expect(paginate([line("a"), line("b"), line("c")], 1, 2).map((p) => p.length)).toEqual([2, 1]);
});

test("the level number leads the file name, the title and every page header", () => {
  const level = { number: 1, name: "St. John's", regs: Array(16).fill(0), rows: parseListing(LISTING), mem: new Uint8Array(0x10000), manual: [] };
  expect(fileName(level, "print")).toBe("print/01-St-Johns-print.pdf");
  expect(fileName({ number: 14, name: "Cold Lake" }, "tablet")).toBe("tablet/14-Cold-Lake-tablet.pdf");
  const html = levelHtml(level, "print");
  expect(html).toContain("<title>01 St. John's</title>");
  expect(html.match(/<header><b>01 St\. John's<\/b>/g)?.length).toBe(html.match(/<section>/g)!.length);
});

test("the trace grid has its own page, and the text fills the pages before it", () => {
  for (const version of ["print", "tablet"] as const) {
    for (let n = 1; n < 700; n += 7) {
      const rows = Array.from({ length: n }, (_, i) => ({ kind: "code" as const, addr: 0x4400 + 2 * i, bytes: "0f43", text: "clr r15" }));
      const html = levelHtml({ number: 1, name: "Sydney", regs: Array(16).fill(0), rows, mem: new Uint8Array(0x10000), manual: [] }, version);
      expect(html.match(/0f43/g)!.length).toBe(n);
      const pages = html.split("<section>").slice(1);
      const lines = pages.slice(version === "tablet" ? 1 : 0).map((p) => p.split('<div class="line">').length - 1);
      if (version === "tablet") expect(pages.shift()).toContain("Functions");
      expect(pages.map((p) => p.includes("<caption>Registers"))).toEqual(pages.map((_, i) => i === pages.length - 1));
      expect(lines.pop()).toBe(0);
      if (lines.length > 1) expect(lines.at(-1)! / lines[0]).toBeGreaterThan(0.5);
    }
  }
});

test("jumps show where they go, and the lines they land on are marked", () => {
  const rows = parseListing("4416:  8245 5c01      mov\tr5, &0x015c\n4422:  f923           jnz\t$-0xc <__do_copy_data+0x8>\n4424:  033c           jmp\t$+0x8 <main>\n");
  expect(rows.map(jumpTarget)).toEqual([undefined, 0x4416, 0x442c]);
  const targets = new Set([0x4416]);
  expect(rows.slice(0, 2).map((r) => rowText(r, targets))).toEqual([
    ">4416 8245 5c01      mov r5, &0x015c",
    " 4422 f923           jnz $-0xc <__do_copy_data+0x8> \u2192 4416",
  ]);
});

test("paginate drops a gap at the top of a column", () => {
  const line = (html: string) => ({ html });
  const gap = { html: "", gap: true };
  const text = (per: number) => paginate([gap, line("a"), line("b"), gap, line("c")], per, 1).map((p) => p[0].map((l) => l.html));
  expect(text(2)).toEqual([["a", "b"], ["c"]]);
  expect(text(4)).toEqual([["a", "b", "", "c"]]);
});

const MANUAL = `Lockitall                                            LOCKIT PRO r b.02
______________________________________________________________________

              User Manual: Lockitall LockIT Pro, rev b.02
______________________________________________________________________

OVERVIEW

    - We have fixed issues  with passwords
      which may be too long.
    - This lock is attached the the LockIT Pro HSM-1.

DETAILS

    The LockIT Pro b.02  is the first of a new series  of locks. It is
    controlled by a  MSP430 microcontroller.

    LockIT Pro Hardware Security Module 1 stores the login password.

    New state-of-
    the-art locks.

    8000000630410123456789abcdef0123456789abcdef
    0123456789

    This is Software Revision 02.

(c) 2013 LOCKITALL                                            Page 1/1`.split("\n");

test("levelManual keeps what is specific to the level", () => {
  expect(levelManual("Cusco", MANUAL)).toEqual({
    lock: "LockIT Pro rev b.02",
    paragraphs: [
      "- We have fixed issues with passwords which may be too long.",
      "- This lock is attached the the LockIT Pro HSM-1.",
      "New state-of-the-art locks.",
      "8000000630410123456789abcdef0123456789abcdef0123456789",
    ],
  });
  // the level that introduces the module keeps its description
  expect(levelManual("Hanoi", MANUAL).paragraphs).toContain("LockIT Pro Hardware Security Module 1 stores the login password.");
  expect(levelManual("Tutorial", [])).toEqual({ lock: "", paragraphs: [] });
});

test("landings ignores jumps in data that is only printed as code", () => {
  const rows = parseListing(`4400 <main>
4400:  0f93           tst\tr15
4402:  0124           jz\t$+0x4 <main+0x6>
4404:  1f53           inc\tr15
4406:  3041           ret
4408:  7465           addc.b\t@r5+, r4
440a:  fc3f           jmp\t$-0x6 <main+0x4>
440c <other>
440c:  fe3f           jmp\t$-0x2 <main+0xa>
`);
  // 440a is after a ret and nothing leads to it from <main>, but <other> jumps there
  expect([...landings(rows)].sort()).toEqual([0x4404, 0x4406, 0x440a]);
  expect([...landings(rows.slice(0, 7))]).toEqual([0x4406]);
});

test("landings treats push pc and jmp as a call, which returns (Hollywood)", () => {
  const rows = parseListing(`4400 <main>
4400:  0012           push\tpc
4402:  033c           jmp\t$+0x8 <decrypt>
4404:  3f53           add\t#-0x1, r15
4406:  fe23           jnz\t$-0x2 <main+0x4>
4408:  3041           ret
440a <decrypt>
440a:  3041           ret
`);
  expect([...landings(rows)].sort()).toEqual([0x4404, 0x440a]);
});

const LINKED = `4400 <main>
4400:  3f40 0c44      mov	#0x440c "Hi", r15
4404:  b012 0a44      call	#0x440a <puts>
4408:  fb3f           jmp	$-0x8 <main+0x0>
440a <puts>
440a:  3041           ret
440c .strings:
440c: "Hi"
`;

test("linkTarget: calls, jumps and addresses the site explains", () => {
  const rows = parseListing(LINKED);
  const links = rows.map((r) => linkTarget(r));
  expect(links).toEqual([
    undefined,
    { addr: 0x440c, from: 4, to: 16 },
    { addr: 0x440a, from: 5, to: 19 },
    { addr: 0x4400, from: 4, to: 20 },
    undefined, undefined, undefined, undefined,
  ]);
  const [, plain] = parseListing("4400 <main>\n4400:  3f40 0c44      mov	#0x440c, r15\n");
  expect(linkTarget(plain)).toBeUndefined();
});

test("the tablet version links calls, jumps and strings, and lists the functions; print has no links", () => {
  const level = { number: 1, name: "Sydney", regs: Array(16).fill(0), rows: parseListing(LINKED), mem: new Uint8Array(0x10000), manual: [] };
  const html = levelHtml(level, "tablet");
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  const hrefs = [...html.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
  expect(hrefs.filter((h) => !ids.includes(h))).toEqual([]);
  expect(hrefs).toContain("a440a");
  expect(hrefs).toContain("a440c");
  expect(html.split("<section>")[1].replace(/<[^>]+>/g, "")).toContain("&lt;puts>&lt;main> 4404");
  expect(levelHtml(level, "print")).not.toContain("<a ");
});
