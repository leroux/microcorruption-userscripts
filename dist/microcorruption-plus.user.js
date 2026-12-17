// ==UserScript==
// @name         Microcorruption+
// @namespace    https://github.com/leroux/microcorruption-userscripts
// @version      0.7.2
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
    // Two installed copies (say, one from GitHub and one from the dev server)
    // would hook the emulator twice and fight; the first one to run wins.
    if (window.__mcplusLoaded) {
      console.warn("[mc+] another copy (" + window.__mcplusLoaded + ") is already running; this one (0.7.2" + ("" ? ", " + "" : "") + ") is disabled. Keep only one Microcorruption+ enabled in your userscript manager.");
      return;
    }
    window.__mcplusLoaded = "0.7.2" + ("" ? ", " + "" : "");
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

  // src/notes.ts
  var hex4 = (n) => (n & 65535).toString(16).padStart(4, "0");
  function notesKey(pathname) {
    const level = pathname.split("/").filter(Boolean).pop() ?? "default";
    return `mcplus.notes.${level}`;
  }
  var strings = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([, v]) => typeof v === "string"));

  class Notes {
    key;
    store;
    data = { comments: {} };
    subs = new Set;
    constructor(key, store) {
      this.key = key;
      this.store = store;
      try {
        const raw = store?.getItem(key);
        if (raw)
          this.data = { comments: strings(JSON.parse(raw).comments) };
      } catch {}
    }
    comment(addr) {
      return this.data.comments[hex4(addr)];
    }
    setComment(addr, text) {
      text = text.replace(/\s+/g, " ").trim();
      if (text)
        this.data.comments[hex4(addr)] = text;
      else
        delete this.data.comments[hex4(addr)];
      this.changed();
    }
    get empty() {
      return !Object.keys(this.data.comments).length;
    }
    export() {
      return JSON.stringify(this.data);
    }
    import(json) {
      const d = JSON.parse(json);
      if (!d || typeof d !== "object")
        throw new Error("not a notes object");
      this.data = { comments: strings(d.comments) };
      this.changed();
    }
    subscribe(fn) {
      this.subs.add(fn);
      return () => this.subs.delete(fn);
    }
    changed() {
      try {
        if (this.empty)
          this.store?.removeItem(this.key);
        else
          this.store?.setItem(this.key, this.export());
      } catch {}
      for (const f of this.subs)
        f();
    }
  }

  // src/ui/palettes.ts
  var DARK = {
    "page-bg": "#1d272f",
    "page-fg": "#fff",
    link: "#fff",
    "box-bg": "transparent",
    "box-gold": "#ec9300",
    "box-teal": "#00b9a0",
    "box-head-fg": "#26343e",
    insn: "#fff",
    "insn-label": "#c9a861",
    "pc-fg": "#ff7676",
    "pc-bg": "rgba(255, 80, 80, 0.16)",
    "pc-bar": "#ff5050",
    "bp-bg": "rgba(70, 110, 255, 0.22)",
    "bp-fg": "#fff",
    "bp-bar": "#6f9bff",
    watch: "red",
    "mem-cell-border": "#26343e",
    "console-bg": "#fff",
    "console-fg": "#000",
    "io-border": "#6a7279",
    "dialog-bg": "#26343e",
    "dialog-fg": "#fff",
    "disabled-bg": "#000",
    "disabled-fg": "#555",
    "error-fg": "#ff4747",
    "head-btn-hover-fg": "#fff",
    panel: "#1d2630",
    "panel-fg": "#dde3e8",
    fg: "#e8e8e8",
    row: "#ddd",
    "row-cur": "#fff",
    "cur-row": "rgba(236, 147, 0, 0.2)",
    dim: "#7f8c99",
    muted: "#93a1ad",
    status: "#9aa7b3",
    border: "#4a5a6a",
    rule: "#3a4c5a",
    btn: "#33475b",
    "btn-hover": "#45617c",
    danger: "#7a2323",
    "danger-fg": "#fff",
    "danger-border": "#aa3333",
    "danger-hover": "#9b2c2c",
    slider: "rgb(236, 147, 0)",
    input: "#111a22",
    "input-fg": "#cfd8df",
    hover: "rgba(255, 255, 255, 0.06)",
    shadow: "rgba(0, 0, 0, 0.55)",
    backdrop: "rgba(5, 10, 15, 0.6)",
    heading: "#5fd7c8",
    accent: "#e6a01e",
    "accent-fg": "#1d2630",
    good: "#3ddc84",
    bad: "#ff8585",
    warn: "#ffcb6b",
    note: "#8fbf7f",
    "frame-a": "#2fd3bb",
    "frame-b": "#d3a6f0",
    "frame-a-bg": "rgba(0, 185, 160, 0.45)",
    "frame-b-bg": "rgba(199, 146, 234, 0.5)",
    "br-fwd": "rgba(160, 180, 200, 0.55)",
    "br-fwd-head": "rgba(160, 180, 200, 0.7)",
    "br-back": "rgba(199, 146, 234, 0.65)",
    "br-back-head": "rgba(199, 146, 234, 0.8)",
    "sw-last": "#ffbe00",
    "sw-recent": "#5096ff",
    "sw-border": "rgba(255, 255, 255, 0.25)",
    "chg-last": "rgba(255, 190, 0, 0.55)",
    "chg-last-fg": "#141414",
    "chg-recent": "rgba(80, 150, 255, 0.35)",
    "mem-frame-a": "rgba(0, 185, 160, 0.26)",
    "mem-frame-b": "rgba(199, 146, 234, 0.3)",
    retslot: "#3ddc84",
    retbad: "#c62828",
    "retbad-fg": "#fff",
    "syn-addr": "#7f8c99",
    "syn-bytes": "#6f8394",
    "syn-label": "#d4b46a",
    "syn-mnemonic": "#e8e8e8",
    "syn-flow": "#ff9e57",
    "syn-stack": "#c792ea",
    "syn-compare": "#5fd7c8",
    "syn-reg": "#82aaff",
    "syn-imm": "#b5e07a",
    "syn-abs": "#ffcb6b",
    "syn-num": "#f78c6c",
    "syn-rel": "#ff9e57",
    "syn-sym": "#9aa7b3",
    "syn-str": "#e5c07b",
    "syn-comment": "#ff7575"
  };
  var LIGHT = {
    "page-bg": "#f6f8fa",
    "page-fg": "#1f2328",
    link: "#1f2328",
    "box-bg": "#fff",
    "box-gold": "#ec9300",
    "box-teal": "#00b9a0",
    "box-head-fg": "#1d2630",
    insn: "#1f2328",
    "insn-label": "#8a5a00",
    "pc-fg": "#c4222c",
    "pc-bg": "rgba(255, 80, 80, 0.14)",
    "pc-bar": "#d1242f",
    "bp-bg": "#d6e4ff",
    "bp-fg": "#0a2a7a",
    "bp-bar": "#2f6fde",
    watch: "#d1242f",
    "mem-cell-border": "#f6f8fa",
    "console-bg": "#fff",
    "console-fg": "#1f2328",
    "io-border": "#c8d1da",
    "dialog-bg": "#fff",
    "dialog-fg": "#1f2328",
    "disabled-bg": "#eef1f4",
    "disabled-fg": "#8c959f",
    "error-fg": "#cf222e",
    "head-btn-hover-fg": "#fff",
    panel: "#ffffff",
    "panel-fg": "#1f2328",
    fg: "#1f2328",
    row: "#24292f",
    "row-cur": "#000",
    "cur-row": "rgba(236, 147, 0, 0.25)",
    dim: "#6a737d",
    muted: "#57606a",
    status: "#57606a",
    border: "#c8d1da",
    rule: "#d8dee4",
    btn: "#eef1f4",
    "btn-hover": "#dde3ea",
    danger: "#c62828",
    "danger-fg": "#fff",
    "danger-border": "#a31515",
    "danger-hover": "#a31515",
    slider: "#e08700",
    input: "#ffffff",
    "input-fg": "#1f2328",
    hover: "rgba(0, 0, 0, 0.05)",
    shadow: "rgba(0, 0, 0, 0.2)",
    backdrop: "rgba(30, 40, 50, 0.35)",
    heading: "#0a7a6a",
    accent: "#e6a01e",
    "accent-fg": "#1d2630",
    good: "#1a7f37",
    bad: "#c8212d",
    warn: "#8d5e00",
    note: "#397227",
    "frame-a": "#0a9a85",
    "frame-b": "#8250df",
    "frame-a-bg": "rgba(0, 170, 145, 0.3)",
    "frame-b-bg": "rgba(150, 90, 220, 0.28)",
    "br-fwd": "rgba(90, 105, 120, 0.5)",
    "br-fwd-head": "rgba(90, 105, 120, 0.7)",
    "br-back": "rgba(130, 80, 223, 0.6)",
    "br-back-head": "rgba(130, 80, 223, 0.8)",
    "sw-last": "#ffbe00",
    "sw-recent": "#5096ff",
    "sw-border": "rgba(0, 0, 0, 0.25)",
    "chg-last": "rgba(255, 190, 0, 0.6)",
    "chg-last-fg": "#000",
    "chg-recent": "rgba(80, 150, 255, 0.28)",
    "mem-frame-a": "rgba(0, 170, 145, 0.18)",
    "mem-frame-b": "rgba(150, 90, 220, 0.16)",
    retslot: "#1a7f37",
    retbad: "#c62828",
    "retbad-fg": "#fff",
    "syn-addr": "#6a737d",
    "syn-bytes": "#778390",
    "syn-label": "#8a5a00",
    "syn-mnemonic": "#1f2328",
    "syn-flow": "#ab4500",
    "syn-stack": "#7741dc",
    "syn-compare": "#097162",
    "syn-reg": "#0550ae",
    "syn-imm": "#2c7200",
    "syn-abs": "#885b00",
    "syn-num": "#b4361a",
    "syn-rel": "#ab4500",
    "syn-sym": "#57606a",
    "syn-str": "#7d5c00",
    "syn-comment": "#c4202c"
  };
  var SOLARIZED = {
    "page-bg": "#fdf6e3",
    "page-fg": "#4e6268",
    link: "#586e75",
    "box-bg": "#fdf6e3",
    "box-gold": "#b58900",
    "box-teal": "#2aa198",
    "box-head-fg": "#073642",
    insn: "#566b72",
    "insn-label": "#826200",
    "pc-fg": "#c82522",
    "pc-bg": "rgba(220, 50, 47, 0.08)",
    "pc-bar": "#dc322f",
    "bp-bg": "rgba(38, 139, 210, 0.12)",
    "bp-fg": "#073642",
    "bp-bar": "#268bd2",
    watch: "#dc322f",
    "mem-cell-border": "#fdf6e3",
    "console-bg": "#fffbf0",
    "console-fg": "#586e75",
    "io-border": "#d3cbb7",
    "dialog-bg": "#fdf6e3",
    "dialog-fg": "#586e75",
    "disabled-bg": "#eee8d5",
    "disabled-fg": "#93a1a1",
    "error-fg": "#da2825",
    "head-btn-hover-fg": "#fdf6e3",
    panel: "#fdf6e3",
    "panel-fg": "#586e75",
    fg: "#50646b",
    row: "#576970",
    "row-cur": "#073642",
    "cur-row": "rgba(181, 137, 0, 0.15)",
    dim: "#758787",
    muted: "#657b83",
    status: "#5f747c",
    border: "#d3cbb7",
    rule: "#e4ddc8",
    btn: "#eee8d5",
    "btn-hover": "#e3dcc6",
    danger: "#dc322f",
    "danger-fg": "#fefcf6",
    "danger-border": "#b02826",
    "danger-hover": "#b02826",
    slider: "#b58900",
    input: "#fffbf0",
    "input-fg": "#586e75",
    hover: "rgba(88, 110, 117, 0.08)",
    shadow: "rgba(0, 43, 54, 0.2)",
    backdrop: "rgba(0, 43, 54, 0.3)",
    heading: "#217d76",
    accent: "#b58900",
    "accent-fg": "#002b36",
    good: "#687800",
    bad: "#c62421",
    warn: "#826200",
    note: "#5f6e00",
    "frame-a": "#299d94",
    "frame-b": "#6c71c4",
    "frame-a-bg": "rgba(42, 161, 152, 0.3)",
    "frame-b-bg": "rgba(108, 113, 196, 0.3)",
    "br-fwd": "rgba(101, 123, 131, 0.5)",
    "br-fwd-head": "rgba(83, 101, 108, 0.7)",
    "br-back": "rgba(108, 113, 196, 0.6)",
    "br-back-head": "rgba(104, 109, 195, 0.8)",
    "sw-last": "#e0b020",
    "sw-recent": "#5aa5e0",
    "sw-border": "rgba(0, 43, 54, 0.25)",
    "chg-last": "rgba(181, 137, 0, 0.4)",
    "chg-last-fg": "#002b36",
    "chg-recent": "rgba(38, 139, 210, 0.15)",
    "mem-frame-a": "rgba(42, 161, 152, 0.12)",
    "mem-frame-b": "rgba(108, 113, 196, 0.11)",
    retslot: "#7a8c00",
    retbad: "#bd2320",
    "retbad-fg": "#fdf6e3",
    "syn-addr": "#768888",
    "syn-bytes": "#768888",
    "syn-label": "#826200",
    "syn-mnemonic": "#073642",
    "syn-flow": "#b44214",
    "syn-stack": "#585ebc",
    "syn-compare": "#1e726c",
    "syn-reg": "#1d6ca2",
    "syn-imm": "#5f6e00",
    "syn-abs": "#826200",
    "syn-num": "#be2a72",
    "syn-rel": "#b44214",
    "syn-sym": "#657b83",
    "syn-str": "#826200",
    "syn-comment": "#c82522"
  };
  var SOLARIZED_DARK = {
    "page-bg": "#002b36",
    "page-fg": "#aeb9b9",
    link: "#93a1a1",
    "box-bg": "#002b36",
    "box-gold": "#b58900",
    "box-teal": "#2aa198",
    "box-head-fg": "#002b36",
    insn: "#98a6a6",
    "insn-label": "#cf9c00",
    "pc-fg": "#eb8886",
    "pc-bg": "rgba(220, 50, 47, 0.14)",
    "pc-bar": "#dc322f",
    "bp-bg": "rgba(38, 139, 210, 0.2)",
    "bp-fg": "#eee8d5",
    "bp-bar": "#268bd2",
    watch: "#dc322f",
    "mem-cell-border": "#002b36",
    "console-bg": "#00212b",
    "console-fg": "#93a1a1",
    "io-border": "#1f4f5c",
    "dialog-bg": "#073642",
    "dialog-fg": "#93a1a1",
    "disabled-bg": "#073642",
    "disabled-fg": "#586e75",
    "error-fg": "#e56663",
    "head-btn-hover-fg": "#fdf6e3",
    panel: "#073642",
    "panel-fg": "#93a1a1",
    fg: "#bdc6c6",
    row: "#96a5a6",
    "row-cur": "#eee8d5",
    "cur-row": "rgba(181, 137, 0, 0.2)",
    dim: "#6c878f",
    muted: "#677e86",
    status: "#7b9199",
    border: "#1f4f5c",
    rule: "#0d3f4b",
    btn: "#0d4655",
    "btn-hover": "#16596a",
    danger: "#a52523",
    "danger-fg": "#fdf6e3",
    "danger-border": "#dc322f",
    "danger-hover": "#c22c29",
    slider: "#b58900",
    input: "#00212b",
    "input-fg": "#93a1a1",
    hover: "rgba(147, 161, 161, 0.08)",
    shadow: "rgba(0, 0, 0, 0.55)",
    backdrop: "rgba(5, 10, 15, 0.6)",
    heading: "#2ca9a0",
    accent: "#b58900",
    "accent-fg": "#002b36",
    good: "#8ea300",
    bad: "#ea8482",
    warn: "#cc9a00",
    note: "#97ad00",
    "frame-a": "#2aa198",
    "frame-b": "#6c71c4",
    "frame-a-bg": "rgba(42, 161, 152, 0.45)",
    "frame-b-bg": "rgba(108, 113, 196, 0.5)",
    "br-fwd": "rgba(131, 148, 150, 0.5)",
    "br-fwd-head": "rgba(131, 148, 150, 0.7)",
    "br-back": "rgba(108, 113, 196, 0.7)",
    "br-back-head": "rgba(108, 113, 196, 0.9)",
    "sw-last": "#ffbe00",
    "sw-recent": "#5096ff",
    "sw-border": "rgba(255, 255, 255, 0.25)",
    "chg-last": "rgba(181, 137, 0, 0.5)",
    "chg-last-fg": "#fdf6e3",
    "chg-recent": "rgba(38, 139, 210, 0.22)",
    "mem-frame-a": "rgba(42, 161, 152, 0.16)",
    "mem-frame-b": "rgba(108, 113, 196, 0.18)",
    retslot: "#859900",
    retbad: "#bd2320",
    "retbad-fg": "#fdf6e3",
    "syn-addr": "#6d8891",
    "syn-bytes": "#6d8891",
    "syn-label": "#cf9c00",
    "syn-mnemonic": "#98a6a6",
    "syn-flow": "#ee885e",
    "syn-stack": "#9b9fd7",
    "syn-compare": "#2fb5ab",
    "syn-reg": "#5baae1",
    "syn-imm": "#97ad00",
    "syn-abs": "#cf9c00",
    "syn-num": "#e485b3",
    "syn-rel": "#ee885e",
    "syn-sym": "#839496",
    "syn-str": "#cf9c00",
    "syn-comment": "#eb8886"
  };
  var DRACULA = {
    "page-bg": "#282a36",
    "page-fg": "#f8f8f2",
    link: "#f8f8f2",
    "box-bg": "#21222c",
    "box-gold": "#ffb86c",
    "box-teal": "#bd93f9",
    "box-head-fg": "#282a36",
    insn: "#f8f8f2",
    "insn-label": "#f1fa8c",
    "pc-fg": "#ff8888",
    "pc-bg": "rgba(255, 85, 85, 0.18)",
    "pc-bar": "#ff5555",
    "bp-bg": "rgba(98, 114, 164, 0.35)",
    "bp-fg": "#f8f8f2",
    "bp-bar": "#bd93f9",
    watch: "#ff5555",
    "mem-cell-border": "#282a36",
    "console-bg": "#1e1f29",
    "console-fg": "#f8f8f2",
    "io-border": "#44475a",
    "dialog-bg": "#21222c",
    "dialog-fg": "#f8f8f2",
    "disabled-bg": "#21222c",
    "disabled-fg": "#6272a4",
    "error-fg": "#ff5555",
    "head-btn-hover-fg": "#f8f8f2",
    panel: "#21222c",
    "panel-fg": "#f8f8f2",
    fg: "#f8f8f2",
    row: "#e2e2dc",
    "row-cur": "#fff",
    "cur-row": "rgba(68, 71, 90, 0.9)",
    dim: "#828fb7",
    muted: "#a4aac8",
    status: "#a4aac8",
    border: "#44475a",
    rule: "#383a4a",
    btn: "#44475a",
    "btn-hover": "#565a73",
    danger: "#a83232",
    "danger-fg": "#f8f8f2",
    "danger-border": "#ff5555",
    "danger-hover": "#c43c3c",
    slider: "#bd93f9",
    input: "#1e1f29",
    "input-fg": "#f8f8f2",
    hover: "rgba(255, 255, 255, 0.06)",
    shadow: "rgba(0, 0, 0, 0.55)",
    backdrop: "rgba(5, 10, 15, 0.6)",
    heading: "#8be9fd",
    accent: "#bd93f9",
    "accent-fg": "#282a36",
    good: "#50fa7b",
    bad: "#ff9292",
    warn: "#f1fa8c",
    note: "#50fa7b",
    "frame-a": "#8be9fd",
    "frame-b": "#ff79c6",
    "frame-a-bg": "rgba(139, 233, 253, 0.4)",
    "frame-b-bg": "rgba(255, 121, 198, 0.45)",
    "br-fwd": "rgba(98, 114, 164, 0.8)",
    "br-fwd-head": "rgba(98, 114, 164, 1)",
    "br-back": "rgba(189, 147, 249, 0.7)",
    "br-back-head": "rgba(189, 147, 249, 0.9)",
    "sw-last": "#e8f07a",
    "sw-recent": "#bd93f9",
    "sw-border": "rgba(255, 255, 255, 0.25)",
    "chg-last": "rgba(241, 250, 140, 0.45)",
    "chg-last-fg": "#16171d",
    "chg-recent": "rgba(189, 147, 249, 0.35)",
    "mem-frame-a": "rgba(139, 233, 253, 0.18)",
    "mem-frame-b": "rgba(255, 121, 198, 0.2)",
    retslot: "#50fa7b",
    retbad: "#c43c3c",
    "retbad-fg": "#fff",
    "syn-addr": "#7a88b2",
    "syn-bytes": "#8088ac",
    "syn-label": "#f1fa8c",
    "syn-mnemonic": "#f8f8f2",
    "syn-flow": "#ff7cc7",
    "syn-stack": "#c098f9",
    "syn-compare": "#8be9fd",
    "syn-reg": "#9aa5ff",
    "syn-imm": "#50fa7b",
    "syn-abs": "#ffb86c",
    "syn-num": "#ffb86c",
    "syn-rel": "#ff7cc7",
    "syn-sym": "#a4aac8",
    "syn-str": "#f1fa8c",
    "syn-comment": "#ff8888"
  };
  var CONTRAST = {
    "page-bg": "#000",
    "page-fg": "#fff",
    link: "#fff",
    "box-bg": "#0a0a0a",
    "box-gold": "#ffb000",
    "box-teal": "#00e0c0",
    "box-head-fg": "#000",
    insn: "#fff",
    "insn-label": "#ffd700",
    "pc-fg": "#ff7777",
    "pc-bg": "rgba(255, 64, 64, 0.3)",
    "pc-bar": "#ff4040",
    "bp-bg": "rgba(60, 120, 255, 0.4)",
    "bp-fg": "#fff",
    "bp-bar": "#79bfff",
    watch: "#ff4040",
    "mem-cell-border": "#000",
    "console-bg": "#000",
    "console-fg": "#fff",
    "io-border": "#8a8a8a",
    "dialog-bg": "#0a0a0a",
    "dialog-fg": "#fff",
    "disabled-bg": "#1e1e1e",
    "disabled-fg": "#8f8f8f",
    "error-fg": "#ff5c5c",
    "head-btn-hover-fg": "#fff",
    panel: "#0a0a0a",
    "panel-fg": "#fff",
    fg: "#fff",
    row: "#f0f0f0",
    "row-cur": "#fff",
    "cur-row": "rgba(255, 176, 0, 0.4)",
    dim: "#b8b8b8",
    muted: "#c8c8c8",
    status: "#c8c8c8",
    border: "#8a8a8a",
    rule: "#5a5a5a",
    btn: "#1e1e1e",
    "btn-hover": "#383838",
    danger: "#b00000",
    "danger-fg": "#fff",
    "danger-border": "#ff5c5c",
    "danger-hover": "#d00000",
    slider: "#ffb000",
    input: "#000",
    "input-fg": "#fff",
    hover: "rgba(255, 255, 255, 0.12)",
    shadow: "rgba(0, 0, 0, 0.8)",
    backdrop: "rgba(5, 10, 15, 0.6)",
    heading: "#00ffd5",
    accent: "#ffb000",
    "accent-fg": "#000",
    good: "#3dff7a",
    bad: "#ffb0b0",
    warn: "#ffe14d",
    note: "#9dff7a",
    "frame-a": "#00ffd5",
    "frame-b": "#e38cff",
    "frame-a-bg": "rgba(0, 220, 190, 0.55)",
    "frame-b-bg": "rgba(220, 120, 255, 0.55)",
    "br-fwd": "rgba(200, 200, 200, 0.75)",
    "br-fwd-head": "#d0d0d0",
    "br-back": "rgba(227, 140, 255, 0.9)",
    "br-back-head": "#e38cff",
    "sw-last": "#ffbe00",
    "sw-recent": "#5096ff",
    "sw-border": "rgba(255, 255, 255, 0.6)",
    "chg-last": "rgba(255, 215, 0, 0.75)",
    "chg-last-fg": "#000",
    "chg-recent": "rgba(60, 140, 255, 0.55)",
    "mem-frame-a": "rgba(0, 220, 190, 0.3)",
    "mem-frame-b": "rgba(220, 120, 255, 0.32)",
    retslot: "#3dff7a",
    retbad: "#d00000",
    "retbad-fg": "#fff",
    "syn-addr": "#b8b8b8",
    "syn-bytes": "#8f8f8f",
    "syn-label": "#ffd700",
    "syn-mnemonic": "#ffffff",
    "syn-flow": "#ffa040",
    "syn-stack": "#e38cff",
    "syn-compare": "#00ffd5",
    "syn-reg": "#79bfff",
    "syn-imm": "#80ff5c",
    "syn-abs": "#ffe14d",
    "syn-num": "#ff9a70",
    "syn-rel": "#ffa040",
    "syn-sym": "#d0d0d0",
    "syn-str": "#ffe14d",
    "syn-comment": "#ff7676"
  };
  var PALETTES = {
    dark: DARK,
    light: LIGHT,
    solarized: SOLARIZED,
    "solarized-dark": SOLARIZED_DARK,
    dracula: DRACULA,
    contrast: CONTRAST
  };

  // src/ui/theme.ts
  var THEMES = ["dark", "light", "solarized", "solarized-dark", "dracula", "contrast"];
  var THEME_LABELS = {
    dark: "Dark (the site's own colours)",
    light: "Light",
    solarized: "Solarized Light",
    "solarized-dark": "Solarized Dark",
    dracula: "Dracula",
    contrast: "High contrast"
  };
  var isTheme = (v) => typeof v === "string" && THEMES.includes(v);
  var v = (role) => `var(--mc-${role})`;
  var syn = (k) => `var(--mc-syn-${k})`;
  var SITE_RULES = [
    { site: "body", css: ":root body { background: var(--mc-page-bg); color: var(--mc-page-fg); }" },
    { site: "a", css: ":root a:not(.orange, .oorange, .ggreen) { color: var(--mc-link); }" },
    { site: "a:visited", css: ":root a:not(.orange, .oorange, .ggreen):visited { color: var(--mc-link); }" },
    { site: "h3 .highlight", css: ":root h3 .highlight { color: var(--mc-page-fg); }" },
    { site: "#tutorial", css: ":root #tutorial { color: var(--mc-page-fg); }" },
    { site: ".insn", css: ":root .insn { color: var(--mc-insn); }" },
    { site: ".insnlabel", css: ":root .insnlabel { color: var(--mc-insn-label); }" },
    { site: ".wrongcmd", css: ":root .wrongcmd { color: var(--mc-error-fg); }" },
    { site: ".gold-box", css: ":root .gold-box { border-color: var(--mc-box-gold); background: var(--mc-box-bg); }" },
    { site: ".gold-box h2", css: ":root .gold-box h2 { background-color: var(--mc-box-gold); color: var(--mc-box-head-fg); }" },
    { site: ".teal-box", css: ":root .teal-box { border-color: var(--mc-box-teal); background: var(--mc-box-bg); }" },
    { site: ".teal-box h2", css: ":root .teal-box h2 { background-color: var(--mc-box-teal); color: var(--mc-box-head-fg); }" },
    { site: "#memorybox span", css: ":root #memorybox span { border-color: var(--mc-mem-cell-border); }" },
    { site: "#memorybox div.watchline", css: ":root #memorybox div.watchline { border-bottom-color: var(--mc-watch); }" },
    { site: "#memorybox span.watchbox", css: ":root #memorybox span.watchbox { border-color: var(--mc-watch); }" },
    { site: "#memorybox span.pointedat", css: ":root #memorybox span.pointedat { border-color: var(--mc-watch); }" },
    { site: "div#io_output_box", css: ":root div#io_output_box { border-color: var(--mc-io-border); }" },
    { site: "div.myalert_inner", css: ":root div.myalert_inner { background: var(--mc-dialog-bg); color: var(--mc-dialog-fg); }" },
    { site: "textarea", css: ":root textarea { background: var(--mc-console-bg); color: var(--mc-console-fg); }" },
    {
      site: ".button:disabled,.button:disabled:hover",
      css: ":root .button:disabled, :root .button:disabled:hover { background: var(--mc-disabled-bg); color: var(--mc-disabled-fg); }"
    },
    { site: "input (browser default)", css: ":root .textentrywrap input, :root input#io_input_box, :root input.textentry { background: var(--mc-console-bg); color: var(--mc-console-fg); }" },
    {
      site: 'inline: c.color="red"',
      css: '#asmbox .insn[style*="red"] { color: var(--mc-pc-fg) !important; background: var(--mc-pc-bg); box-shadow: inset 2px 0 var(--mc-pc-bar); }'
    },
    {
      site: 'inline: c.background="#00a"',
      css: `#asmbox .insn[style*="background"] { background: var(--mc-bp-bg) !important; color: var(--mc-bp-fg); box-shadow: inset 3px 0 var(--mc-bp-bar); }
` + '#asmbox .insn[style*="background"][style*="red"] { color: var(--mc-pc-fg) !important; box-shadow: inset 2px 0 var(--mc-pc-bar), inset 5px 0 var(--mc-bp-bar); }'
    }
  ];
  var scope = (t) => t === "dark" ? ":root" : `html.mcplus-theme-${t}`;
  function varsCss(t) {
    const p = PALETTES[t];
    return `${scope(t)} { ${Object.entries(p).map(([k, c]) => `--mc-${k}: ${c};`).join(" ")} }`;
  }
  function highlightCss(t) {
    const p = PALETTES[t];
    const s = t === "dark" ? "" : `html.mcplus-theme-${t} `;
    const rule = (name, body) => `${s}::highlight(${name}) { ${body} }`;
    const synRoles = Object.keys(p).filter((r) => r.startsWith("syn-"));
    return [
      ...synRoles.map((r) => rule(`mc-${r.slice(4)}`, `color: ${p[r]};`)),
      rule("mc-mem-last", `background-color: ${p["chg-last"]}; color: ${p["chg-last-fg"]};`),
      rule("mc-mem-recent", `background-color: ${p["chg-recent"]};`),
      rule("mc-frame-a", `background-color: ${p["mem-frame-a"]};`),
      rule("mc-frame-b", `background-color: ${p["mem-frame-b"]};`),
      rule("mc-retslot", `color: ${p.retslot}; text-decoration: underline 1px ${p.retslot};`),
      rule("mc-retbad", `background-color: ${p.retbad}; color: ${p["retbad-fg"]};`)
    ].join(`
`);
  }
  var THEME_CSS = [...THEMES.map(varsCss), ...THEMES.map(highlightCss), ...SITE_RULES.map((r) => r.css)].join(`
`);
  function applyTheme(t) {
    if (!document.documentElement) {
      const mo = new MutationObserver(() => {
        if (!document.documentElement)
          return;
        mo.disconnect();
        applyTheme(t);
      });
      mo.observe(document, { childList: true });
      return;
    }
    const root = document.documentElement.classList;
    for (const name of THEMES)
      root.toggle(`mcplus-theme-${name}`, name === t && name !== "dark");
  }

  // src/settings.ts
  var DEFAULTS = {
    syntax: true,
    arrows: true,
    changes: true,
    recentSteps: 3,
    callStack: true,
    comments: true,
    theme: "dark"
  };
  var PREFIX = "mcplus.";
  var KEY = `${PREFIX}settings`;
  function sanitize(raw) {
    const o = raw && typeof raw === "object" ? raw : {};
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) {
      const v = o[k];
      if (k === "recentSteps") {
        if (typeof v === "number" && Number.isFinite(v))
          out.recentSteps = Math.max(0, Math.min(20, Math.round(v)));
      } else if (k === "theme") {
        if (isTheme(v))
          out.theme = v;
      } else if (typeof v === "boolean")
        out[k] = v;
    }
    return out;
  }

  class SettingsStore {
    store;
    value;
    subs = new Set;
    constructor(store) {
      this.store = store;
      this.value = this.read();
    }
    read() {
      let raw = null;
      try {
        raw = JSON.parse(this.store?.getItem(KEY) ?? "null");
      } catch {}
      return sanitize(raw);
    }
    reload() {
      this.value = this.read();
      for (const f of this.subs)
        f();
    }
    set(patch) {
      this.value = sanitize({ ...this.value, ...patch });
      try {
        this.store?.setItem(KEY, JSON.stringify(this.value));
      } catch {}
      for (const f of this.subs)
        f();
    }
    reset() {
      try {
        this.store?.removeItem(KEY);
      } catch {}
      this.value = { ...DEFAULTS };
      for (const f of this.subs)
        f();
    }
    subscribe(fn) {
      this.subs.add(fn);
      return () => this.subs.delete(fn);
    }
  }
  function ownKeys(store) {
    const out = [];
    for (let i = 0;i < store.length; i++) {
      const k = store.key(i);
      if (k?.startsWith(PREFIX))
        out.push(k);
    }
    return out;
  }

  // src/frames.ts
  var ROW = /^([0-9a-f]{4}):\s{2}((?:[0-9a-f]{4} ?){1,3})\s+([a-z]+(?:\.[bw])?)/i;
  function parseListing(rows, labelRows) {
    const insns = new Map;
    let stackTop = 17408;
    let sawTop = false;
    for (const text of rows) {
      const m = ROW.exec(text);
      if (!m)
        continue;
      const addr = parseInt(m[1], 16);
      const len = m[2].trim().split(/\s+/).length * 2;
      const mnemonic = m[3].toLowerCase();
      insns.set(addr, { addr, len, mnemonic, text });
      const sp = /mov\s+#0x([0-9a-f]+),\s*sp\b/i.exec(text);
      if (sp && !sawTop) {
        stackTop = parseInt(sp[1], 16);
        sawTop = true;
      }
    }
    const labels = [];
    for (const t of labelRows) {
      const m = /^([0-9a-f]{4})\s+(?:<([^>]+)>|(\S+?):?\s*$)/i.exec(t.trim());
      if (m)
        labels.push({ addr: parseInt(m[1], 16), name: m[2] ?? m[3] });
    }
    labels.sort((a, b) => a.addr - b.addr);
    return { insns, labels, stackTop };
  }
  var EMPTY_LISTING = { insns: new Map, labels: [], stackTop: 17408 };
  function symbolize(l, addr) {
    let best;
    for (const lab of l.labels) {
      if (lab.addr <= addr)
        best = lab;
      else
        break;
    }
    if (!best || best.name.startsWith("."))
      return addr.toString(16).padStart(4, "0");
    const off = addr - best.addr;
    return off ? `${best.name}+0x${off.toString(16)}` : best.name;
  }
  function callBefore(l, retAddr) {
    for (const back of [4, 2, 6]) {
      const i = l.insns.get(retAddr - back & 65535);
      if (i && i.len === back && i.mnemonic === "call")
        return i;
    }
    return;
  }
  var word = (mem, a) => mem[a & 65535] | mem[a + 1 & 65535] << 8;
  function scanStack(l, mem, from, to) {
    const out = [];
    for (let a = from & ~1;a + 1 < to; a += 2) {
      const w = word(mem, a);
      const call = callBefore(l, w);
      if (call)
        out.push({ retSlot: a, retAddr: w, callSite: call.addr, exact: false });
    }
    return out;
  }
  function updateFrames(l, prev, executed, prevSp, regs, mem) {
    const sp = regs[1];
    const pc = regs[0];
    let frames = (prev ?? []).slice();
    let badReturn;
    if (executed?.mnemonic === "call" && sp === (prevSp - 2 & 65535) && word(mem, sp) === (executed.pc + executed.len & 65535)) {
      frames = frames.filter((f) => f.retSlot > sp);
      frames.unshift({ retSlot: sp, retAddr: word(mem, sp), callSite: executed.pc, exact: true });
      return { frames };
    }
    if (executed && (executed.mnemonic === "ret" || executed.mnemonic === "reti")) {
      const popped = frames.find((f) => f.retSlot === (sp - 2 & 65535));
      if (popped && popped.exact && pc !== popped.retAddr)
        badReturn = { expected: popped.retAddr, actual: pc };
    }
    frames = frames.filter((f) => f.retSlot >= sp && sp !== 0);
    if (!executed || prev === null) {
      const limit = frames.length ? frames[0].retSlot : l.stackTop;
      if (sp !== 0 && sp < limit)
        frames = [...scanStack(l, mem, sp, limit), ...frames];
    }
    return { frames, badReturn };
  }
  function viewFrames(l, frames, regs, mem) {
    const sp = regs[1];
    if (sp === 0)
      return [];
    const out = [];
    let lo = sp;
    let at = regs[0];
    for (const f of frames) {
      const cur = word(mem, f.retSlot);
      out.push({
        depth: out.length,
        fn: symbolize(l, at).replace(/\+0x[0-9a-f]+$/, ""),
        at,
        lo,
        hi: f.retSlot + 2,
        retSlot: f.retSlot,
        retAddr: f.retAddr,
        callSite: f.callSite,
        exact: f.exact,
        clobbered: f.exact && cur !== f.retAddr ? cur : undefined
      });
      lo = f.retSlot + 2;
      at = f.retAddr;
    }
    out.push({ depth: out.length, fn: symbolize(l, at).replace(/\+0x[0-9a-f]+$/, ""), at, lo, hi: Math.max(lo, l.stackTop), exact: true });
    return out;
  }
  function locate(views, addr) {
    const f = views.find((v) => addr >= v.lo && addr < v.hi);
    return f ? { frame: f, offset: addr - f.lo } : undefined;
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
    carry = NO_CARRY;
    pending = null;
    busy = false;
    lastRewind = null;
    listing = EMPTY_LISTING;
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
        this.carry = NO_CARRY;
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
      const c = this.carry;
      if (!c.output && !c.reason && !c.unlocked)
        return result;
      d.output = c.output + fresh;
      if (!d.reason)
        d.reason = c.reason;
      if (c.unlocked)
        d.unlocked = true;
      this.carry = NO_CARRY;
      return typeof result === "string" ? JSON.stringify(obj) : obj;
    }
    snapshot(cpu) {
      const s = this.emu.snapshotRaw(cpu);
      if (s.output) {
        this.transcript += s.output;
        this.carry = { ...this.carry, output: this.carry.output + s.output };
      }
      if (s.reason)
        this.carry = { ...this.carry, reason: s.reason };
      if (s.unlocked)
        this.carry = { ...this.carry, unlocked: true };
      return s;
    }
    capture(cpu, reason, action) {
      const snap = this.snapshot(cpu);
      const regs = this.emu.regs(cpu);
      const mem = this.emu.memory(cpu);
      const prev = reason === "reset" ? undefined : this.history.current;
      const executed = reason === "step" && prev ? parseExecuted(prev.regs[0], prev.meta.next) : null;
      const fr = updateFrames(this.listing, prev ? prev.meta.frames ?? null : [], executed, prev?.regs[1] ?? 0, regs, mem);
      return this.history.record(reason, regs, mem, {
        steps: snap.steps,
        state: snap.state,
        stopReason: snap.reason || undefined,
        unlocked: snap.unlocked || undefined,
        outLen: this.transcript.length,
        action,
        frames: fr.frames,
        badReturn: fr.badReturn,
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
          reason: target.meta.state === CpuState.Off ? target.meta.stopReason ?? "" : "",
          unlocked: false
        };
      } else {
        this.carry = NO_CARRY;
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
  var NO_CARRY = Object.freeze({ output: "", reason: "", unlocked: false });
  function parseExecuted(pc, insn) {
    const m = /^((?:[0-9a-f]{4} ?){1,3})\s+([a-z]+(?:\.[bw])?)/i.exec(String(insn ?? ""));
    if (!m)
      return null;
    return { pc, mnemonic: m[2].toLowerCase(), len: m[1].trim().split(/\s+/).length * 2 };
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
  var CSS_TEXT = `
${THEME_CSS}

/* user comments */
#asmbox pre[data-mcplus-comment]::after, #insndecoded[data-mcplus-comment]::after {
  content: "  ; " attr(data-mcplus-comment); color: var(--mc-note); font-style: italic; white-space: pre;
}
.mcplus-menu {
  position: fixed; z-index: 10000; display: flex; flex-direction: column; min-width: 200px; padding: 3px;
  background: var(--mc-panel); border: 1px solid var(--mc-border); border-radius: 4px; box-shadow: 0 4px 14px var(--mc-shadow);
}
.mcplus-menu button {
  all: unset; padding: 4px 10px; font: 12px/18px monospace; color: var(--mc-fg); white-space: pre; cursor: pointer; border-radius: 2px;
}
.mcplus-menu button:hover, .mcplus-menu button:focus { background: var(--mc-btn); }

html.mcplus-nocomments [data-mcplus-comment]::after { content: none !important; }
html.mcplus-nostack .mcplus-callstack { display: none !important; }

/* settings */
.mcplus-modal-backdrop { position: fixed; inset: 0; z-index: 10001; background: var(--mc-backdrop);
  display: flex; align-items: center; justify-content: center; }
.mcplus-settings { width: min(560px, 94vw); max-height: 90vh; display: flex; flex-direction: column;
  background: var(--mc-panel); color: var(--mc-panel-fg); border: 1px solid var(--mc-border); border-radius: 6px; box-shadow: 0 10px 40px var(--mc-shadow);
  font: 13px/1.45 sans-serif; }
.mcplus-settings header { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px;
  background: var(--mc-accent); color: var(--mc-accent-fg); border-radius: 6px 6px 0 0; }
.mcplus-settings header h2 { margin: 0; font-size: 17px; }
.mcplus-settings header small { font-weight: normal; opacity: .75; font-size: 12px; }
.mcplus-settings-body { overflow: auto; padding: 4px 16px 14px; }
.mcplus-settings h3 { margin: 14px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--mc-heading); }
.mcplus-settings p { margin: 6px 0; font: inherit; color: inherit; }
.mcplus-settings button { background: var(--mc-btn); color: var(--mc-fg); border: 1px solid var(--mc-border); border-radius: 3px;
  padding: 2px 10px; font: 12px/18px sans-serif; cursor: pointer; margin-right: 6px; }
.mcplus-settings button:hover, .mcplus-settings button:focus-visible { background: var(--mc-btn-hover); }
.mcplus-settings button.mcplus-x { background: none; border: none; color: var(--mc-accent-fg); font-size: 16px; }
.mcplus-settings button.danger { background: var(--mc-danger); color: var(--mc-danger-fg); border-color: var(--mc-danger-border); white-space: nowrap; flex: none; }
.mcplus-settings button.danger:hover { background: var(--mc-danger-hover); }
.mcplus-check { display: flex; gap: 8px; align-items: flex-start; margin: 5px 0; cursor: pointer; }
.mcplus-check input { margin-top: 3px; }
.mcplus-check span { display: flex; flex-direction: column; }
.mcplus-check small, .mcplus-danger small { color: var(--mc-muted); }
.mcplus-inline input { width: 3.5em; margin: 0 4px; background: var(--mc-input); color: var(--mc-input-fg); border: 1px solid var(--mc-border); border-radius: 3px; }
.mcplus-settings textarea { width: 100%; box-sizing: border-box; background: var(--mc-input); color: var(--mc-input-fg); border: 1px solid var(--mc-border);
  border-radius: 3px; font: 11px/1.4 monospace; resize: vertical; height: 80px !important; min-height: 50px; padding: 4px; }
.mcplus-danger { margin-top: 14px !important; padding-top: 10px; border-top: 1px solid var(--mc-rule); display: flex; gap: 8px; align-items: center; }
.mcplus-settings-msg { min-height: 1.4em; margin-top: 8px; color: var(--mc-good); }
.mcplus-settings-msg.bad { color: var(--mc-bad); }

/* frame brackets beside the memory dump */
:has(> #memorybox) { position: relative; }
html:not(.mcplus-nostack) #memorybox { padding-left: 44px !important; }
/* the site places its "track" tags at fixed x positions: move them past the gutter */
html:not(.mcplus-nostack) #memorybox .watchbox, html:not(.mcplus-nostack) #memorybox .watchline { transform: translateX(44px); }
.mcplus-brackets { position: absolute; overflow: hidden; pointer-events: none; }
.mcplus-brackets > div { position: absolute; left: 0; top: 0; width: 44px; }
.mcplus-bracket { position: absolute; width: 5px; border: 2px solid; border-right: none; box-sizing: border-box; pointer-events: auto; }
.mcplus-bracket-label { position: absolute; left: 18px; max-width: 26px; overflow: hidden; font: bold 10px/14px monospace;
  white-space: nowrap; text-overflow: clip; pointer-events: auto; cursor: default; }

/* branch-arrow gutter */
#asmbox { position: relative; padding-left: calc(3px + var(--mcplus-gutter, 0px)) !important; }
#asmbox > svg[${OURS}] { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
#asmbox > svg[${OURS}] path { fill: none; stroke-width: 1.2; }
#asmbox > svg[${OURS}] .br { stroke: var(--mc-br-fwd); }
#asmbox > svg[${OURS}] .br.back { stroke: var(--mc-br-back); }
#asmbox > svg[${OURS}] .br.taken { stroke: var(--mc-good); stroke-width: 2; }
#asmbox > svg[${OURS}] .br.nottaken { stroke: var(--mc-bad); stroke-width: 1.6; stroke-dasharray: 3 2; }
#asmbox > svg[${OURS}] .head { stroke: none; fill: var(--mc-br-fwd-head); }
#asmbox > svg[${OURS}] .head.back { fill: var(--mc-br-back-head); }
#asmbox > svg[${OURS}] .head.taken { fill: var(--mc-good); }
#asmbox > svg[${OURS}] .head.nottaken { fill: var(--mc-bad); }

/* history panel */
.mcplus-box { clear: both; margin-bottom: 20px; }
.mcplus-box > :not(h2) { font: 12px/18px monospace; }
.mcplus-box h2 { display: flex; justify-content: space-between; align-items: baseline; }
.mcplus-box h2 small { font-size: 11px; font-weight: normal; opacity: 0.8; margin-right: 6px; }
.mcplus-controls { display: flex; align-items: center; gap: 4px; padding: 6px 8px 2px; }
.mcplus-controls button { background: var(--mc-btn); color: var(--mc-fg); border: 1px solid var(--mc-border); border-radius: 3px;
  font: 12px monospace; padding: 1px 7px; cursor: pointer; }
.mcplus-controls button:disabled { opacity: 0.4; cursor: default; }
.mcplus-controls input[type=range] { flex: 1; min-width: 60px; accent-color: var(--mc-slider); }
.mcplus-pos { color: var(--mc-row); white-space: nowrap; min-width: 9ch; text-align: right; }
.mcplus-status { padding: 0 8px; color: var(--mc-status); min-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mcplus-status.warn { color: var(--mc-warn); }
.mcplus-list { height: 160px; overflow: auto; margin: 2px 8px 8px; border-top: 1px solid var(--mc-rule); resize: vertical; }
.mcplus-row { display: flex; gap: 8px; white-space: pre; cursor: pointer; color: var(--mc-row); padding: 0 3px; }
.mcplus-row:hover { background: var(--mc-hover); }
.mcplus-row.cur { background: var(--mc-cur-row); color: var(--mc-row-cur); }
.mcplus-row.future { opacity: 0.45; }
.mcplus-row .seq { color: var(--mc-dim); min-width: 5ch; text-align: right; }
.mcplus-row .what { min-width: 22ch; overflow: hidden; text-overflow: ellipsis; }
.mcplus-row .chg { color: var(--mc-warn); overflow: hidden; text-overflow: ellipsis; }
/* call stack */
.mcplus-frames { overflow: auto; padding: 4px 8px; min-height: 40px; }
.mcplus-frame { display: flex; gap: 10px; white-space: pre; cursor: pointer; color: var(--mc-row); padding: 0 3px; }
.mcplus-frame:hover { background: var(--mc-hover); }
.mcplus-frame .d { color: var(--mc-dim); min-width: 3ch; text-align: right; }
.mcplus-frame .fn { color: var(--mc-syn-label); min-width: 14ch; overflow: hidden; text-overflow: ellipsis; }
.mcplus-frame .at { color: var(--mc-syn-reg); }
.mcplus-frame .rng { color: var(--mc-status); }
.mcplus-frame.bad .fn { color: var(--mc-bad); }
.mcplus-frame-ret { color: var(--mc-dim); padding-left: calc(3ch + 13px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mcplus-frame-ret.bad { color: var(--mc-bad); font-weight: bold; }
.mcplus-frame-regs { padding: 2px 8px 6px; color: var(--mc-syn-reg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-top: 1px solid var(--mc-rule); min-height: 18px; }
.mcplus-layout-toggle { background: rgba(0,0,0,.2); color: var(--mc-box-head-fg); border: 1px solid rgba(0,0,0,.35); border-radius: 3px;
  font: bold 11px monospace; padding: 0 6px; cursor: pointer; margin-left: 8px; }
.mcplus-row .bad { color: var(--mc-bad); font-weight: bold; }
/* colour keys on box headers */
h2:has(> .mcplus-key) { display: flex; align-items: center; gap: 6px; }
h2 > .mcplus-key { margin-left: auto; }
h2 > span:has(> .mcplus-key) { display: inline-flex; align-items: center; }
.mcplus-key { display: inline-flex; align-items: center; gap: 3px; font: 11px/1 sans-serif; font-weight: normal; white-space: nowrap; }
.mcplus-key .mcplus-sw { width: 9px; height: 9px; border: 1px solid rgba(0,0,0,.5); margin-left: 5px; }
.mcplus-key-label { opacity: .85; }
.mcplus-key-btn { margin: 0 4px 0 6px; width: 17px; height: 17px; padding: 0; border-radius: 50%; cursor: help;
  border: 1px solid rgba(0,0,0,.4); background: rgba(0,0,0,.18); color: inherit; font: bold 11px/15px sans-serif; text-align: center; }
.mcplus-key-btn:hover, .mcplus-key-btn[aria-expanded="true"] { background: rgba(0,0,0,.4); color: var(--mc-head-btn-hover-fg); }
.mcplus-pop { position: fixed; z-index: 10002; max-width: 380px; padding: 10px 12px; background: var(--mc-panel); color: var(--mc-panel-fg);
  border: 1px solid var(--mc-border); border-radius: 5px; box-shadow: 0 6px 24px var(--mc-shadow); font: 12px/1.4 sans-serif; }
.mcplus-pop-title { display: block; margin-bottom: 6px; color: var(--mc-heading); text-transform: uppercase; font-size: 11px; letter-spacing: .06em; }
.mcplus-pop-grid { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; align-items: center; }
.mcplus-pop-grid > :nth-child(odd) { justify-self: start; }
.mcplus-pop p { margin: 8px 0 0; color: var(--mc-muted); font: inherit; }
.mcplus-pop .mcplus-sw { display: inline-block; width: 14px; height: 12px; border: 1px solid var(--mc-sw-border); }
.mcplus-sample { font: 12px/16px monospace; padding: 0 2px; border-radius: 2px; white-space: pre; }
.mcplus-line svg { display: block; }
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
  function setHighlight(name, ranges, priority = 0) {
    if (!hasHighlights)
      return;
    const reg = CSS.highlights;
    if (ranges.length === 0)
      reg.delete(name);
    else {
      const hl = new globalThis.Highlight(...ranges);
      hl.priority = priority;
      reg.set(name, hl);
    }
  }
  function forEachVisibleByte(fn) {
    for (const pre of document.querySelectorAll("#memorybox pre")) {
      const text = pre.textContent ?? "";
      const cols = memColumns(text);
      if (!cols)
        continue;
      const base = parseInt(text.slice(0, 4), 16);
      for (let b = 0;b < 16; b++) {
        fn(base + b, () => {
          const out = [];
          for (const [s, e] of [cols.hex(b), cols.ascii(b)]) {
            const r = textRange(pre, s, e);
            if (r)
              out.push(r);
          }
          return out;
        });
      }
    }
  }
  var hex42 = (n) => n.toString(16).padStart(4, "0");
  var REG_NAMES = ["pc", "sp", "sr", "cg", ...Array.from({ length: 12 }, (_, i) => `r${i + 4}`)];
  var regId = (i) => i < 4 ? `r${i}` : `r${String(i).padStart(2, "0")}`;
  function refreshSyntax(enabled = true) {
    const byType = new Map;
    const add = (el, text) => {
      for (const t of tokenize(text)) {
        const r = textRange(el, t.start, t.end);
        if (r)
          (byType.get(t.type) ?? byType.set(t.type, []).get(t.type)).push(r);
      }
    };
    if (enabled) {
      for (const pre of document.querySelectorAll("#asmbox pre"))
        add(pre, pre.textContent ?? "");
      const cur = document.getElementById("insndecoded");
      if (cur)
        add(cur, cur.textContent ?? "");
    }
    const types = ["addr", "bytes", "label", "mnemonic", "flow", "stack", "compare", "reg", "imm", "abs", "num", "rel", "sym", "str", "comment"];
    for (const t of types)
      setHighlight(`mc-${t}`, byType.get(t) ?? []);
  }
  var regStyle = (() => {
    let set = null;
    return (css) => (set ??= dynamicStyle())(css);
  })();
  function refreshChanges(session, recentCount = 3, regNote = () => "", enabled = true) {
    const h = session.history;
    const cur = h.current;
    if (!cur || !enabled) {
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
      css += `${sel(recentRegs)} { background: var(--mc-chg-recent); border-radius: 2px; }
`;
    if (lastRegs.size)
      css += `${sel(lastRegs)} { background: var(--mc-chg-last); border-radius: 2px; color: var(--mc-chg-last-fg); }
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
          when = `last changed at #${h.entries[j].seq} (${hex42(h.entries[j - 1].regs[i])} → ${hex42(h.entries[j].regs[i])})`;
          break;
        }
      }
      const note = regNote(i, cur.regs[i]);
      const title = `${REG_NAMES[i]} = ${hex42(cur.regs[i])}` + (prev ? `, before this step ${hex42(prev.regs[i])}` : "") + (when ? `
${when}` : "") + (note ? `
${note}` : "");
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
      forEachVisibleByte((a, ranges) => {
        if (lastMem.has(a))
          lastR.push(...ranges());
        else if (recentMem.has(a))
          recentR.push(...ranges());
      });
    }
    setHighlight("mc-mem-last", lastR, 2);
    setHighlight("mc-mem-recent", recentR, 1);
  }
  var LANE = 6;
  var MAX_LANES = 8;
  var arrowsKey = "";
  function refreshArrows(session, enabled = true) {
    const box = document.getElementById("asmbox");
    if (!box)
      return;
    if (!enabled) {
      box.querySelector(`:scope > svg[${OURS}]`)?.remove();
      box.style.removeProperty("--mcplus-gutter");
      arrowsKey = "";
      return;
    }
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

  // src/ui/callstack.ts
  class ListingReader {
    key = "";
    listing = null;
    read() {
      const box = document.getElementById("asmbox");
      if (!box)
        return this.listing;
      const rows = box.querySelectorAll(".insn pre");
      const key = rows.length + ":" + (box.textContent?.length ?? 0);
      if (key !== this.key) {
        this.key = key;
        this.listing = parseListing([...rows].map((r) => r.textContent ?? ""), [...box.querySelectorAll(".insnlabel pre")].map((r) => r.textContent ?? ""));
      }
      return this.listing;
    }
  }
  function currentFrames(session) {
    const h = session.history;
    const cur = h.current;
    if (!cur)
      return [];
    return viewFrames(session.listing, cur.meta.frames ?? [], cur.regs, h.memoryAt(h.cursor));
  }
  function describeStackAddr(views, addr) {
    const loc = locate(views, addr);
    if (!loc)
      return "";
    return `→ ${loc.frame.fn} frame (#${loc.frame.depth}) +0x${loc.offset.toString(16)}`;
  }

  class CallStackBox {
    session;
    el;
    body;
    regsLine;
    summary;
    key = "";
    constructor(session) {
      this.session = session;
      this.summary = h("small", {});
      this.body = h("div", { class: "mcplus-frames", role: "list", "aria-label": "Call stack" });
      this.regsLine = h("div", { class: "mcplus-frame-regs" });
      this.el = h("div", { class: "gold-box mcplus-box mcplus-callstack", [OURS]: "" }, h("h2", { class: "h2hide" }, h("span", {}, "Call Stack"), this.summary), this.body, this.regsLine);
      this.body.addEventListener("click", (ev) => {
        const row = ev.target.closest("[data-depth]");
        if (row)
          this.reveal(+row.dataset.depth);
      });
    }
    mount(after) {
      if (this.el.isConnected)
        return true;
      if (!after?.parentElement)
        return false;
      after.after(this.el);
      this.key = "";
      return true;
    }
    views = [];
    render(views) {
      this.views = views;
      const cur = this.session.history.current;
      const key = JSON.stringify(views) + (cur?.regs.join(",") ?? "");
      if (key === this.key)
        return;
      this.key = key;
      const exact = views.every((v) => v.exact);
      this.summary.textContent = views.length ? `${views.length} frame${views.length > 1 ? "s" : ""}${exact ? "" : " · ~ = found by scanning"}` : "";
      const rows = views.map((v) => {
        const range = v.hi > v.lo ? `${hex42(v.lo)}–${hex42(v.hi - 1)} (${v.hi - v.lo} B)` : "empty";
        const kids = [
          h("span", { class: "d" }, `#${v.depth}`),
          h("span", { class: "fn" }, (v.exact ? "" : "~") + v.fn),
          h("span", { class: "at" }, `${v.depth === 0 ? "pc" : "at"} ${hex42(v.at)}`),
          h("span", { class: "rng" }, range)
        ];
        const row = h("div", { class: "mcplus-frame" + (v.clobbered !== undefined ? " bad" : ""), "data-depth": String(v.depth), role: "listitem" }, ...kids);
        if (v.retSlot !== undefined) {
          const ret = v.clobbered !== undefined ? `⚠ return address at [${hex42(v.retSlot)}] overwritten: ${hex42(v.clobbered)}, was ${hex42(v.retAddr)}` : `returns to ${symbolize(this.session.listing, v.retAddr)} (${hex42(v.retAddr)}) via [${hex42(v.retSlot)}]`;
          row.title = `${v.exact ? "Seen being called" : "Found by scanning the stack for return addresses"}${v.callSite !== undefined ? `; called from ${hex42(v.callSite)}` : ""}`;
          return [row, h("div", { class: "mcplus-frame-ret" + (v.clobbered !== undefined ? " bad" : "") }, ret)];
        }
        row.title = "Outermost frame";
        return [row];
      });
      this.body.replaceChildren(...rows.flat());
      if (!views.length)
        this.body.append(h("div", { class: "mcplus-frame-ret" }, "No stack yet (sp not set)."));
      const notes = [];
      if (cur) {
        for (let i = 1;i < 16; i++) {
          if (i === 2 || i === 3)
            continue;
          const loc = locate(views, cur.regs[i]);
          if (loc)
            notes.push(`${REG_NAMES[i]}→#${loc.frame.depth}+${loc.offset.toString(16)}`);
        }
      }
      this.regsLine.textContent = notes.length ? notes.join("  ") : "";
      this.regsLine.title = "Registers that point into a stack frame (frame #, offset from the frame's lowest address)";
    }
    reveal(depth) {
      const v = this.views[depth];
      if (!v)
        return;
      const target = v.depth === 0 ? v.at : this.views[depth - 1]?.callSite ?? v.at;
      const box = document.getElementById("asmbox");
      let row = null;
      for (let a = target;a >= target - 6 && !row; a -= 2)
        row = document.getElementById(`insn${hex42(a & 65535)}`);
      if (box && row)
        box.scrollTop = row.offsetTop - box.clientHeight / 2;
      scrollMemoryTo(this.session, v.lo);
    }
  }
  function scrollMemoryTo(session, addr) {
    const box = document.getElementById("memorybox");
    const cpu = session.cpu;
    if (!box || !cpu)
      return;
    try {
      const lines = session.emu.call("msp430_renderable_memory", cpu).lines;
      let idx = 0;
      for (let i = 0;i < lines.length; i++)
        if (lines[i].addr <= addr)
          idx = i;
      box.scrollTop = Math.max(0, idx * 18 - 36);
    } catch {}
  }
  function refreshFrameMemory(views) {
    const a = [];
    const b = [];
    const slot = [];
    const bad = [];
    if (views.length) {
      const lo = Math.min(...views.map((v) => v.lo));
      const hi = Math.max(...views.map((v) => v.hi));
      const slots = new Map;
      for (const v of views)
        if (v.retSlot !== undefined)
          for (const x of [v.retSlot, v.retSlot + 1])
            slots.set(x, v.clobbered !== undefined);
      forEachVisibleByte((addr, ranges) => {
        if (addr < lo || addr >= hi)
          return;
        const v = views.find((f) => addr >= f.lo && addr < f.hi);
        if (!v)
          return;
        const r = ranges();
        if (slots.has(addr))
          (slots.get(addr) ? bad : slot).push(...r);
        else
          (v.depth % 2 ? b : a).push(...r);
      });
    }
    setHighlight("mc-frame-a", a, 0);
    setHighlight("mc-frame-b", b, 0);
    setHighlight("mc-retslot", slot, 3);
    setHighlight("mc-retbad", bad, 4);
    drawFrameBrackets(views);
  }
  function depthLabel(d) {
    const s = [...d].sort((a, b) => a - b);
    const consecutive = s.every((x, i) => i === 0 || x === s[i - 1] + 1);
    return "#" + (s.length > 2 && consecutive ? `${s[0]}–${s[s.length - 1]}` : s.join(","));
  }
  var FRAME_COLORS = [v("frame-a"), v("frame-b")];
  var BAD = v("bad");
  var scrollHooked = new WeakSet;
  function drawFrameBrackets(views) {
    const box = document.getElementById("memorybox");
    const host = box?.parentElement;
    if (!box || !host)
      return;
    let layer = host.querySelector(":scope > .mcplus-brackets");
    if (!views.length) {
      layer?.remove();
      return;
    }
    if (!layer) {
      layer = h("div", { class: "mcplus-brackets", [OURS]: "" }, h("div", {}));
      host.append(layer);
    }
    const inner = layer.firstElementChild;
    const place = () => {
      layer.style.top = `${box.offsetTop}px`;
      layer.style.left = `${box.offsetLeft}px`;
      layer.style.width = `${box.clientWidth}px`;
      layer.style.height = `${box.clientHeight}px`;
      inner.style.transform = `translateY(${-box.scrollTop}px)`;
    };
    if (!scrollHooked.has(box)) {
      scrollHooked.add(box);
      box.addEventListener("scroll", place, { passive: true });
    }
    const y0 = box.getBoundingClientRect().top - box.scrollTop;
    const raw = [];
    for (const pre of box.querySelectorAll("pre")) {
      const t = pre.textContent ?? "";
      const m = /^([0-9a-f]{4}):/i.exec(t);
      if (!m && t.trim() !== "*")
        continue;
      const r = pre.getBoundingClientRect();
      raw.push({ base: m ? parseInt(m[1], 16) : undefined, top: r.top - y0, bottom: r.bottom - y0 });
    }
    const rows = [];
    raw.forEach((r, i) => {
      if (r.base !== undefined)
        rows.push({ lo: r.base, hi: r.base + 16, top: r.top, bottom: r.bottom });
      else {
        const prev = raw[i - 1]?.base;
        const next = raw.slice(i + 1).find((x) => x.base !== undefined)?.base ?? 65536;
        if (prev !== undefined)
          rows.push({ lo: prev + 16, hi: next, top: r.top, bottom: r.bottom });
      }
    });
    const parts = [];
    const labels = new Map;
    for (const v of views) {
      const hit = rows.filter((r) => r.lo < v.hi && r.hi > v.lo);
      if (!hit.length)
        continue;
      const top = Math.min(...hit.map((r) => r.top)) + 2;
      const bottom = Math.max(...hit.map((r) => r.bottom)) - 2;
      const color = v.clobbered !== undefined ? BAD : FRAME_COLORS[v.depth % 2];
      const lane = v.depth % 3;
      const title = `#${v.depth} ${v.exact ? "" : "~"}${v.fn}  ${hex42(v.lo)}–${hex42(v.hi - 1)}${v.clobbered !== undefined ? "  ⚠ return address overwritten" : ""}`;
      parts.push(h("div", { class: "mcplus-bracket", title, style: `left:${3 + lane * 4}px;top:${top}px;height:${Math.max(4, bottom - top)}px;border-color:${color}` }));
      const l = labels.get(top) ?? labels.set(top, { depths: [], titles: [], color }).get(top);
      l.depths.push(v.depth);
      l.titles.push(title);
      if (v.clobbered !== undefined)
        l.color = BAD;
    }
    for (const [top, l] of labels) {
      parts.push(h("div", { class: "mcplus-bracket-label", title: l.titles.join(`
`), style: `top:${top - 1}px;color:${l.color}` }, depthLabel(l.depths)));
    }
    inner.replaceChildren(...parts);
    place();
  }

  // src/ui/copy.ts
  var BOXES = "#asmbox, #memorybox";
  function installLineCopy() {
    document.addEventListener("copy", (ev) => {
      const sel = getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !ev.clipboardData)
        return;
      const range = sel.getRangeAt(0);
      const common = range.commonAncestorContainer;
      const box = (common instanceof Element ? common : common.parentElement)?.closest(BOXES);
      if (!box)
        return;
      const lines = [];
      for (const pre of box.querySelectorAll("pre")) {
        if (!range.intersectsNode(pre))
          continue;
        const part = document.createRange();
        part.selectNodeContents(pre);
        if (pre.contains(range.startContainer))
          part.setStart(range.startContainer, range.startOffset);
        if (pre.contains(range.endContainer))
          part.setEnd(range.endContainer, range.endOffset);
        lines.push(part.toString().replace(/\r?\n$/, ""));
      }
      if (lines.length === 0)
        return;
      ev.clipboardData.setData("text/plain", lines.join(`
`));
      ev.preventDefault();
    });
  }

  // src/ui/input-guard.ts
  var RUNS = new Set(["msp430_step", "msp430_step_over", "msp430_step_out", "msp430_stepn", "msp430_continue", "msp430_send_input", "msp430_reset"]);
  var CHECK_MS = 700;

  class InputGuard {
    session;
    bridge;
    dismissed = false;
    misses = 0;
    timer = null;
    constructor(session, bridge) {
      this.session = session;
      this.bridge = bridge;
    }
    onCall(name) {
      if (RUNS.has(name)) {
        this.dismissed = false;
        this.misses = 0;
      }
    }
    install() {
      document.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape" && ev.target?.id === "io_input_box")
          this.dismissed = true;
      }, true);
      document.addEventListener("click", (ev) => {
        if (ev.target?.closest?.("#io_wait"))
          this.dismissed = true;
      }, true);
      this.timer ??= setInterval(() => this.check(), CHECK_MS);
    }
    check() {
      const cpu = this.session.cpu;
      if (!cpu || this.dismissed || !document.getElementById("asmbox") || document.getElementById("io_input_box")) {
        this.misses = 0;
        return;
      }
      let state;
      try {
        state = this.session.emu.state(cpu);
      } catch {
        return;
      }
      if (state !== CpuState.WaitingInput) {
        this.misses = 0;
        return;
      }
      if (++this.misses < 2)
        return;
      console.warn(`[mc+] the CPU is waiting for input but the site's input box is not open; asking the site to show it (attempt ${this.misses - 1})`);
      if (this.misses === 2)
        this.bridge.refresh();
      else {
        this.bridge.setPolling(false);
        setTimeout(() => this.bridge.refresh(), 50);
      }
      if (this.misses >= 6) {
        console.error("[mc+] could not get the site to show its input box; please report this with the console log");
        this.dismissed = true;
      }
    }
  }

  // src/ui/layout.ts
  var CLASS = "mcplus-3col";
  var KEY2 = "mcplus.layout";
  var COL_CLASSES = ["mcplus-cols-1", "mcplus-cols-2", "mcplus-cols-3"];
  var G = `html.${CLASS}:has(#asmbox)`;
  var boxes = (g) => ({
    ASM: `${g} #asmboxwrap`,
    REGS: `${g} .wrap .gold-box.smaller`,
    CUR: `${g} .wrap .gold-box.smaller2`,
    MEM: `${g} .wrap .gold-box:has(#memorybox)`,
    STACK: `${g} .wrap .mcplus-callstack`,
    HIST: `${g} .wrap .mcplus-history`,
    CONSOLE: `${g} .wrap .teal-box:has(.textentrywrap)`,
    IO: `${g} .wrap .teal-box:has(#ioresponses)`
  });
  var G1 = `html.${CLASS}.mcplus-cols-1:has(#asmbox)`;
  var G2 = `html.${CLASS}.mcplus-cols-2:has(#asmbox)`;
  var G3 = `html.${CLASS}.mcplus-cols-3:has(#asmbox)`;
  var B1 = boxes(G1);
  var B2 = boxes(G2);
  var B3 = boxes(G3);
  var SCROLLERS = ["#asmbox", "#memorybox", "#registers", "#memorywatch", ".mcplus-list", ".mcplus-frames", ".teal-box > code", ".ioresponsesouter"].map((s) => `${G} ${s}`).join(", ");
  var LAYOUT_CSS = `
/* every width: a grid over the site's boxes */
${G} #footer, ${G} #flashes { display: none; }
${G} #main_content { padding: 10px 0 0 !important; }
${G} #main_content > .wrap {
  display: grid; box-sizing: border-box; width: auto; max-width: none; margin: 0 !important; padding: 0 14px !important; gap: 10px 12px;
}
${G} .column-1, ${G} .column-2, ${G} .column-1 > div:not([class]), ${G} .column-2 > div:not([class]) { display: contents; }
${G} .wrap .debugger_clear_both { display: none; }
${G} .wrap .gold-box, ${G} .wrap .teal-box {
  margin: 0 !important; float: none !important; width: auto !important; height: auto !important;
  min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
}
${G} .wrap .gold-box > h2, ${G} .wrap .teal-box > h2 { flex: none; }
${SCROLLERS} { flex: 1 1 auto; min-height: 0; height: auto !important; overflow: auto; resize: none; }
${G} .replresponsesouter, ${G} #ioresponses { height: auto !important; }

/* 3 and 2 columns: fill the window's height (at least 600px) */
${G2} #main_content > .wrap, ${G3} #main_content > .wrap {
  grid-template-rows: repeat(12, minmax(0, 1fr));
  height: max(600px, calc(100vh - var(--mcplus-top, 70px) - 10px));
}

/* column widths come from the measured text (updateColumns) */
${G3} #main_content > .wrap { grid-template-columns: var(--mcplus-cols, minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 0.95fr)); }
${B3.ASM} { grid-column: 1; grid-row: 1 / 13; }
${B3.REGS} { grid-column: 2; grid-row: 1 / 3; }
${B3.MEM} { grid-column: 2; grid-row: 3 / 9; }
${B3.STACK} { grid-column: 2; grid-row: 9 / 13; }
html.${CLASS}.mcplus-cols-3.mcplus-nostack:has(#asmbox) .wrap .gold-box:has(#memorybox) { grid-row: 3 / 13; }
${B3.CUR} { grid-column: 3; grid-row: 1 / 3; }
${B3.HIST} { grid-column: 3; grid-row: 3 / 7; }
${B3.CONSOLE} { grid-column: 3; grid-row: 7 / 11; }
${B3.IO} { grid-column: 3; grid-row: 11 / 13; }

/* 2 columns: the registers row fits its text, the rest share the height */
${G2} #main_content > .wrap {
  grid-template-columns: var(--mcplus-cols, minmax(0, 1fr) minmax(0, 0.75fr) minmax(0, 0.55fr));
  grid-template-rows: auto minmax(0, 4fr) minmax(0, 2.8fr) minmax(0, 1.4fr) minmax(0, 1.8fr) minmax(0, 1fr);
}
${B2.ASM} { grid-column: 1; grid-row: 1 / 7; }
${B2.REGS} { grid-column: 2; grid-row: 1; }
${B2.CUR} { grid-column: 3; grid-row: 1; }
${B2.MEM} { grid-column: 2 / 4; grid-row: 2; }
${B2.HIST} { grid-column: 2 / 4; grid-row: 3; }
${B2.STACK} { grid-column: 2 / 4; grid-row: 4; }
html.${CLASS}.mcplus-cols-2.mcplus-nostack:has(#asmbox) .wrap .mcplus-history { grid-row: 3 / 5; }
${B2.CONSOLE} { grid-column: 2 / 4; grid-row: 5; }
${B2.IO} { grid-column: 2 / 4; grid-row: 6; }

/* 1 column: the site's order, each box a fixed height, the page scrolls
   (!important: the rule for every width sets height: auto !important) */
${G1} #main_content > .wrap { grid-template-columns: minmax(0, 1fr); padding: 0 8px 10px !important; }
${B1.ASM} { order: 1; height: 60vh !important; }
${B1.REGS} { order: 2; min-height: 110px !important; }
${B1.CUR} { order: 3; min-height: 110px !important; }
${B1.MEM} { order: 4; height: 50vh !important; }
${B1.HIST} { order: 5; height: 260px !important; }
${B1.STACK} { order: 6; height: 200px !important; }
${B1.CONSOLE} { order: 7; height: 280px !important; }
${B1.IO} { order: 8; height: 160px !important; }

/* fewer than 3 columns: tighten the site's top bar so it fits */
${G1} #nav li a, ${G2} #nav li a { padding: 0 7px; font-size: 11px; }
`;
  var GAP = 12;
  var PAD = 28;
  var HISTORY_CH = 44;
  var STACK_CH = 40;
  var CURRENT_CH = 32;
  function boxNeed(box, scroller, extra = "") {
    if (!box || !scroller)
      return 0;
    const left = box.getBoundingClientRect().left;
    let right = 0;
    const range = document.createRange();
    for (const el of scroller.querySelectorAll(`pre${extra ? `, ${extra}` : ""}`)) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode();t; t = walk.nextNode()) {
        if (!t.nodeValue?.trim())
          continue;
        range.selectNodeContents(t);
        for (const r of range.getClientRects())
          if (r.width)
            right = Math.max(right, r.right + scroller.scrollLeft);
      }
    }
    if (!right)
      return 0;
    const cs = getComputedStyle(scroller);
    const s = scroller;
    const scrollbar = s.offsetWidth - s.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    return Math.ceil(right - left + parseFloat(cs.paddingRight) + Math.max(0, scrollbar) + 8);
  }
  function chars(n) {
    const ref = document.querySelector(".mcplus-list") ?? document.body;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx)
      return n * 7.2;
    ctx.font = getComputedStyle(ref).font;
    return Math.ceil(ctx.measureText("0".repeat(100)).width / 100 * n + 24);
  }
  function measureNeeds() {
    const q = (s) => document.querySelector(s);
    const stackShown = !!q(".mcplus-callstack") && !document.documentElement.classList.contains("mcplus-nostack");
    return {
      asm: boxNeed(q("#asmboxwrap"), q("#asmbox")),
      regs: boxNeed(q(".gold-box.smaller"), q("#registers")),
      cur: Math.max(chars(CURRENT_CH), boxNeed(q(".gold-box.smaller2"), q("#memorywatch"))),
      mem: boxNeed(q(".gold-box:has(#memorybox)"), q("#memorybox"), ".watchbox"),
      hist: chars(HISTORY_CH),
      stack: stackShown ? chars(STACK_CH) : 0,
      console: boxNeed(q(".teal-box:has(.textentrywrap)"), q(".replresponsesouter")),
      io: boxNeed(q(".teal-box:has(#ioresponses)"), q(".ioresponsesouter"))
    };
  }
  function threeColumns(n, width) {
    const mid = Math.max(n.regs, n.mem, n.stack);
    const right = Math.max(n.cur, n.hist, n.console, n.io);
    if (n.asm + GAP + mid + GAP + right > width - PAD)
      return null;
    return `minmax(${n.asm}px, 1fr) minmax(${mid}px, 1.15fr) minmax(${right}px, 0.95fr)`;
  }
  function twoColumns(n, width) {
    const span = Math.max(n.mem, n.hist, n.stack, n.console, n.io);
    const left = Math.max(n.regs, span - GAP - n.cur);
    if (n.asm + GAP + left + GAP + n.cur > width - PAD)
      return null;
    return `minmax(${n.asm}px, 1fr) minmax(${left}px, 0.75fr) minmax(${n.cur}px, 0.55fr)`;
  }
  var cols = 3;
  function columnCount() {
    return cols;
  }
  function updateColumns() {
    const root = document.documentElement;
    let next = 1;
    let tracks = null;
    if (document.getElementById("asmbox")) {
      const n = measureNeeds();
      tracks = threeColumns(n, innerWidth);
      if (tracks)
        next = 3;
      else if (tracks = twoColumns(n, innerWidth))
        next = 2;
    }
    if (tracks)
      root.style.setProperty("--mcplus-cols", tracks);
    else
      root.style.removeProperty("--mcplus-cols");
    if (next !== cols || !root.classList.contains(COL_CLASSES[next - 1])) {
      cols = next;
      COL_CLASSES.forEach((c, i) => root.classList.toggle(c, i === next - 1));
      window.dispatchEvent(new Event("mcplus-layout"));
    }
  }
  function layoutEnabled() {
    return localStorage.getItem(KEY2) !== "classic";
  }
  function applyLayout(on = layoutEnabled()) {
    document.documentElement.classList.toggle(CLASS, on);
    localStorage.setItem(KEY2, on ? "3col" : "classic");
    updateColumns();
    updateTop();
    window.dispatchEvent(new Event("mcplus-layout"));
  }
  function updateTop() {
    const wrap = document.querySelector("#main_content > .wrap");
    if (!wrap)
      return;
    const top = Math.round(wrap.getBoundingClientRect().top + window.scrollY);
    document.documentElement.style.setProperty("--mcplus-top", `${top}px`);
  }
  function layoutToggle() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mcplus-layout-toggle";
    b.setAttribute(OURS, "");
    const label = () => {
      b.textContent = layoutEnabled() ? `▥ ${columnCount()} col` : "▤ classic";
      b.title = layoutEnabled() ? "Switch to the site's original layout" : "Switch to the layout that fits the window (as many columns as fit all the text)";
    };
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      applyLayout(!layoutEnabled());
    });
    window.addEventListener("mcplus-layout", label);
    label();
    return b;
  }
  function installLayout() {
    applyLayout();
    let queued = false;
    window.addEventListener("resize", () => {
      if (queued)
        return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        updateColumns();
        updateTop();
      });
    });
  }

  // src/ui/notes-ui.ts
  var hex43 = (n) => (n & 65535).toString(16).padStart(4, "0");
  function setAttr(el, name, v) {
    if (v) {
      if (el.getAttribute(name) !== v)
        el.setAttribute(name, v);
    } else if (el.hasAttribute(name))
      el.removeAttribute(name);
  }
  var rowAddr = (text) => {
    const m = /^([0-9a-f]{4}):/i.exec(text);
    return m ? parseInt(m[1], 16) : undefined;
  };
  function applyComments(notes, pc) {
    const show = (el, addr) => {
      const c = addr === undefined ? undefined : notes.comment(addr);
      setAttr(el, "data-mcplus-comment", c);
      setAttr(el, "title", c && `; ${c}`);
    };
    for (const pre of document.querySelectorAll("#asmbox .insn pre"))
      show(pre, rowAddr(pre.textContent ?? ""));
    const cur = document.getElementById("insndecoded");
    if (cur)
      show(cur, pc);
  }
  function addrAt(x, y, pc) {
    const el = document.elementFromPoint(x, y)?.closest("#asmbox .insn, #insndecoded");
    if (!el || isOurs(el))
      return;
    if (el.id === "insndecoded")
      return pc;
    return rowAddr(el.textContent ?? "");
  }
  function promptComment(addr, ui) {
    const notes = ui.notes();
    const v = window.prompt(`Comment for ${hex43(addr)} (empty to remove):`, notes.comment(addr) ?? "");
    if (v !== null)
      notes.setComment(addr, v);
  }
  var menu = null;
  function closeMenu() {
    menu?.remove();
    menu = null;
  }
  function showMenu(x, y, addr, ui) {
    closeMenu();
    const notes = ui.notes();
    const c = notes.comment(addr);
    const items = [[`${c ? "Edit comment" : "Comment"} at ${hex43(addr)}…   Alt+;`, () => promptComment(addr, ui)]];
    if (c)
      items.push(["Remove comment", () => notes.setComment(addr, "")]);
    menu = h("div", { class: "mcplus-menu", role: "menu", [OURS]: "" });
    for (const [label, fn] of items) {
      menu.append(h("button", {
        role: "menuitem",
        onclick: (ev) => {
          ev.stopPropagation();
          closeMenu();
          fn();
        }
      }, label));
    }
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(x, innerWidth - r.width - 4)}px`;
    menu.style.top = `${Math.min(y, innerHeight - r.height - 4)}px`;
    menu.firstElementChild?.focus();
  }
  var editable = (t) => t instanceof HTMLElement && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName));
  function installNotesUi(ui) {
    let mx = -1;
    let my = -1;
    document.addEventListener("mousemove", (e) => {
      mx = e.clientX;
      my = e.clientY;
    }, { passive: true });
    window.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && menu) {
        closeMenu();
        return;
      }
      if (ev.code !== "Semicolon" || ev.ctrlKey || ev.metaKey)
        return;
      if (!ev.altKey && editable(ev.target))
        return;
      const addr = mx >= 0 ? addrAt(mx, my, ui.pc()) : undefined;
      if (addr === undefined)
        return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      promptComment(addr, ui);
    }, true);
    document.addEventListener("contextmenu", (ev) => {
      if (ev.shiftKey)
        return;
      const addr = addrAt(ev.clientX, ev.clientY, ui.pc());
      if (addr === undefined)
        return;
      ev.preventDefault();
      showMenu(ev.clientX, ev.clientY, addr, ui);
    });
    document.addEventListener("mousedown", (ev) => {
      if (menu && !menu.contains(ev.target))
        closeMenu();
    });
    window.addEventListener("blur", closeMenu);
    document.addEventListener("scroll", closeMenu, true);
    installCommands(ui);
  }
  function runCommand(line, notes) {
    const m = /^\s*(comment|notes)\b\s*(.*)$/i.exec(line);
    if (!m)
      return null;
    const rest = m[2].trim();
    try {
      if (m[1].toLowerCase() === "notes") {
        const sub = rest.split(/\s+/)[0]?.toLowerCase() ?? "";
        if (sub === "export")
          return notes.export();
        if (sub === "import") {
          notes.import(rest.slice(6).trim());
          return "   Comments imported.";
        }
        if (sub === "clear") {
          if (!window.confirm("Remove all comments for this level?"))
            return "   Cancelled.";
          notes.import("{}");
          return "   Comments cleared.";
        }
        if (notes.empty)
          return "   No comments yet. Hover an instruction and press Alt+; (or right-click it).";
        return Object.entries(notes.data.comments).sort().map(([k, v]) => `   ${k}  ; ${v}`).join(`
