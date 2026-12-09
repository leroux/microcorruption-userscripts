import { describe, expect, test } from "bun:test";
import { diffBytes, applyDiff } from "../src/diff";
import { History } from "../src/history";

const MEM = 0x10000;
const regs = (...set: [number, number][]) => {
  const r = new Array(16).fill(0);
  for (const [i, v] of set) r[i] = v;
  return r;
};

describe("diffBytes", () => {
  test("empty when identical", () => {
    const a = new Uint8Array(MEM);
    expect(diffBytes(a, a.slice()).addrs.length).toBe(0);
  });

  test("records address, before and after for each changed byte", () => {
    const a = new Uint8Array(MEM);
    const b = a.slice();
    b[0x10] = 0xaa;
    b[0xffff] = 0x01;
    const d = diffBytes(a, b);
    expect([...d.addrs]).toEqual([0x10, 0xffff]);
    expect([...d.before]).toEqual([0, 0]);
    expect([...d.after]).toEqual([0xaa, 0x01]);
  });

  test("applyDiff backwards restores the old memory", () => {
    const a = new Uint8Array(MEM);
    a[5] = 7;
    const b = a.slice();
    b[5] = 9;
    b[6] = 1;
    const d = diffBytes(a, b);
    const m = b.slice();
    applyDiff(m, d, "backward");
    expect(m).toEqual(a);
    applyDiff(m, d, "forward");
    expect(m).toEqual(b);
  });
});

describe("History", () => {
  test("first record has empty diffs", () => {
    const h = new History();
    const e = h.record("reset", regs([0, 0x4400]), new Uint8Array(MEM));
    expect(e).not.toBeNull();
    expect(h.length).toBe(1);
    expect(e!.changedRegs).toEqual([]);
    expect(e!.memDiff.addrs.length).toBe(0);
  });

  test("tracks changed registers and memory relative to previous entry", () => {
    const h = new History();
    const m0 = new Uint8Array(MEM);
    h.record("reset", regs([0, 0x4400]), m0);
    const m1 = m0.slice();
    m1[0x2400] = 0x41;
    const e = h.record("step", regs([0, 0x4402], [15, 1]), m1)!;
    expect(e.changedRegs).toEqual([0, 15]);
    expect([...e.memDiff.addrs]).toEqual([0x2400]);
    expect(h.latest).toBe(e);
  });

  test("skips identical states", () => {
    const h = new History();
    const m = new Uint8Array(MEM);
    h.record("reset", regs([0, 1]), m);
    expect(h.record("step", regs([0, 1]), m.slice())).toBeNull();
    expect(h.length).toBe(1);
  });

  test("memoryAt reconstructs any past state", () => {
    const h = new History();
    const states: Uint8Array[] = [];
    let m = new Uint8Array(MEM);
    for (let i = 0; i < 5; i++) {
      m = m.slice();
      m[0x100 + i] = i + 1;
      m[0x100] = 0x80 + i;
      states.push(m);
      h.record("step", regs([0, 0x4400 + 2 * i]), m);
    }
    for (let i = 0; i < 5; i++) expect(h.memoryAt(i)).toEqual(states[i]);
    expect(h.regsAt(3)[0]).toBe(0x4406);
  });

  test("does not alias the memory passed in", () => {
    const h = new History();
    const m = new Uint8Array(MEM);
    h.record("reset", regs(), m);
    m[1] = 1;
    expect(h.memoryAt(0)[1]).toBe(0);
  });

  test("drops oldest entries past the limit and still reconstructs", () => {
    const h = new History({ limit: 3 });
    const states: Uint8Array[] = [];
    let m = new Uint8Array(MEM);
    for (let i = 0; i < 6; i++) {
      m = m.slice();
      m[i] = 1;
      states.push(m);
      h.record("step", regs([0, i]), m);
    }
    expect(h.length).toBe(3);
    expect(h.entries[0].regs[0]).toBe(3);
    expect(h.memoryAt(0)).toEqual(states[3]);
    expect(h.entries[0].seq).toBe(3);
  });

  test("clear empties history", () => {
    const h = new History();
    h.record("reset", regs(), new Uint8Array(MEM));
    h.clear();
    expect(h.length).toBe(0);
    expect(h.latest).toBeUndefined();
  });
});

describe("History cursor", () => {
  const mk = (n: number) => {
    const h = new History();
    const states: Uint8Array[] = [];
    let m = new Uint8Array(MEM);
    for (let i = 0; i < n; i++) {
      m = m.slice();
      m[i] = i + 1;
      states.push(m);
      h.record("step", regs([0, i]), m);
    }
    return { h, states };
  };

  test("cursor follows the newest entry while recording", () => {
    const { h } = mk(3);
    expect(h.cursor).toBe(2);
    expect(h.current).toBe(h.entries[2]);
  });

  test("moving the cursor keeps future entries until something new is recorded", () => {
    const { h, states } = mk(5);
    h.setCursor(1);
    expect(h.length).toBe(5);
    expect(h.current!.regs[0]).toBe(1);
    const m = states[1].slice();
    m[0x300] = 9;
    const e = h.record("step", regs([0, 99]), m)!;
    expect(h.length).toBe(3);
    expect(h.cursor).toBe(2);
    expect(e.changedRegs).toEqual([0]);
    expect([...e.memDiff.addrs]).toEqual([0x300]);
    expect(h.memoryAt(1)).toEqual(states[1]);
    expect(h.memoryAt(2)[0x300]).toBe(9);
  });

  test("recording an identical state at a past cursor truncates nothing", () => {
    const { h, states } = mk(4);
    h.setCursor(1);
    expect(h.record("step", regs([0, 1]), states[1])).toBeNull();
    expect(h.length).toBe(4);
  });

  test("force records even when nothing changed", () => {
    const { h, states } = mk(2);
    const e = h.record("input", regs([0, 1]), states[1], { input: "41" }, { force: true });
    expect(e).not.toBeNull();
    expect(h.length).toBe(3);
  });

  test("setCursor clamps and notifies", () => {
    const { h } = mk(3);
    let seen = 0;
    h.subscribe(() => seen++);
    h.setCursor(10);
    expect(h.cursor).toBe(2);
    h.setCursor(-4);
    expect(h.cursor).toBe(0);
    expect(seen).toBe(2);
  });

  test("recent() lists entries before the cursor, newest first", () => {
    const { h } = mk(6);
    h.setCursor(4);
    expect(h.recent(3).map((e) => e.seq)).toEqual([3, 2, 1]);
    h.setCursor(1);
    expect(h.recent(3).map((e) => e.seq)).toEqual([0]);
  });
});
