import { beforeEach, describe, expect, test } from "bun:test";
import { Emu } from "../src/emu";
import { installHooks } from "../src/hook";
import { Session, type PageUi } from "../src/session";
import { FakeCpu } from "./fake-raw";

let cpu: FakeCpu;
let s: Session;
let page: any; // what the page sees: wrapped functions
let ui: PageUi & { resets: number; refreshes: number };
/** What the page's console shows (it appends snapshot output, clears on resetDisplay). */
let shown: string;

/** The page polls snapshot_all and appends output, like the real UI. */
function poll() {
  const d = JSON.parse(page.msp430_snapshot_all("c")).data;
  shown += d.output ?? "";
  return d;
}

beforeEach(() => {
  cpu = new FakeCpu();
  page = {};
  shown = "";
  ui = {
    resets: 0,
    refreshes: 0,
    resetDisplay() {
      this.resets++;
      shown = "";
      return true;
    },
    refresh() {
      this.refreshes++;
      return true;
    },
  };
  const hooks = installHooks(page, Object.keys(cpu.api()), {
    transform: (name, args, r) => (name === "msp430_snapshot_all" ? s.transformSnapshot(r) : r),
    after: (name, args, r) => s.onCall(name, args, r),
  });
  Object.assign(page, cpu.api());
  s = new Session(new Emu(hooks.raw), ui);
  page.msp430_reset("c", "debug");
});

const step = (n = 1) => {
  for (let i = 0; i < n; i++) page.msp430_step("c");
  poll();
};

describe("Session recording", () => {
  test("reset then steps record entries with cycle counts", () => {
    step(3);
    expect(s.history.length).toBe(4);
    expect(s.history.entries.map((e) => e.meta.steps)).toEqual([0, 2, 5, 6]);
  });

  test("the page still sees output that our snapshots consumed", () => {
    step(20); // reaches the prompt at instruction 20
    page.msp430_step("c"); // waits for input, prints "prompt> "
    poll();
    expect(shown).toBe("prompt> ");
    expect(s.transcript).toBe("prompt> ");
  });

  test("the page still sees the unlocked flag when our snapshot consumed it", () => {
    cpu.unlocksAtOff = true;
    step(21);
    page.msp430_send_input("c", "01");
    // the page's continue runs to CPU off; we capture (and consume) before its poll
    for (let i = 0; i < 45; i++) page.msp430_step("c");
    const d = poll();
    expect(d.state).toBe("2");
    expect(d.unlocked).toBe(true);
    expect(d.reason).toBe("Door Unlocked.");
    expect(poll().unlocked).toBe(false); // once, like the real emulator
    // rewinding back to the solved point does not pop the dialog up again
    s.rewind(3);
    poll();
    s.rewind(s.history.length - 1);
    expect(poll().unlocked).toBe(false);
  });

  test("continue is captured when the page's poll sees the CPU stop", () => {
    page.msp430_continue("c");
    expect(s.history.length).toBe(1);
    poll();
    expect(s.history.length).toBe(1);
    cpu.runUntilStop();
    poll();
    expect(s.history.length).toBe(2);
    expect(s.history.latest!.reason).toBe("continue");
    expect(cpu.state).toBe(4);
  });

  test("input is recorded as an action even though nothing visible changed yet", () => {
    step(21);
    page.msp430_send_input("c", "41");
    expect(s.history.latest!.reason).toBe("input");
    expect(s.history.latest!.meta.action).toEqual({ kind: "input", args: ["41"] });
  });
});

describe("Session rewind", () => {
  test("replay restores registers, memory and cycle count exactly", () => {
    step(10);
    const want = s.history.entries[4];
    const r = s.rewind(4);
    expect(r).toEqual({ ok: true, mode: "replay" });
    expect(cpu.steps).toBe(want.meta.steps);
    expect(cpu.regs).toEqual(want.regs);
    expect(s.history.cursor).toBe(4);
    expect(s.history.length).toBe(11);
  });

  test("rewind across an input re-sends it, and forward works", () => {
    step(21);
    page.msp430_send_input("c", "05");
    step(10);
    const last = s.history.length - 1;
    const final = { regs: cpu.regs.slice(), steps: cpu.steps };
    expect(s.rewind(3).mode).toBe("replay");
    expect(s.rewind(last)).toEqual({ ok: true, mode: "replay" });
    expect(cpu.regs).toEqual(final.regs);
    expect(cpu.steps).toBe(final.steps);
  });

  test("restores the page's console output for the target point", () => {
    step(21); // prompt printed
    page.msp430_send_input("c", "01");
    step(45); // runs to CPU off, prints "bye"
    expect(shown).toBe("prompt> bye");
    s.rewind(2);
    poll();
    expect(shown).toBe("");
    s.rewind(s.history.length - 1);
    const d = poll();
    expect(shown).toBe("prompt> bye");
    expect(d.reason).toBe("CPUOFF flag set");
  });

  test("stepping after a rewind drops the old future", () => {
    step(10);
    s.rewind(3);
    step(1);
    expect(s.history.length).toBe(5);
    expect(s.history.atLatest).toBe(true);
  });

  test("falls back to patching when history can't be replayed", () => {
    step(10);
    s.history.entries[0].reason = "trimmed"; // simulate lost start of history
    const want = s.history.entries[5];
    const r = s.rewind(5);
    expect(r.mode).toBe("patch");
    expect(cpu.regs).toEqual(want.regs);
    expect(Buffer.from(cpu.mem).equals(Buffer.from(s.history.memoryAt(5)))).toBe(true);
  });

  test("refuses while the CPU is running", () => {
    step(3);
    page.msp430_continue("c");
    expect(s.rewind(1).ok).toBe(false);
  });

  test("replay keeps working across breakpoints", () => {
    cpu.breakpoints.add(0x4400 + 2 * 5);
    step(12);
    expect(s.rewind(11).mode).toBe("replay");
    expect(s.rewind(2).mode).toBe("replay");
  });
});

describe("Session frames", () => {
  test("records an exact frame for a single-stepped call", () => {
    cpu.insnText = (a) => (a === 0x4404 ? "b012 0050      call\t#0x5000" : "0f93           tst\tr15");
    cpu.afterExec = (count) => {
      if (count === 1) cpu.regs[1] = 0x4400; // like mov #0x4400, sp
      if (count === 3) {
        // the call at 0x4404: push 0x4408, jump to 0x5000
        cpu.regs[1] = 0x43fe;
        cpu.mem[0x43fe] = 0x08;
        cpu.mem[0x43ff] = 0x44;
        cpu.regs[0] = 0x5000;
      }
    };
    step(3);
    expect(s.history.latest!.meta.frames).toEqual([{ retSlot: 0x43fe, retAddr: 0x4408, callSite: 0x4404, exact: true }]);
    step(1);
    expect(s.history.latest!.meta.frames).toHaveLength(1);
  });
});