`);
      }
      const [where, ...words] = rest.split(/\s+/);
      if (!where || !/^(0x)?[0-9a-f]{1,4}$/i.test(where))
        return "   Usage: comment <hex addr> [text]   (no text removes it)";
      const addr = parseInt(where.replace(/^0x/i, ""), 16);
      notes.setComment(addr, words.join(" "));
      return words.length ? `   Commented ${hex43(addr)}.` : `   Removed comment at ${hex43(addr)}.`;
    } catch (e) {
      return `   ${e.message}`;
    }
  }
  function installCommands(ui) {
    window.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter")
        return;
      const input = ev.target;
      if (!input?.closest?.(".textentrywrap"))
        return;
      const reply = runCommand(input.value, ui.notes());
      if (reply === null)
        return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ui.print(`> ${input.value.trim()}
${reply}`);
      setInputValue(input, "");
    }, true);
  }

  // src/ui/settings-ui.ts
  var store = () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };
  function commentStats() {
    const s = store();
    let levels = 0;
    let comments = 0;
    if (!s)
      return { levels, comments };
    for (const k of ownKeys(s)) {
      if (!k.startsWith(`${PREFIX}notes.`))
        continue;
      try {
        const n = Object.keys(JSON.parse(s.getItem(k) ?? "{}").comments ?? {}).length;
        if (n) {
          levels++;
          comments += n;
        }
      } catch {}
    }
    return { levels, comments };
  }
  function exportBackup(version) {
    const s = store();
    const data = {};
    if (s)
      for (const k of ownKeys(s))
        data[k] = s.getItem(k) ?? "";
    return JSON.stringify({ mcplus: version, data }, null, 1);
  }
  function importBackup(json) {
    const s = store();
    if (!s)
      throw new Error("localStorage isn't available");
    const parsed = JSON.parse(json);
    const data = parsed?.data;
    if (!data || typeof data !== "object")
      throw new Error('Not a Microcorruption+ backup (no "data" object)');
    let n = 0;
    for (const [k, v] of Object.entries(data)) {
      if (!k.startsWith(PREFIX) || typeof v !== "string")
        continue;
      s.setItem(k, v);
      n++;
    }
    return n;
  }
  var FEATURES = [
    ["syntax", "Syntax highlighting", "Colours the disassembly and the current instruction."],
    ["arrows", "Branch arrows", "Jump arrows in a gutter beside the disassembly."],
    ["changes", "Change highlighting", "Registers and memory changed by the last step (and the steps before it)."],
    ["callStack", "Call stack", "The Call Stack box and stack-frame shading in the memory dump."],
    ["comments", "Comments", "Show your instruction comments."]
  ];

  class SettingsDialog {
    deps;
    el = null;
    msg = null;
    constructor(deps) {
      this.deps = deps;
      window.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape" && this.el) {
          ev.stopImmediatePropagation();
          this.close();
        }
      }, true);
    }
    get isOpen() {
      return !!this.el;
    }
    open() {
      this.close();
      const backdrop = h("div", { class: "mcplus-modal-backdrop", [OURS]: "" });
      backdrop.addEventListener("mousedown", (ev) => {
        if (ev.target === backdrop)
          this.close();
      });
      backdrop.append(this.build());
      document.body.append(backdrop);
      this.el = backdrop;
      backdrop.querySelector("input, button")?.focus();
    }
    close() {
      this.el?.remove();
      this.el = null;
    }
    rerender() {
      if (!this.el)
        return;
      const text = this.msg?.textContent ?? "";
      const cls = this.msg?.className ?? "";
      this.el.replaceChildren(this.build());
      if (this.msg) {
        this.msg.textContent = text;
        this.msg.className = cls;
      }
    }
    say(text, bad = false) {
      if (!this.msg)
        return;
      this.msg.textContent = text;
      this.msg.className = `mcplus-settings-msg${bad ? " bad" : ""}`;
    }
    build() {
      const d = this.deps;
      const v = d.settings.value;
      const set = (patch) => {
        d.settings.set(patch);
        d.refresh();
      };
      const features = FEATURES.map(([key, label, hint]) => {
        const box = h("input", { type: "checkbox" });
        box.checked = v[key];
        box.addEventListener("change", () => set({ [key]: box.checked }));
        return h("label", { class: "mcplus-check" }, box, h("span", {}, h("b", {}, label), h("small", {}, hint)));
      });
      const recent = h("input", { type: "number", min: "0", max: "20", value: String(v.recentSteps), "aria-label": "Steps before" });
      recent.addEventListener("change", () => set({ recentSteps: +recent.value }));
      const radio = (three, label) => {
        const r = h("input", { type: "radio", name: "mcplus-layout" });
        r.checked = layoutEnabled() === three;
        r.addEventListener("change", () => {
          applyLayout(three);
          d.refresh();
        });
        return h("label", { class: "mcplus-check" }, r, h("span", {}, h("b", {}, label)));
      };
      const themes = THEMES.map((t) => {
        const r = h("input", { type: "radio", name: "mcplus-theme" });
        r.checked = v.theme === t;
        r.addEventListener("change", () => set({ theme: t }));
        return h("label", { class: "mcplus-check" }, r, h("span", {}, h("b", {}, THEME_LABELS[t])));
      });
      const notes = d.notesHere();
      const here = Object.keys(notes.data.comments).length;
      const all = commentStats();
      const steps = d.session.history.length;
      const level = location.pathname.split("/").filter(Boolean).pop() ?? "this level";
      const button = (label, fn, cls = "") => h("button", { type: "button", class: cls, onClick: fn }, label);
      const backup = h("textarea", { rows: "4", spellcheck: "false", placeholder: "Export fills this box; paste a backup here and press Import." });
      const clearLevel = () => {
        if (!here || !confirm(`Remove all ${here} comment(s) on ${level}?`))
          return;
        notes.import("{}");
        this.say(`Removed comments on ${level}.`);
        this.rerender();
      };
      const clearAllComments = () => {
        if (!all.comments || !confirm(`Remove all ${all.comments} comment(s) on ${all.levels} level(s)?`))
          return;
        const s = store();
        if (s) {
          for (const k of ownKeys(s))
            if (k.startsWith(`${PREFIX}notes.`))
              s.removeItem(k);
        }
        d.reloadNotes();
        d.refresh();
        this.say("Removed all comments.");
        this.rerender();
      };
      const clearHistory = () => {
        if (!steps || !confirm(`Forget all ${steps} recorded steps? You won't be able to rewind to them.`))
          return;
        d.session.history.clear();
        this.say("History cleared. Recording continues from the next step; reset to make full rewinds possible again.");
        this.rerender();
      };
      const doExport = () => {
        backup.value = exportBackup(d.version);
        backup.select();
        navigator.clipboard?.writeText(backup.value).then(() => this.say("Backup copied to the clipboard (and shown below)."), () => this.say("Backup shown below: copy it somewhere safe."));
      };
      const doImport = () => {
        try {
          const n = importBackup(backup.value);
          d.settings.reload();
          d.reloadNotes();
          applyLayout(layoutEnabled());
          d.refresh();
          this.say(`Imported ${n} item(s).`);
          this.rerender();
        } catch (e) {
          this.say(`Import failed: ${e.message}`, true);
        }
      };
      const clearEverything = () => {
        if (!confirm(`Clear ALL Microcorruption+ data?

This removes comments on every level, your settings and layout choice, and the step history.
The site's own level progress is not touched.`))
          return;
        const s = store();
        if (s)
          for (const k of ownKeys(s))
            s.removeItem(k);
        d.reloadNotes();
        d.settings.reset();
        d.session.history.clear();
        applyLayout(layoutEnabled());
        d.refresh();
        this.say("All Microcorruption+ data cleared.");
        this.rerender();
      };
      this.msg = h("div", { class: "mcplus-settings-msg", role: "status" });
      const section = (title, ...kids) => h("section", {}, h("h3", {}, title), ...kids);
      return h("div", { class: "mcplus-settings", role: "dialog", "aria-modal": "true", "aria-label": "Microcorruption+ settings" }, h("header", {}, h("h2", {}, "Microcorruption+ ", h("small", {}, `v${d.version}`)), button("✕", () => this.close(), "mcplus-x")), h("div", { class: "mcplus-settings-body" }, section("Features", ...features, h("label", { class: "mcplus-inline" }, "Also highlight changes from the ", recent, " steps before the last one"), h("p", { class: "mcplus-actions" }, button("Reset settings to defaults", () => {
        d.settings.reset();
        d.refresh();
        this.say(`Settings reset (highlight ${DEFAULTS.recentSteps} steps before, everything on, dark theme).`);
        this.rerender();
      }))), section("Theme", ...themes), section("Layout", radio(true, "Fit the window (3, 2 or 1 columns, by the window's width)"), radio(false, "Classic (the site's own layout)")), section("Data", h("p", {}, `Comments on ${level}: ${here}`, " ", button("Clear", clearLevel)), h("p", {}, `Comments on all levels: ${all.comments} on ${all.levels} level(s)`, " ", button("Clear", clearAllComments)), h("p", {}, `Recorded history: ${steps} step(s)`, " ", button("Clear", clearHistory)), h("p", { class: "mcplus-actions" }, button("Export backup", doExport), button("Import backup", doImport)), backup, h("p", { class: "mcplus-danger" }, button("Clear all Microcorruption+ data", clearEverything, "danger"), h("small", {}, "Comments, settings, layout and history. The site's own progress is kept."))), this.msg));
    }
  }

  // src/ui/legends.ts
  var box = (bg) => ({ kind: "box", bg });
  var text = (t, style) => ({ kind: "text", text: t, style });
  var line = (color, dash = false, width = 1.6) => ({ kind: "line", color, dash, width });
  var changeItems = (s) => [
    { sw: box(v("chg-last")), label: "Changed by the last step" },
    {
      sw: box(v("chg-recent")),
      label: s.recentSteps ? `Changed in the ${s.recentSteps} step${s.recentSteps > 1 ? "s" : ""} before that` : "(earlier steps not highlighted: see Settings)"
    }
  ];
  var changeInline = [
    { sw: box(v("sw-last")), label: "last step" },
    { sw: box(v("sw-recent")), label: "before" }
  ];
  function legendFor(which, s) {
    switch (which) {
      case "registers": {
        if (!s.changes && !s.callStack)
          return null;
        return {
          inline: s.changes ? changeInline : [],
          items: s.changes ? changeItems(s) : [],
          notes: [
            ...s.changes ? ["pc isn't highlighted, since it changes every step."] : [],
            `Hover a register to see its previous value, when it last changed${s.callStack ? ", and which stack frame it points into" : ""}.`
          ]
        };
      }
      case "memory": {
        const items = [];
        if (s.changes)
          items.push(...changeItems(s));
        if (s.callStack) {
          items.push({ sw: box(v("frame-a-bg")), label: "A stack frame's bytes" }, { sw: box(v("frame-b-bg")), label: "The next frame's bytes (frames alternate tints)" }, { sw: text("[ #1", `color:${v("frame-b")};font-weight:bold`), label: "Frame extent, numbered like the Call Stack (hover for its name)" }, { sw: text("5c45", `color:${v("good")};text-decoration:underline 1px ${v("good")}`), label: "Saved return address of a frame" }, { sw: text("4141", `background:${v("retbad")};color:${v("retbad-fg")}`), label: "Return address overwritten (overflow!)" });
        }
        if (!items.length)
          return null;
        items.push({ sw: text("sp", `border:1px dashed ${v("watch")};color:${v("row")};padding:0 3px`), label: "Where a tracked register points (the site's track command)" });
        return {
          inline: s.changes ? changeInline : [],
          items,
          notes: [
            "Colours apply to both the hex bytes and their ASCII column.",
            ...s.callStack ? ["The site folds all-zero rows into *, so a big frame may show few bytes; its bracket still spans it."] : []
          ]
        };
      }
      case "disassembly": {
        const items = [
          { sw: text("4400: mov", `color:${v("pc-fg")};font-weight:bold;background:${v("pc-bg")};box-shadow:inset 2px 0 ${v("pc-bar")};padding-left:3px`), label: "Current instruction (pc)" },
          { sw: text("4558: call", `background:${v("bp-bg")};color:${v("bp-fg")};font-weight:bold;box-shadow:inset 3px 0 ${v("bp-bar")};padding-left:4px`), label: "Breakpoint (click a row, or: break 4558)" }
        ];
        if (s.arrows) {
          items.push({ sw: line(v("br-fwd-head")), label: "Jump forward" }, { sw: line(v("br-back-head")), label: "Jump backward (a loop)" }, { sw: line(v("good"), false, 2.2), label: "Jump at pc: will be taken (flags in sr)" }, { sw: line(v("bad"), true), label: "Jump at pc: won't be taken" });
        }
        if (s.comments)
          items.push({ sw: text("; note", `color:${v("note")};font-style:italic`), label: "Your comment (Alt+; or right-click to add)" });
        if (s.syntax) {
          const syn2 = [
            ["4400:", "addr", "Address"],
            ["3140 0044", "bytes", "Instruction bytes"],
            ["<main>", "label", "Function label"],
            ["mov add", "mnemonic", "Instruction"],
            ["call jz ret", "flow", "Control flow"],
            ["push pop", "stack", "Stack"],
            ["cmp tst", "compare", "Compare / test"],
            ["r15 sp", "reg", "Register"],
            ["#0x4400", "imm", "Immediate value"],
            ["&0x015c", "abs", "Absolute address"],
            ["0x2(sp)", "num", "Offset / number"],
            ['">> "', "str", "String at that address"],
            ["[overwritten]", "comment", "Code changed since it was loaded"]
          ];
          for (const [t, k, label] of syn2)
            items.push({ sw: text(t, `color:${syn(k)}`), label });
        }
        return { inline: [], items, notes: s.arrows ? ["Arrows are drawn in the gutter left of the addresses."] : [] };
      }
      case "current": {
        const items = [];
        if (s.comments)
          items.push({ sw: text("; note", `color:${v("note")};font-style:italic`), label: "Your comment on this instruction" });
        if (!items.length && !s.syntax)
          return null;
        return { inline: [], items, notes: s.syntax ? ["Syntax colours are the same as in the Disassembly key."] : [] };
      }
      case "callstack": {
        if (!s.callStack)
          return null;
        return {
          inline: [],
          items: [
            { sw: text("main", `color:${syn("label")}`), label: "Frame seen being called (exact)" },
            { sw: text("~getsn", `color:${syn("label")}`), label: "Found by scanning the stack after a continue or step over (best guess)" },
            { sw: text("returns to …", `color:${v("dim")}`), label: "Where the frame returns, and where that address is saved" },
            { sw: text("⚠ overwritten", `color:${v("bad")};font-weight:bold`), label: "Its saved return address was overwritten" },
            { sw: text("sp→#0+4", `color:${syn("reg")}`), label: "Register points into frame #0, 4 bytes in" }
          ],
          notes: ["Innermost frame first. Click a frame to show its code and its stack bytes."]
        };
      }
      case "history":
        return {
          inline: [],
          items: [
            { sw: text("#3 4404 mov", `background:${v("cur-row")};color:${v("row-cur")}`), label: "Where the CPU is now" },
            { sw: text("#4 4408 and", `opacity:.45;color:${v("row")}`), label: "Later steps (dropped if you step from here)" },
            { sw: text("r15=0001", `color:${v("warn")}`), label: "What the step changed" },
            { sw: text("⚠ ret to 4141", `color:${v("bad")};font-weight:bold`), label: "A ret didn't go back to its caller" }
          ],
          notes: ["Click a row, drag the slider, or use Alt+[ / Alt+] to move the CPU there."]
        };
    }
    return null;
  }
  function swatchEl(sw) {
    if (sw.kind === "box")
      return h("span", { class: "mcplus-sw", style: `background:${sw.bg}` });
    if (sw.kind === "text")
      return h("span", { class: "mcplus-sample", style: sw.style }, sw.text);
    const s = h("span", { class: "mcplus-line" });
    s.innerHTML = `<svg width="26" height="10" viewBox="0 0 26 10"><path d="M1 5 H20" stroke="${sw.color}" stroke-width="${sw.width ?? 1.6}" ${sw.dash ? 'stroke-dasharray="3 2"' : ""} fill="none"/><path d="M25 5 l-5 -3.5 v7 z" fill="${sw.color}"/></svg>`;
    return s;
  }
  function popupContent(title, l) {
    return h("div", {}, h("b", { class: "mcplus-pop-title" }, `${title} colours`), h("div", { class: "mcplus-pop-grid" }, ...l.items.flatMap((i) => [swatchEl(i.sw), h("span", {}, i.label)])), ...l.notes.map((n) => h("p", {}, n)));
  }
  var pop = null;
  var pinned = null;
  function hidePop() {
    pop?.remove();
    pop = null;
    pinned?.setAttribute("aria-expanded", "false");
    pinned = null;
  }
  function showPop(btn, content) {
    pop?.remove();
    pop = h("div", { class: "mcplus-pop", role: "tooltip", [OURS]: "" }, content);
    document.body.append(pop);
    const b = btn.getBoundingClientRect();
    const r = pop.getBoundingClientRect();
    pop.style.left = `${Math.max(4, Math.min(b.right - r.width, innerWidth - r.width - 4))}px`;
    pop.style.top = `${b.bottom + 6 + r.height > innerHeight ? Math.max(4, b.top - r.height - 6) : b.bottom + 6}px`;
  }
  function keyEl(title, l) {
    const btn = h("button", { type: "button", class: "mcplus-key-btn", "aria-label": `${title} colour key`, "aria-expanded": "false" }, "?");
    const content = () => popupContent(title, l);
    btn.addEventListener("mouseenter", () => !pinned && showPop(btn, content()));
    btn.addEventListener("mouseleave", () => !pinned && hidePop());
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (pinned === btn)
        return hidePop();
      hidePop();
      showPop(btn, content());
      pinned = btn;
      btn.setAttribute("aria-expanded", "true");
    });
    return h("span", { class: "mcplus-key", [OURS]: "" }, ...l.inline.flatMap((i) => [swatchEl(i.sw), h("span", { class: "mcplus-key-label" }, i.label)]), btn);
  }
  var HEADERS = [
    ["registers", "Register State", () => headerByText("Register State")],
    ["memory", "Memory", () => headerByText("Live Memory Dump")],
    ["disassembly", "Disassembly", () => headerByText("Disassembly")],
    ["current", "Current Instruction", () => headerByText("Current Instruction")],
    ["callstack", "Call Stack", () => document.querySelector(".mcplus-callstack > h2")],
    ["history", "History", () => document.querySelector(".mcplus-history > h2")]
  ];
  function headerByText(t) {
    for (const el of document.querySelectorAll(".gold-box > h2, .teal-box > h2, h2.h2hide")) {
      if (el.firstChild?.textContent?.trim() === t)
        return el;
    }
    return null;
  }
  var installed = false;
  function refreshLegends(s) {
    if (!installed) {
      installed = true;
      document.addEventListener("mousedown", (ev) => {
        if (pinned && pop && !pop.contains(ev.target) && ev.target !== pinned)
          hidePop();
      });
      window.addEventListener("keydown", (ev) => ev.key === "Escape" && pop && hidePop());
      document.addEventListener("scroll", () => pinned || hidePop(), true);
    }
    const sig = JSON.stringify(s);
    for (const [which, title, find] of HEADERS) {
      const h2 = find();
      if (!h2)
        continue;
      const old = h2.querySelector(":scope .mcplus-key");
      if (old?.dataset.sig === sig)
        continue;
      old?.remove();
      const l = legendFor(which, s);
      if (!l)
        continue;
      const el = keyEl(title, l);
      el.dataset.sig = sig;
      const tail = h2.lastElementChild;
      if (tail && tail !== h2.firstElementChild && tail.tagName === "SPAN" && tail.querySelector("button, input"))
        tail.prepend(el);
      else
        h2.append(el);
    }
  }

  // src/ui/panel.ts
  var ROW_WINDOW = 300;
  function describeEntry(entries, j) {
    const e = entries[j];
    const prev = entries[j - 1];
    let what;
    const a = e.meta.action;
    if (e.reason === "step" && prev) {
      const insn = String(prev.meta.next ?? "").replace(/^(?:[0-9a-f]{4} ?)+\s+/i, "").replace(/\s+/g, " ");
      what = `${hex42(prev.regs[0])} ${insn}`;
    } else if (a?.kind === "input") {
      what = `input ${JSON.stringify(String(a.args[0])).slice(0, 24)}`;
    } else {
      what = `${e.reason} → ${hex42(e.regs[0])}`;
    }
    const regs = e.changedRegs.filter((i) => i !== 0).map((i) => `${REG_NAMES[i]}=${hex42(e.regs[i])}`);
    const n = e.memDiff.addrs.length;
    if (n) {
      const first = e.memDiff.addrs[0];
      regs.push(n === 1 ? `[${hex42(first)}]` : `[${hex42(first)}…]×${n}`);
    }
    if (e.meta.badReturn)
      regs.push(`⚠ ret to ${hex42(e.meta.badReturn.actual)}, expected ${hex42(e.meta.badReturn.expected)}`);
    const title = [
      `#${e.seq} ${e.reason}, cycles ${e.meta.steps ?? "?"}`,
      `next: ${e.meta.next ?? "?"}`,
      REG_NAMES.map((r, i) => `${r} ${hex42(e.regs[i])}`).join("  ")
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
    constructor(session, headerExtras = []) {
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
      this.el = h("div", { class: "gold-box mcplus-box mcplus-history", [OURS]: "" }, h("h2", { class: "h2hide" }, h("span", {}, "History"), h("span", {}, layoutToggle(), ...headerExtras)), h("div", { class: "mcplus-controls" }, ...this.btns, this.slider, this.pos), this.status, this.list);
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
        frag.append(h("div", { class: cls, "data-i": String(j), title: d.title, role: "option" }, h("span", { class: "seq" }, `#${hh.entries[j].seq}`), h("span", { class: "what" }, d.what), h("span", { class: "chg" + (hh.entries[j].meta.badReturn ? " bad" : "") }, d.chg)));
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

  // src/ui/poll-guard.ts
  var CHECK_MS2 = 250;
  var RESTART_MS = 30;
  var MAX_RESTARTS = 5;

  class PollGuard {
    setPolling;
    checkMs;
    restartMs;
    timer = null;
    restarts = 0;
    lastCall = "";
    constructor(setPolling, checkMs = CHECK_MS2, restartMs = RESTART_MS) {
      this.setPolling = setPolling;
      this.checkMs = checkMs;
      this.restartMs = restartMs;
    }
    onCall(name) {
      const polled = name === "msp430_renderable_memory" && this.lastCall === "msp430_snapshot_all";
      this.lastCall = name;
      if (polled)
        this.disarm();
      else if (name in MUTATING)
        this.expectPoll();
    }
    expectPoll() {
      this.timer ??= setTimeout(() => this.restart(), this.checkMs);
    }
    disarm() {
      if (this.timer !== null)
        clearTimeout(this.timer);
      this.timer = null;
      this.restarts = 0;
    }
    restart() {
      if (++this.restarts > MAX_RESTARTS || !this.setPolling(false)) {
        this.disarm();
        return;
      }
      this.timer = setTimeout(() => {
        this.setPolling(true);
        this.timer = null;
        this.expectPoll();
      }, this.restartMs);
    }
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
    onRefresh = () => {};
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
      const ok = this.setPolling(true);
      if (ok)
        this.onRefresh();
      return ok;
    }
    setPolling(on) {
      const p = this.props();
      if (!p)
        return false;
      p.setCpuDisplayUpdate(on);
      return true;
    }
    print(text) {
      const p = findProps(document.querySelector(".textentrywrap"), ["setText"]);
      if (!p)
        return false;
      p.setText((t) => t + `
` + text);
      return true;
    }
  }

  // src/main.ts
  var VERSION = "0.7.2";
  var session = null;
  var guard = null;
  var pollGuard = null;
  var hooks = installHooks(window, [...API_NAMES], {
    transform: (name, _args, result) => name === "msp430_snapshot_all" && session ? session.transformSnapshot(result) : result,
    after: (name, args, result) => {
      session?.onCall(name, args, result);
      guard?.onCall(name);
      pollGuard?.onCall(name);
    },
    onReady: () => console.info("[mc+] emulator API hooked")
  });
  var bridge = new ReactBridge;
  session = new Session(new Emu(hooks.raw), bridge);
  var s = session;
  guard = new InputGuard(s, bridge);
  pollGuard = new PollGuard((on) => bridge.setPolling(on));
  bridge.onRefresh = () => pollGuard?.expectPoll();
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
  var storage = () => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };
  var settings = new SettingsStore(storage());
  applyTheme(settings.value.theme);
  settings.subscribe(() => applyTheme(settings.value.theme));
  var notesByKey = new Map;
  var onNotesChange = () => {};
  function notesHere() {
    const key = notesKey(location.pathname);
    let n = notesByKey.get(key);
    if (!n) {
      n = new Notes(key, storage());
      n.subscribe(() => onNotesChange());
      notesByKey.set(key, n);
    }
    return n;
  }
  window.mcplus.notes = notesHere;
  window.mcplus.settings = settings;
  window.mcplus.version = VERSION;
  window.mcplus.layoutNeeds = measureNeeds;
  function start() {
    injectStyles(LAYOUT_CSS);
    installLayout();
    let refresh = () => {};
    const dialog = new SettingsDialog({
      settings,
      session: s,
      version: VERSION,
      notesHere,
      reloadNotes: () => notesByKey.clear(),
      refresh: () => refresh()
    });
    window.mcplus.openSettings = () => dialog.open();
    const navItem = h("li", { class: "mcplus-nav", [OURS]: "" }, h("a", { href: "#", class: "mcplus-nav-settings", title: "Microcorruption+ settings (console: settings)" }, "⚙ Settings"));
    navItem.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dialog.open();
    });
    const panel = new HistoryPanel(s);
    const stack = new CallStackBox(s);
    const listing = new ListingReader;
    installShortcuts(panel, s);
    installLineCopy();
    guard?.install();
    installNotesUi({ notes: notesHere, pc: () => s.history.current?.regs[0], print: (t) => bridge.print(t) || console.log(t) });
    refresh = onPageChange(() => {
      const nav = document.querySelector("#nav > ul");
      if (nav && navItem.parentElement !== nav)
        nav.append(navItem);
      if (!document.getElementById("asmbox"))
        return;
      const cfg = settings.value;
      const root = document.documentElement.classList;
      root.toggle("mcplus-nostack", !cfg.callStack);
      root.toggle("mcplus-nocomments", !cfg.comments);
      const l = listing.read();
      if (l)
        s.listing = l;
      applyComments(notesHere(), s.history.current?.regs[0]);
      if (panel.mount() && !stack.el.isConnected) {
        stack.mount(panel.el);
        updateTop();
      }
      const views = cfg.callStack ? currentFrames(s) : [];
      refreshSyntax(cfg.syntax);
      refreshChanges(s, cfg.recentSteps, (i, v) => i === 1 || i >= 4 ? describeStackAddr(views, v) : "", cfg.changes);
      refreshFrameMemory(views);
      refreshArrows(s, cfg.arrows);
      if (cfg.callStack)
        stack.render(views);
      updateColumns();
      refreshLegends(cfg);
    });
    s.history.subscribe(refresh);
    onNotesChange = refresh;
    settings.subscribe(refresh);
    window.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter")
        return;
      const input = ev.target;
      if (!input?.closest?.(".textentrywrap") || !/^\s*(settings|prefs|options)\s*$/i.test(input.value))
        return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      setInputValue(input, "");
      dialog.open();
    }, true);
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
