// ==UserScript==
// @name         Microcorruption+
// @namespace    https://github.com/leroux/microcorruption-userscripts
// @version      0.1.0
// @description  Debugger upgrades for microcorruption.com: execution history / time travel, change highlighting, and more.
// @match        https://microcorruption.com/*
// @run-at       document-start
// @grant        none
// @inject-into  page
// @downloadURL  https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js
// @updateURL    https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js
// ==/UserScript==
(() => {

  // src/emu.ts
  var API_NAMES = [
    "msp430_create",
    "msp430_load",
    "msp430_reset",
    "msp430_state",
    "msp430_step",
    "msp430_step_over",
    "msp430_step_out",
    "msp430_stepn",
    "msp430_continue",
    "msp430_send_input",
    "msp430_getregs",
    "msp430_setregs",
    "msp430_memory",
    "msp430_updatememory",
    "msp430_printable_memory",
    "msp430_renderable_memory",
    "msp430_snapshot_all",
    "msp430_insns",
    "msp430_disasm",
    "msp430_event",
    "msp430_events",
    "msp430_get_rand_sequence"
  ];
  var CpuState = {
    Stopped: 0,
    Running: 1,
    Off: 2,
    WaitingInput: 4
  };

  class Emu {
    raw;
    constructor(raw) {
      this.raw = raw;
    }
    call(name, ...args) {
      const fn = this.raw[name];
      if (!fn)
        throw new Error(`${name} not available yet`);
      const out = fn(...args);
      return typeof out === "string" ? JSON.parse(out) : out;
    }
    regs(cpu) {
      return this.call("msp430_getregs", cpu).data.regs.slice();
    }
    memory(cpu) {
      const bin = atob(this.call("msp430_memory", cpu, "0", "0").raw);
      const mem = new Uint8Array(bin.length);
      for (let i = 0;i < bin.length; i++)
        mem[i] = bin.charCodeAt(i);
      return mem;
    }
    snapshot(cpu) {
      return this.call("msp430_snapshot_all", cpu).data;
    }
    insnAt(cpu, addr) {
      try {
        return this.call("msp430_insns", cpu, String(addr), "1", "1").data.insns[0];
      } catch {
        return;
      }
    }
  }

  // src/diff.ts
  var EMPTY_DIFF = Object.freeze({
    addrs: new Uint32Array(0),
    before: new Uint8Array(0),
    after: new Uint8Array(0)
  });
  function diffBytes(prev, next) {
    const n = Math.min(prev.length, next.length);
    let count = 0;
    for (let i = 0;i < n; i++)
      if (prev[i] !== next[i])
        count++;
    if (count === 0)
      return EMPTY_DIFF;
    const addrs = new Uint32Array(count);
    const before = new Uint8Array(count);
    const after = new Uint8Array(count);
    for (let i = 0, j = 0;i < n; i++) {
      if (prev[i] !== next[i]) {
        addrs[j] = i;
        before[j] = prev[i];
        after[j] = next[i];
        j++;
      }
    }
    return { addrs, before, after };
  }
  function applyDiff(mem, d, dir) {
    const src = dir === "forward" ? d.after : d.before;
    for (let i = 0;i < d.addrs.length; i++)
      mem[d.addrs[i]] = src[i];
  }

  // src/history.ts
  class History {
    entries = [];
    head = null;
    nextSeq = 0;
    limit;
    listeners = new Set;
    constructor(opts = {}) {
      this.limit = opts.limit ?? 200000;
    }
    get length() {
      return this.entries.length;
    }
    get latest() {
      return this.entries[this.entries.length - 1];
    }
    record(reason, regs, mem, meta = {}) {
      const prev = this.latest;
      let memDiff = EMPTY_DIFF;
      let changedRegs = [];
      if (prev && this.head) {
        memDiff = diffBytes(this.head, mem);
        for (let i = 0;i < 16; i++)
          if (prev.regs[i] !== regs[i])
            changedRegs.push(i);
        if (memDiff.addrs.length === 0 && changedRegs.length === 0)
          return null;
      }
      const entry = {
        seq: this.nextSeq++,
        reason,
        regs: regs.slice(0, 16),
        changedRegs,
        memDiff,
        meta,
        time: Date.now()
      };
      this.entries.push(entry);
      this.head = mem.slice();
      if (this.entries.length > this.limit) {
        this.entries.splice(0, this.entries.length - this.limit);
        this.entries[0] = { ...this.entries[0], changedRegs: [], memDiff: EMPTY_DIFF };
      }
      this.emit(entry);
      return entry;
    }
    clear() {
      this.entries = [];
      this.head = null;
      this.nextSeq = 0;
      this.emit(null);
    }
    regsAt(i) {
      return this.entries[i].regs.slice();
    }
    memoryAt(i) {
      if (!this.head || i < 0 || i >= this.entries.length)
        throw new RangeError(`no entry ${i}`);
      const mem = this.head.slice();
      for (let j = this.entries.length - 1;j > i; j--)
        applyDiff(mem, this.entries[j].memDiff, "backward");
      return mem;
    }
    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }
    emit(e) {
      for (const fn of this.listeners) {
        try {
          fn(e);
        } catch (err) {
          console.error("[mc+] history listener failed", err);
        }
      }
    }
  }

  // src/hook.ts
  function installHooks(target, names, h) {
    const raw = {};
    const wrapped = {};
    let ready = false;
    const safe = (label, f) => {
      try {
        f();
      } catch (err) {
        console.error(`[mc+] ${label} hook failed`, err);
      }
    };
    const checkReady = () => {
      if (!ready && names.every((n) => raw[n])) {
        ready = true;
        if (h.onReady)
          safe("onReady", h.onReady);
      }
    };
    const wrap = (name, fn) => function(...args) {
      if (h.before)
        safe(name, () => h.before(name, args));
      const result = fn.apply(this, args);
      if (h.after)
        safe(name, () => h.after(name, args, result));
      return result;
    };
    const set = (name, fn) => {
      if (typeof fn === "function") {
        raw[name] = fn;
        wrapped[name] = wrap(name, fn);
      } else {
        raw[name] = wrapped[name] = fn;
      }
    };
    for (const name of names) {
      const existing = target[name];
      Object.defineProperty(target, name, {
        configurable: true,
        enumerable: true,
        get: () => wrapped[name],
        set: (fn) => {
          set(name, fn);
          checkReady();
        }
      });
      if (existing !== undefined)
        set(name, existing);
    }
    checkReady();
    return { raw };
  }

  // src/recorder.ts
  var MUTATING = {
    msp430_step: "step",
    msp430_step_over: "step over",
    msp430_step_out: "step out",
    msp430_stepn: "step n",
    msp430_continue: "continue",
    msp430_send_input: "input",
    msp430_setregs: "set reg",
    msp430_updatememory: "set mem",
    msp430_reset: "reset"
  };

  class Recorder {
    emu;
    history;
    pending = null;
    cpu = null;
    enabled = true;
    constructor(emu, history) {
      this.emu = emu;
      this.history = history;
    }
    onCall(name, args, result) {
      if (!this.enabled)
        return;
      const cpu = args[0];
      if (typeof cpu !== "string")
        return;
      if (name === "msp430_load") {
        this.cpu = cpu;
        this.pending = null;
        this.history.clear();
        return;
      }
      if (name === "msp430_snapshot_all") {
        if (this.pending && this.pending.cpu === cpu) {
          const state = parseState(result);
          if (state !== undefined && state !== CpuState.Running) {
            const { reason } = this.pending;
            this.pending = null;
            this.capture(cpu, reason);
          }
        }
        return;
      }
      const reason = MUTATING[name];
      if (!reason)
        return;
      this.cpu = cpu;
      if (name === "msp430_reset") {
        this.pending = null;
        this.history.clear();
      }
      const snap = this.emu.snapshot(cpu);
      if (Number(snap.state) === CpuState.Running) {
        this.pending = { cpu, reason };
      } else {
        this.pending = null;
        this.capture(cpu, reason, snap);
      }
    }
    capture(cpu, reason, snap) {
      const regs = this.emu.regs(cpu);
      const mem = this.emu.memory(cpu);
      snap ??= this.emu.snapshot(cpu);
      return this.history.record(reason, regs, mem, {
        steps: snap.steps,
        state: Number(snap.state),
        next: this.emu.insnAt(cpu, regs[0])
      });
    }
  }
  function parseState(result) {
    try {
      const obj = typeof result === "string" ? JSON.parse(result) : result;
      const state = obj?.data?.state;
      return state === undefined ? undefined : Number(state);
    } catch {
      return;
    }
  }

  // src/main.ts
  var hex4 = (n) => n.toString(16).padStart(4, "0");
  var REG_NAMES = ["pc", "sp", "sr", "cg", ...Array.from({ length: 12 }, (_, i) => `r${i + 4}`)];
  var history = new History;
  var recorder = null;
  var hooks = installHooks(window, [...API_NAMES], {
    after: (name, args, result) => recorder?.onCall(name, args, result),
    onReady: () => console.info("[mc+] emulator API hooked")
  });
  var emu = new Emu(hooks.raw);
  recorder = new Recorder(emu, history);
  function describe(e) {
    const regs = e.changedRegs.map((i) => `${REG_NAMES[i]}=${hex4(e.regs[i])}`).join(" ");
    const d = e.memDiff;
    const mem = Array.from(d.addrs.slice(0, 16), (a, i) => `${hex4(a)}:${d.before[i].toString(16).padStart(2, "0")}→${d.after[i].toString(16).padStart(2, "0")}`).join(" ");
    const more = d.addrs.length > 16 ? ` (+${d.addrs.length - 16})` : "";
    return `#${e.seq} ${e.reason}  ${regs}${mem ? "  mem " + mem + more : ""}  next: ${e.meta.next ?? "?"}`;
  }
  window.mcplus = {
    history,
    emu,
    raw: hooks.raw,
    recorder,
    describe,
    log(n = 10) {
      for (const e of history.entries.slice(-n))
        console.log(describe(e));
    }
  };
  function mountBadge() {
    const el = document.createElement("div");
    el.id = "mcplus-badge";
    el.title = "Microcorruption+ — history entries recorded (mcplus.log() in console)";
    Object.assign(el.style, {
      position: "fixed",
      right: "8px",
      bottom: "8px",
      zIndex: "99999",
      font: "11px ui-monospace, monospace",
      padding: "3px 7px",
      borderRadius: "4px",
      background: "rgba(20,30,40,.85)",
      color: "#9fd",
      pointerEvents: "none"
    });
    const render = (e) => {
      el.textContent = e ? `MC+ ${history.length} • ${e.reason}` : "MC+ ready";
    };
    render(history.latest ?? null);
    history.subscribe(render);
    document.body.appendChild(el);
  }
  if (document.body)
    mountBadge();
  else
    document.addEventListener("DOMContentLoaded", mountBadge, { once: true });
})();
