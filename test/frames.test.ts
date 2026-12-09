import { describe, expect, test } from "bun:test";
import { callBefore, locate, parseListing, scanStack, symbolize, updateFrames, viewFrames, word, type FrameRec } from "../src/frames";

// A slice of Novosibirsk's listing.
const listing = parseListing(
  [
    "4400:  3140 0044      mov\t#0x4400, sp",
    "4438:  0441           mov\tsp, r4",
    "445c:  b012 8a45      call\t#0x458a <getsn>",
    "4460:  3e40 0024      mov\t#0x2400, r14",
    "446a:  b012 dc46      call\t#0x46dc <strcpy>",
    "446e:  3f40 0024      mov\t#0x2400, r15",
    "458a:  0e12           push\tr14",
    "4598:  3041           ret",
    "46dc:  0d4f           mov\tr15, r13",
    "46ee:  3041           ret",
  ],
  ["4400 <__init_stack>", "4438 <main>", "44da .strings:", "458a <getsn>", "46dc <strcpy>"],
);

const mem = () => new Uint8Array(0x10000);
const put = (m: Uint8Array, a: number, w: number) => {
  m[a] = w & 0xff;
  m[a + 1] = w >> 8;
};
const regs = (pc: number, sp: number) => {
  const r = new Array(16).fill(0);
  r[0] = pc;
  r[1] = sp;
  return r;
};

describe("listing", () => {
  test("parses instruction lengths, labels and the initial stack pointer", () => {
    expect(listing.insns.get(0x445c)).toMatchObject({ len: 4, mnemonic: "call" });
    expect(listing.insns.get(0x458a)!.len).toBe(2);
    expect(listing.stackTop).toBe(0x4400);
    expect(listing.labels.map((l) => l.name)).toEqual(["__init_stack", "main", ".strings", "getsn", "strcpy"]);
  });

  test("symbolize", () => {
    expect(symbolize(listing, 0x4438)).toBe("main");
    expect(symbolize(listing, 0x446e)).toBe("main+0x36");
    expect(symbolize(listing, 0x46e0)).toBe("strcpy+0x4");
  });

  test("callBefore recognises return addresses", () => {
    expect(callBefore(listing, 0x4460)!.addr).toBe(0x445c);
    expect(callBefore(listing, 0x446e)!.addr).toBe(0x446a);
    expect(callBefore(listing, 0x4462)).toBeUndefined();
  });
});

describe("scanStack", () => {
  test("finds words that point just after a call", () => {
    const m = mem();
    put(m, 0x43f0, 0x4460);
    put(m, 0x43f2, 0x1234);
    put(m, 0x43f8, 0x446e);
    const f = scanStack(listing, m, 0x43ec, 0x4400);
    expect(f.map((x) => [x.retSlot, x.retAddr, x.exact])).toEqual([
      [0x43f0, 0x4460, false],
      [0x43f8, 0x446e, false],
    ]);
  });
});

describe("updateFrames", () => {
  test("a single-stepped call pushes an exact frame; ret pops it", () => {
    const m = mem();
    put(m, 0x43fe, 0x4460);
    const call = { pc: 0x445c, mnemonic: "call", len: 4 };
    const a = updateFrames(listing, [], call, 0x4400, regs(0x458a, 0x43fe), m);
    expect(a.frames).toEqual([{ retSlot: 0x43fe, retAddr: 0x4460, callSite: 0x445c, exact: true }]);
    const b = updateFrames(listing, a.frames, { pc: 0x4598, mnemonic: "ret", len: 2 }, 0x43fe, regs(0x4460, 0x4400), m);
    expect(b.frames).toEqual([]);
    expect(b.badReturn).toBeUndefined();
  });

  test("ret to a clobbered address is reported", () => {
    const m = mem();
    const prev: FrameRec[] = [{ retSlot: 0x43fe, retAddr: 0x4460, exact: true }];
    put(m, 0x43fe, 0x4141);
    const r = updateFrames(listing, prev, { pc: 0x4598, mnemonic: "ret", len: 2 }, 0x43fe, regs(0x4141, 0x4400), m);
    expect(r.badReturn).toEqual({ expected: 0x4460, actual: 0x4141 });
  });

  test("ordinary steps keep frames without rescanning", () => {
    const m = mem();
    put(m, 0x43f0, 0x4460); // looks like a return address, but we know better
    const prev: FrameRec[] = [{ retSlot: 0x43fe, retAddr: 0x446e, exact: true }];
    const r = updateFrames(listing, prev, { pc: 0x46dc, mnemonic: "mov", len: 2 }, 0x43ec, regs(0x46de, 0x43ec), m);
    expect(r.frames).toEqual(prev);
  });

  test("after an unwatched transition, scans only below known frames", () => {
    const m = mem();
    put(m, 0x43fe, 0x446e);
    put(m, 0x43f0, 0x4460); // new frame created during continue
    put(m, 0x4300, 0x4460); // stale garbage below sp: ignored
    const prev: FrameRec[] = [{ retSlot: 0x43fe, retAddr: 0x446e, exact: true }];
    const r = updateFrames(listing, prev, null, 0x43fe, regs(0x4590, 0x43e0), m);
    expect(r.frames.map((f) => [f.retSlot, f.exact])).toEqual([
      [0x43f0, false],
      [0x43fe, true],
    ]);
  });

  test("frames above the new sp are dropped (returned past them)", () => {
    const prev: FrameRec[] = [
      { retSlot: 0x43f0, retAddr: 0x4460, exact: true },
      { retSlot: 0x43fe, retAddr: 0x446e, exact: true },
    ];
    const r = updateFrames(listing, prev, null, 0x43e0, regs(0x4470, 0x43f8), mem());
    expect(r.frames.map((f) => f.retSlot)).toEqual([0x43fe]);
  });
});

describe("viewFrames", () => {
  test("names functions, splits the stack, and flags clobbered slots", () => {
    const m = mem();
    put(m, 0x43f0, 0x4141); // was 0x4460
    put(m, 0x43fe, 0x446e);
    const frames: FrameRec[] = [
      { retSlot: 0x43f0, retAddr: 0x4460, exact: true },
      { retSlot: 0x43fe, retAddr: 0x446e, exact: false },
    ];
    const v = viewFrames(listing, frames, regs(0x46e0, 0x43e8), m);
    expect(v.map((f) => [f.fn, f.lo.toString(16), f.hi.toString(16), f.clobbered])).toEqual([
      ["strcpy", "43e8", "43f2", 0x4141],
      ["main", "43f2", "4400", undefined],
      ["main", "4400", "4400", undefined],
    ]);
    expect(locate(v, 0x43ea)).toMatchObject({ offset: 2, frame: { depth: 0 } });
    expect(locate(v, 0x43f4)!.frame.depth).toBe(1);
    expect(word(m, 0x43fe)).toBe(0x446e);
  });

  test("no frames before the stack pointer is set", () => {
    expect(viewFrames(listing, [], regs(0x4400, 0), mem())).toEqual([]);
  });
});

import { depthLabel } from "../src/ui/callstack";
describe("frame bracket labels", () => {
  test("groups depths compactly", () => {
    expect(depthLabel([2])).toBe("#2");
    expect(depthLabel([1, 2])).toBe("#1,2");
    expect(depthLabel([3, 1, 2])).toBe("#1–3");
    expect(depthLabel([0, 2, 3])).toBe("#0,2,3");
  });
});
