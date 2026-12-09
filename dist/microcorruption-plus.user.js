// ==UserScript==
// @name         Microcorruption+
// @namespace    https://github.com/leroux/microcorruption-userscripts
// @version      0.2.0
// @description  Debugger upgrades for microcorruption.com: execution history / time travel, change highlighting, and more.
// @match        https://microcorruption.com/*
// @run-at       document-start
// @grant        none
// @inject-into  page
// @downloadURL  https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js
// @updateURL    https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js
// ==/UserScript==
(function () {
  function main() {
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
      return typeof out === "string" && /^[[{]/.test(out) ? JSON.parse(out) : out;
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
    snapshotRaw(cpu) {
      const d = this.call("msp430_snapshot_all", cpu).data;
      return { ...d, state: Number(d.state) };
    }
    state(cpu) {
      return Number(this.call("msp430_state", cpu).data.state);
    }
    insnAt(cpu, addr) {
      try {
        return this.call("msp430_insns", cpu, String(addr), "1", "1").data.insns[0];
      } catch {
        return;
      }
    }
    setRegs(cpu, regs) {
      this.call("msp430_setregs", cpu, JSON.stringify({ data: { regs } }));
    }
    writeWord(cpu, addr, val) {
      this.call("msp430_updatememory", cpu, JSON.stringify({ data: { addr, val } }));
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
      let result = fn.apply(this, args);
      if (h.transform) {
        const r0 = result;
        try {
          result = h.transform(name, args, r0);
        } catch (err) {
          console.error(`[mc+] ${name} transform failed`, err);
          result = r0;
        }
      }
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
    cursor = -1;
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
    get current() {
      return this.entries[this.cursor];
    }
    get atLatest() {
      return this.cursor === this.entries.length - 1;
    }
    record(reason, regs, mem, meta = {}, opts = {}) {
      const prev = this.current;
      let memDiff = EMPTY_DIFF;
      let changedRegs = [];
      const base = prev ? this.atLatest ? this.head : this.memoryAt(this.cursor) : null;
      if (prev && base) {
        memDiff = diffBytes(base, mem);
        for (let i = 0;i < 16; i++)
          if (prev.regs[i] !== regs[i])
            changedRegs.push(i);
        if (!opts.force && memDiff.addrs.length === 0 && changedRegs.length === 0)
          return null;
      }
      if (!this.atLatest)
        this.entries.splice(this.cursor + 1);
      const entry = {
        seq: prev ? prev.seq + 1 : this.nextSeq,
        reason,
        regs: regs.slice(0, 16),
        changedRegs,
        memDiff,
        meta,
        time: Date.now()
      };
      this.nextSeq = entry.seq + 1;
      this.entries.push(entry);
      this.head = mem.slice();
      if (this.entries.length > this.limit) {
        this.entries.splice(0, this.entries.length - this.limit);
        this.entries[0] = { ...this.entries[0], changedRegs: [], memDiff: EMPTY_DIFF };
      }
      this.cursor = this.entries.length - 1;
      this.emit();
      return entry;
    }
    setCursor(i) {
      if (this.entries.length === 0)
        return;
      this.cursor = Math.max(0, Math.min(this.entries.length - 1, i));
      this.emit();
    }
    clear() {
      this.entries = [];
      this.cursor = -1;
      this.head = null;
      this.nextSeq = 0;
      this.emit();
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
    recent(n) {
      const out = [];
      for (let j = this.cursor - 1;j >= 0 && out.length < n; j--)
        out.push(this.entries[j]);
      return out;
    }
    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }
    emit() {
      for (const fn of this.listeners) {
        try {
          fn();
        } catch (err) {
          console.error("[mc+] history listener failed", err);
        }
      }
    }
  }

  // src/replay.ts
  function runTo(m, target, divisor, pc) {
    for (let guard = 0;guard < 1e6; guard++) {
      const { steps, state } = m.status();
      if (steps === target)
        return pc === undefined ? "ok" : alignPc(m, target, pc);
      if (steps > target)
        return "overshoot";
      if (state === CpuState.Off || state === CpuState.WaitingInput)
        return "stuck";
      const rem = target - steps;
      if (rem > divisor * 4)
        m.stepn(Math.floor(rem / divisor));
      else
        m.step();
      if (m.status().steps === steps) {
        m.step();
        if (m.status().steps === steps)
          return "stuck";
      }
    }
    return "stuck";
  }
  function alignPc(m, target, pc) {
    for (let i = 0;i < 32; i++) {
      const s = m.status();
      if (s.pc === undefined || s.pc === pc)
        return "ok";
      if (s.steps !== target || s.state === CpuState.Off || s.state === CpuState.WaitingInput)
        return "stuck";
      m.step();
      if (m.status().steps !== target)
        return "stuck";
    }
    return "stuck";
  }
  function replay(m, waypoints, divisors = [8, 32, 128]) {
    attempt:
      for (const divisor of divisors) {
        m.reset();
        for (const wp of waypoints) {
          const r = runTo(m, wp.steps, divisor, wp.pc);
          if (r === "overshoot")
            continue attempt;
          if (r === "stuck")
            return false;
          if (wp.action?.kind === "input" && m.status().state !== CpuState.WaitingInput) {
            const before = m.status().steps;
            m.step();
            const s = m.status();
            if (s.state !== CpuState.WaitingInput || s.steps !== before)
              return false;
          }
          if (wp.action)
            m.apply(wp.action);
        }
        return true;
      }
    return false;
  }

  // src/session.ts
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
  var ACTIONS = {
    msp430_send_input: "input",
    msp430_setregs: "setregs",
    msp430_updatememory: "setmem"
  };

  class Session {
    emu;
    ui;
    history = new History;
    cpu = null;
    transcript = "";
    carry = { output: "", reason: "" };
    pending = null;
    busy = false;
    lastRewind = null;
    constructor(emu, ui = null) {
      this.emu = emu;
      this.ui = ui;
    }
    onCall(name, args, result) {
      if (this.busy)
        return;
      const cpu = args[0];
      if (typeof cpu !== "string")
        return;
      if (name === "msp430_load") {
        this.cpu = cpu;
        this.pending = null;
        this.transcript = "";
        this.carry = { output: "", reason: "" };
        this.history.clear();
        return;
      }
      if (name === "msp430_snapshot_all") {
        if (this.pending) {
          const state = parseSnapshot(result)?.state;
          if (state !== undefined && Number(state) !== CpuState.Running) {
            const { reason, action } = this.pending;
            this.pending = null;
            this.capture(cpu, reason, action);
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
        this.transcript = "";
        this.history.clear();
      } else if (!this.history.atLatest) {
        this.transcript = this.transcript.slice(0, this.history.current?.meta.outLen ?? this.transcript.length);
      }
      const kind = ACTIONS[name];
      const action = kind ? { kind, args: args.slice(1) } : undefined;
      if (this.emu.state(cpu) === CpuState.Running) {
        this.pending = { reason, action };
      } else {
        this.pending = null;
        this.capture(cpu, reason, action);
      }
    }
    transformSnapshot(result) {
      const obj = parseSnapshot(result, true);
      if (!obj)
        return result;
      const d = obj.data;
      const fresh = d.output ?? "";
      if (fresh)
        this.transcript += fresh;
      if (!this.carry.output && !this.carry.reason)
        return result;
      d.output = this.carry.output + fresh;
      if (!d.reason)
        d.reason = this.carry.reason;
      this.carry = { output: "", reason: "" };
      return typeof result === "string" ? JSON.stringify(obj) : obj;
    }
    snapshot(cpu) {
      const s = this.emu.snapshotRaw(cpu);
      if (s.output) {
        this.transcript += s.output;
        this.carry.output += s.output;
      }
      if (s.reason)
        this.carry.reason = s.reason;
      return s;
    }
    capture(cpu, reason, action) {
      const snap = this.snapshot(cpu);
      const regs = this.emu.regs(cpu);
      const mem = this.emu.memory(cpu);
      return this.history.record(reason, regs, mem, {
        steps: snap.steps,
        state: snap.state,
        stopReason: snap.reason || undefined,
        unlocked: snap.unlocked || undefined,
        outLen: this.transcript.length,
        action,
        next: this.emu.insnAt(cpu, regs[0])
      }, { force: !!action });
    }
    canRewind() {
      return !!this.cpu && !this.busy && !this.pending && this.history.length > 0;
    }
    rewind(i) {
      const h = this.history;
      const cpu = this.cpu;
      if (!cpu || h.length === 0)
        return { ok: false, reason: "no history" };
      i = Math.max(0, Math.min(h.length - 1, i));
      if (this.pending || this.emu.state(cpu) === CpuState.Running)
        return { ok: false, reason: "CPU is running" };
      if (i === h.cursor)
        return { ok: true, mode: this.lastRewind?.mode };
      const target = h.entries[i];
      const wantRegs = h.regsAt(i);
      const wantMem = h.memoryAt(i);
      let mode = "patch";
      this.busy = true;
      try {
        const wps = this.waypoints(i);
        if (wps && replay(this.machine(cpu), wps) && this.matches(cpu, wantRegs, wantMem))
          mode = "replay";
        if (mode === "patch")
          this.patch(cpu, wantRegs, wantMem);
        this.emu.snapshotRaw(cpu);
      } finally {
        this.busy = false;
      }
      h.setCursor(i);
      if (this.ui?.resetDisplay()) {
        this.carry = {
          output: this.transcript.slice(0, target.meta.outLen ?? 0),
          reason: target.meta.state === CpuState.Off ? target.meta.stopReason ?? "" : ""
        };
      } else {
        this.carry = { output: "", reason: "" };
      }
      this.ui?.refresh();
      this.lastRewind = { ok: true, mode };
      return this.lastRewind;
    }
    waypoints(i) {
      const e = this.history.entries;
      if (e[0].reason !== "reset" || e[0].meta.steps !== 0)
        return null;
      const wps = [];
      for (let j = 1;j <= i; j++) {
        if (e[j].meta.action)
          wps.push({ steps: e[j - 1].meta.steps, pc: e[j - 1].regs[0], action: e[j].meta.action });
        else
          wps.push({ steps: e[j].meta.steps, pc: e[j].regs[0] });
      }
      return wps;
    }
    machine(cpu) {
      const emu = this.emu;
      return {
        reset: () => emu.call("msp430_reset", cpu, "debug"),
        stepn: (n) => emu.call("msp430_stepn", cpu, n.toString(16)),
        step: () => emu.call("msp430_step", cpu),
        status: () => {
          const s = emu.snapshotRaw(cpu);
          return { steps: s.steps, state: s.state, pc: s.regs[0] };
        },
        apply: (a) => {
          const name = { input: "msp430_send_input", setregs: "msp430_setregs", setmem: "msp430_updatememory" }[a.kind];
          emu.call(name, cpu, ...a.args);
        }
      };
    }
    matches(cpu, regs, mem) {
      const r = this.emu.regs(cpu);
      if (r.some((v, k) => v !== regs[k]))
        return false;
      const m = this.emu.memory(cpu);
      for (let k = 0;k < m.length; k++)
        if (m[k] !== mem[k])
          return false;
      return true;
    }
    patch(cpu, regs, mem) {
      const cur = this.emu.memory(cpu);
      for (let a = 0;a < mem.length; a += 2) {
        if (cur[a] !== mem[a] || cur[a + 1] !== mem[a + 1])
          this.emu.writeWord(cpu, a, mem[a] | mem[a + 1] << 8);
      }
      this.emu.setRegs(cpu, regs);
    }
  }
  function parseSnapshot(result, wantObject = false) {
    try {
      const obj = typeof result === "string" ? JSON.parse(result) : result;
      if (!obj || typeof obj !== "object" || !("data" in obj))
        return;
      return wantObject ? obj : obj.data;
    } catch {
      return;
    }
  }

  // src/ui/dom.ts
  var OURS = "data-mcplus";
  function textRange(el, start, end) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let pos = 0;
    let range = null;
    for (let n = walker.nextNode();n; n = walker.nextNode()) {
      const len = n.data.length;
      if (!range && start < pos + len) {
        range = document.createRange();
        range.setStart(n, start - pos);
      }
      if (range && end <= pos + len) {
        range.setEnd(n, end - pos);
        return range;
      }
      pos += len;
    }
    return null;
  }
  function isOurs(n) {
    for (let e = n;e; e = e.parentNode) {
      if (e instanceof Element && e.hasAttribute(OURS))
        return true;
    }
    return false;
  }
  function onPageChange(fn) {
    let queued = false;
    const schedule = () => {
      if (queued)
        return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        try {
          fn();
        } catch (err) {
          console.error("[mc+] refresh failed", err);
        }
      });
    };
    const mo = new MutationObserver((records) => {
      if (records.some((r) => !isOurs(r.target)))
        schedule();
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    schedule();
    return schedule;
  }
  function setInputValue(input, value) {
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith("on"))
        el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "class")
        el.className = v;
      else
        el.setAttribute(k, v);
    }
    el.append(...children);
    return el;
  }

  // src/ui/asm.ts
  var FLOW = /^(j\w+|call|br|ret|reti)$/;
  var STACK = /^(push|pop)$/;
  var COMPARE = /^(cmp|tst|bit)$/;
  function mnemonicType(m) {
    const base = m.replace(/\.[bw]$/, "");
    if (FLOW.test(base))
      return "flow";
    if (STACK.test(base))
      return "stack";
    if (COMPARE.test(base))
      return "compare";
    return "mnemonic";
  }
  var OPERAND = new RegExp([
    '("[^"]*")',
    "(<[^>]*>)",
    "(#-?(?:0x[0-9a-f]+|\\d+))",
    "(&-?(?:0x[0-9a-f]+|\\d+))",
    "(@?\\b(?:r1[0-5]|r[0-9]|pc|sp|sr|cg)\\b\\+?)",
    "(\\$[+-]0x[0-9a-f]+)",
    "(-?0x[0-9a-f]+|-?\\b\\d+\\b)"
  ].join("|"), "gi");
  var OPERAND_TYPES = ["str", "sym", "imm", "abs", "reg", "rel", "num"];
  function operandTokens(text, offset, out) {
    OPERAND.lastIndex = 0;
    for (let m;m = OPERAND.exec(text); ) {
      const g = m.slice(1).findIndex((x) => x !== undefined);
      out.push({ start: offset + m.index, end: offset + m.index + m[0].length, type: OPERAND_TYPES[g] });
    }
  }
  function insnTokens(text, offset, out) {
    const m = /^(\s*)([a-z]+(?:\.[bw])?)/i.exec(text);
    if (!m)
      return;
    const start = offset + m[1].length;
    out.push({ start, end: start + m[2].length, type: mnemonicType(m[2].toLowerCase()) });
    operandTokens(text.slice(m[0].length), offset + m[0].length, out);
  }
  function tokenize(line) {
    const out = [];
    let m = /^([0-9a-f]{4}) (<[^>]*>)\s*$/i.exec(line);
    if (m) {
      out.push({ start: 0, end: 4, type: "addr" });
      out.push({ start: 5, end: 5 + m[2].length, type: "label" });
      return out;
    }
    m = /^([0-9a-f]{4}:)(\s+)/i.exec(line);
    if (m) {
      out.push({ start: 0, end: 5, type: "addr" });
      const rest = line.slice(m[0].length);
      if (/^\[[^\]]*\]/.test(rest.trim()) || /overwritten/.test(rest)) {
        out.push({ start: m[0].length, end: line.length, type: "comment" });
        return out;
      }
      const bytesField = /^((?:[0-9a-f]{4} ?){1,3})/i.exec(line.slice(7, 22));
      if (m[0].length === 7 && bytesField && line.length > 22) {
        out.push({ start: 7, end: 7 + bytesField[1].trimEnd().length, type: "bytes" });
        insnTokens(line.slice(22), 22, out);
        return out;
      }
      insnTokens(rest, m[0].length, out);
      return out;
    }
    insnTokens(line, 0, out);
    return out;
  }
  function parseBranch(line) {
    const m = /^([0-9a-f]{4}):\s+(?:[0-9a-f]{4} ?){1,3}\s+([a-z]+)\s+(\S+)/i.exec(line);
    if (!m)
      return null;
    const from = parseInt(m[1], 16);
    const mn = m[2].toLowerCase();
    const op = m[3];
    if (mn.startsWith("j")) {
      const r = /^\$([+-])0x([0-9a-f]+)/i.exec(op);
      if (!r)
        return null;
      const off = parseInt(r[2], 16) * (r[1] === "-" ? -1 : 1);
      return { from, to: from + off & 65535, mnemonic: mn, conditional: mn !== "jmp" };
    }
    if (mn === "br") {
      const r = /^#0x([0-9a-f]+)/i.exec(op);
      if (!r)
        return null;
      return { from, to: parseInt(r[1], 16), mnemonic: mn, conditional: false };
    }
    return null;
  }
  var C = 1;
  var Z = 2;
  var N = 4;
  var V = 256;
  function branchTaken(mnemonic, sr) {
    const c = !!(sr & C), z = !!(sr & Z), n = !!(sr & N), v = !!(sr & V);
    switch (mnemonic) {
      case "jmp":
      case "br":
        return true;
      case "jz":
      case "jeq":
        return z;
      case "jnz":
      case "jne":
        return !z;
      case "jc":
      case "jhs":
        return c;
      case "jnc":
      case "jlo":
        return !c;
      case "jn":
        return n;
      case "jge":
        return n === v;
      case "jl":
        return n !== v;
      default:
        return null;
    }
  }
  function assignLanes(spans) {
    const order = spans.map((s, i) => ({ lo: Math.min(s.a, s.b), hi: Math.max(s.a, s.b), i })).sort((x, y) => x.hi - x.lo - (y.hi - y.lo) || x.lo - y.lo);
    const lanes = [];
    const out = new Array(spans.length);
    for (const s of order) {
      let k = 0;
      while (lanes[k]?.some((o) => o.lo <= s.hi && s.lo <= o.hi))
        k++;
      (lanes[k] ??= []).push(s);
      out[s.i] = k;
    }
    return out;
  }
  function memColumns(line) {
    const m = /^([0-9a-f]{4}): ((?:[0-9a-f]{4} ){8})\s*/i.exec(line);
    if (!m)
      return null;
    const asciiStart = m[0].length;
    return {
      hex: (b) => {
        const s = 6 + (b >> 1) * 5 + (b & 1) * 2;
        return [s, s + 2];
      },
      ascii: (b) => [asciiStart + b, asciiStart + b + 1]
    };
  }

  // src/ui/styles.ts
  var SYNTAX = {
    addr: "#7f8c99",
    bytes: "#5d6e7d",
    label: "#d4b46a",
    mnemonic: "#e8e8e8",
    flow: "#ff9e57",
    stack: "#c792ea",
    compare: "#5fd7c8",
    reg: "#82aaff",
    imm: "#b5e07a",
    abs: "#ffcb6b",
    num: "#f78c6c",
    rel: "#ff9e57",
    sym: "#9aa7b3",
    str: "#e5c07b",
    comment: "#ff6b6b"
  };
  var CHANGE = {
    last: "rgba(255, 190, 0, 0.55)",
    recent: "rgba(80, 150, 255, 0.35)"
  };
  var CSS_TEXT = `
${Object.entries(SYNTAX).map(([k, c]) => `::highlight(mc-${k}) { color: ${c}; }`).join(`
`)}
::highlight(mc-mem-last) { background-color: ${CHANGE.last}; color: #fff; }
::highlight(mc-mem-recent) { background-color: ${CHANGE.recent}; }

/* current instruction in the listing (the site marks it with inline red) */
#asmbox .insn[style*="red"] { background: rgba(255, 80, 80, 0.16); box-shadow: inset 2px 0 #ff5050; }

/* branch-arrow gutter */
#asmbox { position: relative; padding-left: calc(3px + var(--mcplus-gutter, 0px)) !important; }
#asmbox > svg[${OURS}] { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
#asmbox > svg[${OURS}] path { fill: none; stroke-width: 1.2; }
#asmbox > svg[${OURS}] .br { stroke: rgba(160, 180, 200, 0.55); }
#asmbox > svg[${OURS}] .br.back { stroke: rgba(199, 146, 234, 0.65); }
#asmbox > svg[${OURS}] .br.taken { stroke: #3ddc84; stroke-width: 2; }
#asmbox > svg[${OURS}] .br.nottaken { stroke: #ff6b6b; stroke-width: 1.6; stroke-dasharray: 3 2; }
#asmbox > svg[${OURS}] .head { stroke: none; fill: rgba(160, 180, 200, 0.7); }
#asmbox > svg[${OURS}] .head.back { fill: rgba(199, 146, 234, 0.8); }
#asmbox > svg[${OURS}] .head.taken { fill: #3ddc84; }
#asmbox > svg[${OURS}] .head.nottaken { fill: #ff6b6b; }

/* history panel */
.mcplus-box { clear: both; margin-bottom: 20px; }
.mcplus-box > :not(h2) { font: 12px/18px monospace; }
.mcplus-box h2 { display: flex; justify-content: space-between; align-items: baseline; }
.mcplus-box h2 small { font-size: 11px; font-weight: normal; opacity: 0.8; margin-right: 6px; }
.mcplus-controls { display: flex; align-items: center; gap: 4px; padding: 6px 8px 2px; }
.mcplus-controls button { background: #34495a; color: #eee; border: 1px solid #4c6476; border-radius: 3px;
  font: 12px monospace; padding: 1px 7px; cursor: pointer; }
.mcplus-controls button:disabled { opacity: 0.4; cursor: default; }
.mcplus-controls input[type=range] { flex: 1; min-width: 60px; accent-color: rgb(236, 147, 0); }
.mcplus-pos { color: #ccc; white-space: nowrap; min-width: 9ch; text-align: right; }
.mcplus-status { padding: 0 8px; color: #9aa7b3; min-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mcplus-status.warn { color: #ffcb6b; }
.mcplus-list { height: 160px; overflow: auto; margin: 2px 8px 8px; border-top: 1px solid #3a4c5a; resize: vertical; }
.mcplus-row { display: flex; gap: 8px; white-space: pre; cursor: pointer; color: #ddd; padding: 0 3px; }
.mcplus-row:hover { background: rgba(255, 255, 255, 0.06); }
.mcplus-row.cur { background: rgba(236, 147, 0, 0.28); color: #fff; }
.mcplus-row.future { opacity: 0.45; }
.mcplus-row .seq { color: #7f8c99; min-width: 5ch; text-align: right; }
.mcplus-row .what { min-width: 22ch; overflow: hidden; text-overflow: ellipsis; }
.mcplus-row .chg { color: #ffcb6b; overflow: hidden; text-overflow: ellipsis; }
.mcplus-legend { display: inline-block; width: 9px; height: 9px; margin: 0 3px 0 8px; vertical-align: middle; border: 1px solid rgba(0,0,0,.5); }
`;
  function injectStyles(extra = "") {
    const el = document.createElement("style");
    el.setAttribute(OURS, "");
    el.textContent = CSS_TEXT + extra;
    (document.head ?? document.documentElement).appendChild(el);
    return el;
  }
  function dynamicStyle() {
    const el = document.createElement("style");
    el.setAttribute(OURS, "");
    (document.head ?? document.documentElement).appendChild(el);
    let last = "";
    return (css) => {
      if (css !== last)
        el.textContent = last = css;
    };
  }

  // src/ui/features.ts
  var hasHighlights = typeof CSS !== "undefined" && "highlights" in CSS && typeof globalThis.Highlight === "function";
  function setHighlight(name, ranges) {
    if (!hasHighlights)
      return;
    const reg = CSS.highlights;
    if (ranges.length === 0)
      reg.delete(name);
    else
      reg.set(name, new globalThis.Highlight(...ranges));
  }
  var hex4 = (n) => n.toString(16).padStart(4, "0");
  var REG_NAMES = ["pc", "sp", "sr", "cg", ...Array.from({ length: 12 }, (_, i) => `r${i + 4}`)];
  var regId = (i) => i < 4 ? `r${i}` : `r${String(i).padStart(2, "0")}`;
  function refreshSyntax() {
    const byType = new Map;
    const add = (el, text) => {
      for (const t of tokenize(text)) {
        const r = textRange(el, t.start, t.end);
        if (r)
          (byType.get(t.type) ?? byType.set(t.type, []).get(t.type)).push(r);
      }
    };
    for (const pre of document.querySelectorAll("#asmbox pre"))
      add(pre, pre.textContent ?? "");
    const cur = document.getElementById("insndecoded");
    if (cur)
      add(cur, cur.textContent ?? "");
    const types = ["addr", "bytes", "label", "mnemonic", "flow", "stack", "compare", "reg", "imm", "abs", "num", "rel", "sym", "str", "comment"];
    for (const t of types)
      setHighlight(`mc-${t}`, byType.get(t) ?? []);
  }
  var regStyle = (() => {
    let set = null;
    return (css) => (set ??= dynamicStyle())(css);
  })();
  function refreshChanges(session, recentCount = 3) {
    const h = session.history;
    const cur = h.current;
    if (!cur) {
      regStyle("");
      setHighlight("mc-mem-last", []);
      setHighlight("mc-mem-recent", []);
      return;
    }
    const recent = h.recent(recentCount);
    const lastRegs = new Set(cur.changedRegs.filter((i) => i !== 0));
    const recentRegs = new Set(recent.flatMap((e) => e.changedRegs).filter((i) => i !== 0 && !lastRegs.has(i)));
    const sel = (s) => [...s].map((i) => `#registers #${regId(i)}`).join(", ");
    let css = "";
    if (recentRegs.size)
      css += `${sel(recentRegs)} { background: var(--mcplus-recent); border-radius: 2px; }
`;
    if (lastRegs.size)
      css += `${sel(lastRegs)} { background: var(--mcplus-last); border-radius: 2px; color: #fff; }
`;
    regStyle(css);
    const prev = h.cursor > 0 ? h.entries[h.cursor - 1] : undefined;
    for (let i = 0;i < 16; i++) {
      const el = document.getElementById(regId(i));
      if (!el)
        continue;
      let when = "";
      for (let j = h.cursor, n = 0;j > 0 && n < 5000; j--, n++) {
        if (h.entries[j].changedRegs.includes(i)) {
          when = `last changed at #${h.entries[j].seq} (${hex4(h.entries[j - 1].regs[i])} → ${hex4(h.entries[j].regs[i])})`;
          break;
        }
      }
      const title = `${REG_NAMES[i]} = ${hex4(cur.regs[i])}` + (prev ? `, before this step ${hex4(prev.regs[i])}` : "") + (when ? `
${when}` : "");
      if (el.title !== title)
        el.title = title;
    }
    const lastMem = new Set(cur.memDiff.addrs);
    const recentMem = new Set;
    for (const e of recent)
      for (const a of e.memDiff.addrs)
        if (!lastMem.has(a))
          recentMem.add(a);
    const lastR = [];
    const recentR = [];
    if (lastMem.size || recentMem.size) {
      for (const pre of document.querySelectorAll("#memorybox pre")) {
        const text = pre.textContent ?? "";
        const cols = memColumns(text);
        if (!cols)
          continue;
        const base = parseInt(text.slice(0, 4), 16);
        for (let b = 0;b < 16; b++) {
          const a = base + b;
          const out = lastMem.has(a) ? lastR : recentMem.has(a) ? recentR : null;
          if (!out)
            continue;
          for (const [s, e] of [cols.hex(b), cols.ascii(b)]) {
            const r = textRange(pre, s, e);
            if (r)
              out.push(r);
          }
        }
      }
    }
    setHighlight("mc-mem-last", lastR);
    setHighlight("mc-mem-recent", recentR);
  }
  var LANE = 6;
  var MAX_LANES = 8;
  var arrowsKey = "";
  function refreshArrows(session) {
    const box = document.getElementById("asmbox");
    if (!box)
      return;
    const rows = [...box.querySelectorAll(".insn")];
    const cur = session.history.current;
    const pc = cur?.regs[0] ?? -1;
    const sr = cur?.regs[2] ?? 0;
    const key = rows.length + ":" + pc + ":" + sr + ":" + box.scrollHeight + ":" + rows.map((r) => r.textContent).join("|").length;
    let svg = box.querySelector(`:scope > svg[${OURS}]`);
    if (svg && key === arrowsKey)
      return;
    arrowsKey = key;
    const index = new Map;
    rows.forEach((r, i) => index.set(parseInt(r.id.slice(4), 16), i));
    const branches = rows.map((r, i) => ({ i, b: parseBranch(r.textContent ?? "") })).filter((x) => !!x.b && index.has(x.b.to) && index.get(x.b.to) !== x.i);
    const lanes = assignLanes(branches.map((x) => ({ a: x.i, b: index.get(x.b.to) }))).map((l) => Math.min(l, MAX_LANES - 1));
    const used = branches.length ? Math.max(...lanes) + 1 : 0;
    const gutter = used ? used * LANE + 10 : 0;
    box.style.setProperty("--mcplus-gutter", `${gutter}px`);
    if (!svg) {
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute(OURS, "");
      box.prepend(svg);
    }
    svg.setAttribute("width", String(gutter));
    svg.setAttribute("height", String(box.scrollHeight));
    const mid = (el) => el.offsetTop + el.offsetHeight / 2;
    const parts = [];
    const active = [];
    branches.forEach((x, k) => {
      const from = rows[x.i];
      const to = rows[index.get(x.b.to)];
      const y1 = mid(from);
      const y2 = mid(to);
      const lx = gutter - 8 - lanes[k] * LANE;
      const end = gutter - 2;
      let cls = y2 < y1 ? "back" : "fwd";
      const atPc = parseInt(from.id.slice(4), 16) === pc;
      if (atPc)
        cls = branchTaken(x.b.mnemonic, sr) === false ? "nottaken" : "taken";
      const d = `M${end - 2},${y1} H${lx} V${y2} H${end - 4}`;
      const head = `M${end},${y2} l-4,-3 v6 z`;
      const s = `<path class="br ${cls}" d="${d}"/><path class="head ${cls}" d="${head}"/>`;
      (atPc ? active : parts).push(s);
    });
    svg.innerHTML = parts.join("") + active.join("");
    const t = svg.querySelector(".nottaken") ? "not taken" : svg.querySelector(".taken") ? "taken" : "";
    svg.setAttribute("aria-label", t ? `branch at pc ${t}` : "branches");
  }

  // src/ui/panel.ts
  var SWATCH = { last: "#ffbe00", recent: "#5096ff" };
  var ROW_WINDOW = 300;
  function describeEntry(entries, j) {
    const e = entries[j];
    const prev = entries[j - 1];
    let what;
    const a = e.meta.action;
    if (e.reason === "step" && prev) {
      const insn = String(prev.meta.next ?? "").replace(/^(?:[0-9a-f]{4} ?)+\s+/i, "").replace(/\s+/g, " ");
      what = `${hex4(prev.regs[0])} ${insn}`;
    } else if (a?.kind === "input") {
      what = `input ${JSON.stringify(String(a.args[0])).slice(0, 24)}`;
    } else {
      what = `${e.reason} → ${hex4(e.regs[0])}`;
    }
    const regs = e.changedRegs.filter((i) => i !== 0).map((i) => `${REG_NAMES[i]}=${hex4(e.regs[i])}`);
    const n = e.memDiff.addrs.length;
    if (n) {
      const first = e.memDiff.addrs[0];
      regs.push(n === 1 ? `[${hex4(first)}]` : `[${hex4(first)}…]×${n}`);
    }
    const title = [
      `#${e.seq} ${e.reason}, cycles ${e.meta.steps ?? "?"}`,
      `next: ${e.meta.next ?? "?"}`,
      REG_NAMES.map((r, i) => `${r} ${hex4(e.regs[i])}`).join("  ")
    ].join(`
`);
    return { what, chg: regs.join(" "), title };
  }

  class HistoryPanel {
    session;
    el;
    list;
    slider;
    pos;
    status;
    btns;
    renderedKey = "";
    constructor(session) {
      this.session = session;
      const btn = (label, title, fn) => h("button", { type: "button", title, onClick: fn }, label);
      this.btns = [
        btn("⏮", "Back to start (reset point)", () => this.go(0)),
        btn("◀", "Step back  (Alt+[  or console: back)", () => this.go(this.session.history.cursor - 1)),
        btn("▶", "Step forward  (Alt+]  or console: fwd)", () => this.go(this.session.history.cursor + 1)),
        btn("⏭", "Forward to newest", () => this.go(this.session.history.length - 1))
      ];
      this.slider = h("input", { type: "range", min: "0", max: "0", value: "0", title: "Timeline" });
      this.slider.addEventListener("input", () => this.pos.textContent = this.posText(+this.slider.value));
      this.slider.addEventListener("change", () => this.go(+this.slider.value));
      this.pos = h("span", { class: "mcplus-pos" });
      this.status = h("div", { class: "mcplus-status" });
      this.list = h("div", { class: "mcplus-list", role: "listbox", "aria-label": "Execution history" });
      this.list.addEventListener("click", (ev) => {
        const row = ev.target.closest("[data-i]");
        if (row)
          this.go(+row.dataset.i);
      });
      const legend = h("small", {}, h("span", { class: "mcplus-legend", style: `background:${SWATCH.last}` }), "last step", h("span", { class: "mcplus-legend", style: `background:${SWATCH.recent}` }), "before");
      this.el = h("div", { class: "gold-box mcplus-box", [OURS]: "" }, h("h2", { class: "h2hide" }, h("span", {}, "History"), legend), h("div", { class: "mcplus-controls" }, ...this.btns, this.slider, this.pos), this.status, this.list);
      session.history.subscribe(() => this.render());
      this.render();
    }
    mount() {
      if (this.el.isConnected)
        return true;
      const anchor = document.querySelector(".gold-box.smaller2");
      if (!anchor?.parentElement)
        return false;
      anchor.after(this.el);
      this.render(true);
      return true;
    }
    go(i) {
      const s = this.session;
      if (s.history.length === 0)
        return;
      const r = s.rewind(i);
      this.showResult(r);
      this.render(true);
    }
    showResult(r) {
      if (!r.ok) {
        this.status.textContent = `Can't rewind: ${r.reason}`;
        this.status.className = "mcplus-status warn";
      } else if (r.mode === "patch") {
        this.status.textContent = "Restored registers + memory (cycle count / RNG not restored)";
        this.status.className = "mcplus-status warn";
        this.status.title = "Exact replay wasn't possible (e.g. history was trimmed or the level uses random numbers).";
      } else {
        this.status.textContent = "Rewound exactly (replayed from reset)";
        this.status.className = "mcplus-status";
        this.status.title = "";
      }
    }
    posText(i) {
      const hh = this.session.history;
      if (hh.length === 0)
        return "–";
      const e = hh.entries[i];
      return `#${e.seq} / ${hh.latest.seq}`;
    }
    render(force = false) {
      const hh = this.session.history;
      const n = hh.length;
      const key = `${n}:${hh.cursor}:${hh.latest?.seq}`;
      if (!force && key === this.renderedKey)
        return;
      this.renderedKey = key;
      const can = this.session.canRewind();
      this.btns[0].disabled = this.btns[1].disabled = !can || hh.cursor <= 0;
      this.btns[2].disabled = this.btns[3].disabled = !can || hh.atLatest;
      this.slider.max = String(Math.max(0, n - 1));
      this.slider.value = String(Math.max(0, hh.cursor));
      this.slider.disabled = !can || n < 2;
      this.pos.textContent = this.posText(Math.max(0, hh.cursor));
      if (n === 0)
        this.status.textContent = "Waiting for the CPU…";
      else if (hh.atLatest && this.status.textContent?.startsWith("Waiting"))
        this.status.textContent = "";
      const lo = Math.max(0, Math.min(hh.cursor - ROW_WINDOW / 2, n - ROW_WINDOW));
      const hi = Math.min(n, lo + ROW_WINDOW);
      const frag = document.createDocumentFragment();
      for (let j = lo;j < hi; j++) {
        const d = describeEntry(hh.entries, j);
        const cls = "mcplus-row" + (j === hh.cursor ? " cur" : j > hh.cursor ? " future" : "");
        frag.append(h("div", { class: cls, "data-i": String(j), title: d.title, role: "option" }, h("span", { class: "seq" }, `#${hh.entries[j].seq}`), h("span", { class: "what" }, d.what), h("span", { class: "chg" }, d.chg)));
      }
      this.list.replaceChildren(frag);
      const cur = this.list.querySelector(".cur");
      if (cur) {
        const top = cur.offsetTop - this.list.offsetTop;
        if (top < this.list.scrollTop || top > this.list.scrollTop + this.list.clientHeight - 18)
          this.list.scrollTop = top - this.list.clientHeight / 2;
      }
    }
  }
  function installShortcuts(panel, session) {
    window.addEventListener("keydown", (ev) => {
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.code === "BracketLeft" || ev.code === "BracketRight")) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        panel.go(session.history.cursor + (ev.code === "BracketLeft" ? -1 : 1));
        return;
      }
      if (ev.key !== "Enter")
        return;
      const input = ev.target;
      if (!input?.closest?.(".textentrywrap"))
        return;
      const m = /^\s*(back|rewind|rw|fwd|forward|ff)(?:\s+([0-9a-f]+))?\s*$/i.exec(input.value);
      if (!m)
        return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const n = m[2] ? parseInt(m[2], 16) : 1;
      const dir = /^(back|rewind|rw)$/i.test(m[1]) ? -1 : 1;
      panel.go(session.history.cursor + dir * n);
      setInputValue(input, "");
    }, true);
  }

  // src/ui/react.ts
  function findProps(el, want) {
    if (!el)
      return null;
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    let f = key ? el[key] : null;
    for (let i = 0;f && i < 40; i++, f = f.return) {
      const p = f.memoizedProps;
      if (p && typeof p === "object" && want.every((k) => typeof p[k] === "function"))
        return p;
    }
    return null;
  }

  class ReactBridge {
    props() {
      return findProps(document.querySelector(".textentrywrap"), ["reset", "setCpuDisplayUpdate"]);
    }
    get available() {
      return !!this.props();
    }
    resetDisplay() {
      const p = this.props();
      if (!p)
        return false;
      p.reset();
      return true;
    }
    refresh() {
      const p = this.props();
      if (!p)
        return false;
      p.setCpuDisplayUpdate(true);
      return true;
    }
  }

  // src/main.ts
  var session = null;
  var hooks = installHooks(window, [...API_NAMES], {
    transform: (name, _args, result) => name === "msp430_snapshot_all" && session ? session.transformSnapshot(result) : result,
    after: (name, args, result) => session?.onCall(name, args, result),
    onReady: () => console.info("[mc+] emulator API hooked")
  });
  session = new Session(new Emu(hooks.raw), new ReactBridge);
  var s = session;
  window.mcplus = {
    session: s,
    history: s.history,
    emu: s.emu,
    raw: hooks.raw,
    rewind: (i) => s.rewind(i),
    log(n = 10) {
      const e = s.history.entries;
      for (let j = Math.max(0, e.length - n);j < e.length; j++) {
        const d = describeEntry(e, j);
        console.log(`#${e[j].seq} ${d.what}  ${d.chg}`);
      }
    }
  };
  function start() {
    injectStyles(`:root { --mcplus-last: ${CHANGE.last}; --mcplus-recent: ${CHANGE.recent}; }`);
    const panel = new HistoryPanel(s);
    installShortcuts(panel, s);
    const refresh = onPageChange(() => {
      if (!document.getElementById("asmbox"))
        return;
      panel.mount();
      refreshSyntax();
      refreshChanges(s);
      refreshArrows(s);
    });
    s.history.subscribe(refresh);
  }
  if (document.body)
    start();
  else
    document.addEventListener("DOMContentLoaded", start, { once: true });
})();

  }
  var sandboxed =
    (typeof unsafeWindow !== "undefined" && unsafeWindow !== window) ||
    typeof window.wrappedJSObject !== "undefined";
  if (!sandboxed) return main();
  function inject() {
    var s = document.createElement("script");
    s.textContent = "(" + main.toString() + ")();";
    (document.head || document.documentElement).appendChild(s);
    s.remove();
  }
  // At document-start there may be no root element yet to attach to.
  if (document.documentElement) inject();
  else
    new MutationObserver(function (_, o) {
      if (document.documentElement) {
        o.disconnect();
        inject();
      }
    }).observe(document, { childList: true });
})();
