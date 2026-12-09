import { OURS } from "./dom";

/** Syntax colours (on the site's dark slate background). */
export const SYNTAX: Record<string, string> = {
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
  comment: "#ff6b6b",
};

/** Change highlight colours: what the last step changed vs. the few steps before. */
export const CHANGE = {
  last: "rgba(255, 190, 0, 0.55)",
  recent: "rgba(80, 150, 255, 0.35)",
};

/** Opaque versions of the change colours, for swatches on the orange headers. */
export const SWATCH = { last: "#ffbe00", recent: "#5096ff" };

export const CSS_TEXT = `
${Object.entries(SYNTAX)
  .map(([k, c]) => `::highlight(mc-${k}) { color: ${c}; }`)
  .join("\n")}
::highlight(mc-mem-last) { background-color: ${CHANGE.last}; color: #fff; }
::highlight(mc-mem-recent) { background-color: ${CHANGE.recent}; }
/* stack frames in the memory dump */
::highlight(mc-frame-a) { background-color: rgba(0, 185, 160, 0.26); }
::highlight(mc-frame-b) { background-color: rgba(199, 146, 234, 0.3); }
::highlight(mc-retslot) { color: #3ddc84; text-decoration: underline 1px #3ddc84; }
::highlight(mc-retbad) { background-color: rgba(255, 50, 50, 0.75); color: #fff; }

/* user comments */
#asmbox pre[data-mcplus-comment]::after, #insndecoded[data-mcplus-comment]::after {
  content: "  ; " attr(data-mcplus-comment); color: #8fbf7f; font-style: italic; white-space: pre;
}
.mcplus-menu {
  position: fixed; z-index: 10000; display: flex; flex-direction: column; min-width: 200px; padding: 3px;
  background: #1d2630; border: 1px solid #4a5a6a; border-radius: 4px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}
.mcplus-menu button {
  all: unset; padding: 4px 10px; font: 12px/18px monospace; color: #e8e8e8; white-space: pre; cursor: pointer; border-radius: 2px;
}
.mcplus-menu button:hover, .mcplus-menu button:focus { background: #33475b; }

html.mcplus-nocomments [data-mcplus-comment]::after { content: none !important; }
html.mcplus-nostack .mcplus-callstack { display: none !important; }

/* settings */
.mcplus-gear { background: rgba(0,0,0,.2); color: #26343e; border: 1px solid rgba(0,0,0,.35); border-radius: 3px;
  font: 13px/16px sans-serif; padding: 0 5px; margin-left: 4px; cursor: pointer; vertical-align: middle; }
.mcplus-gear:hover { background: rgba(0,0,0,.35); color: #fff; }
.mcplus-modal-backdrop { position: fixed; inset: 0; z-index: 10001; background: rgba(5, 10, 15, 0.6);
  display: flex; align-items: center; justify-content: center; }
.mcplus-settings { width: min(560px, 94vw); max-height: 90vh; display: flex; flex-direction: column;
  background: #1d2630; color: #dde3e8; border: 1px solid #4a5a6a; border-radius: 6px; box-shadow: 0 10px 40px rgba(0,0,0,.6);
  font: 13px/1.45 sans-serif; }
.mcplus-settings header { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px;
  background: #e6a01e; color: #1d2630; border-radius: 6px 6px 0 0; }
.mcplus-settings header h2 { margin: 0; font-size: 17px; }
.mcplus-settings header small { font-weight: normal; opacity: .75; font-size: 12px; }
.mcplus-settings-body { overflow: auto; padding: 4px 16px 14px; }
.mcplus-settings h3 { margin: 14px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: #5fd7c8; }
.mcplus-settings p { margin: 6px 0; font: inherit; color: inherit; }
.mcplus-settings button { background: #33475b; color: #e8e8e8; border: 1px solid #4a5a6a; border-radius: 3px;
  padding: 2px 10px; font: 12px/18px sans-serif; cursor: pointer; margin-right: 6px; }
.mcplus-settings button:hover, .mcplus-settings button:focus-visible { background: #45617c; }
.mcplus-settings button.mcplus-x { background: none; border: none; color: #1d2630; font-size: 16px; }
.mcplus-settings button.danger { background: #7a2323; border-color: #a33; white-space: nowrap; flex: none; }
.mcplus-settings button.danger:hover { background: #9b2c2c; }
.mcplus-check { display: flex; gap: 8px; align-items: flex-start; margin: 5px 0; cursor: pointer; }
.mcplus-check input { margin-top: 3px; }
.mcplus-check span { display: flex; flex-direction: column; }
.mcplus-check small, .mcplus-danger small { color: #93a1ad; }
.mcplus-inline input { width: 3.5em; margin: 0 4px; background: #111a22; color: #e8e8e8; border: 1px solid #4a5a6a; border-radius: 3px; }
.mcplus-settings textarea { width: 100%; box-sizing: border-box; background: #111a22; color: #cfd8df; border: 1px solid #4a5a6a;
  border-radius: 3px; font: 11px/1.4 monospace; resize: vertical; height: 80px !important; min-height: 50px; padding: 4px; }
.mcplus-danger { margin-top: 14px !important; padding-top: 10px; border-top: 1px solid #3a4856; display: flex; gap: 8px; align-items: center; }
.mcplus-settings-msg { min-height: 1.4em; margin-top: 8px; color: #3ddc84; }
.mcplus-settings-msg.bad { color: #ff6b6b; }

/* current instruction in the listing (the site marks it with inline red) */
#asmbox .insn[style*="red"] { background: rgba(255, 80, 80, 0.16); box-shadow: inset 2px 0 #ff5050; }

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
/* call stack */
.mcplus-frames { overflow: auto; padding: 4px 8px; min-height: 40px; }
.mcplus-frame { display: flex; gap: 10px; white-space: pre; cursor: pointer; color: #ddd; padding: 0 3px; }
.mcplus-frame:hover { background: rgba(255, 255, 255, 0.06); }
.mcplus-frame .d { color: #7f8c99; min-width: 3ch; text-align: right; }
.mcplus-frame .fn { color: #d4b46a; min-width: 14ch; overflow: hidden; text-overflow: ellipsis; }
.mcplus-frame .at { color: #82aaff; }
.mcplus-frame .rng { color: #9aa7b3; }
.mcplus-frame.bad .fn { color: #ff6b6b; }
.mcplus-frame-ret { color: #7f8c99; padding-left: calc(3ch + 13px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mcplus-frame-ret.bad { color: #ff6b6b; font-weight: bold; }
.mcplus-frame-regs { padding: 2px 8px 6px; color: #82aaff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-top: 1px solid #3a4c5a; min-height: 18px; }
.mcplus-layout-toggle { background: rgba(0,0,0,.2); color: #26343e; border: 1px solid rgba(0,0,0,.35); border-radius: 3px;
  font: bold 11px monospace; padding: 0 6px; cursor: pointer; margin-left: 8px; }
.mcplus-row .bad { color: #ff6b6b; font-weight: bold; }
/* colour keys on box headers */
h2:has(> .mcplus-key) { display: flex; align-items: center; gap: 6px; }
h2 > .mcplus-key { margin-left: auto; }
h2 > span:has(> .mcplus-key) { display: inline-flex; align-items: center; }
.mcplus-key { display: inline-flex; align-items: center; gap: 3px; font: 11px/1 sans-serif; font-weight: normal; white-space: nowrap; }
.mcplus-key .mcplus-sw { width: 9px; height: 9px; border: 1px solid rgba(0,0,0,.5); margin-left: 5px; }
.mcplus-key-label { opacity: .85; }
.mcplus-key-btn { margin: 0 4px 0 6px; width: 17px; height: 17px; padding: 0; border-radius: 50%; cursor: help;
  border: 1px solid rgba(0,0,0,.4); background: rgba(0,0,0,.18); color: inherit; font: bold 11px/15px sans-serif; text-align: center; }
.mcplus-key-btn:hover, .mcplus-key-btn[aria-expanded="true"] { background: rgba(0,0,0,.4); color: #fff; }
.mcplus-pop { position: fixed; z-index: 10002; max-width: 380px; padding: 10px 12px; background: #1d2630; color: #dde3e8;
  border: 1px solid #4a5a6a; border-radius: 5px; box-shadow: 0 6px 24px rgba(0,0,0,.55); font: 12px/1.4 sans-serif; }
.mcplus-pop-title { display: block; margin-bottom: 6px; color: #5fd7c8; text-transform: uppercase; font-size: 11px; letter-spacing: .06em; }
.mcplus-pop-grid { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; align-items: center; }
.mcplus-pop-grid > :nth-child(odd) { justify-self: start; }
.mcplus-pop p { margin: 8px 0 0; color: #93a1ad; font: inherit; }
.mcplus-pop .mcplus-sw { display: inline-block; width: 14px; height: 12px; border: 1px solid rgba(255,255,255,.25); }
.mcplus-sample { font: 12px/16px monospace; padding: 0 2px; border-radius: 2px; white-space: pre; }
.mcplus-line svg { display: block; }
.mcplus-legend { display: inline-block; width: 9px; height: 9px; margin: 0 3px 0 8px; vertical-align: middle; border: 1px solid rgba(0,0,0,.5); }
`;

export function injectStyles(extra = ""): HTMLStyleElement {
  const el = document.createElement("style");
  el.setAttribute(OURS, "");
  el.textContent = CSS_TEXT + extra;
  (document.head ?? document.documentElement).appendChild(el);
  return el;
}

/** A style element whose rules are replaced wholesale (for dynamic per-id rules). */
export function dynamicStyle(): (css: string) => void {
  const el = document.createElement("style");
  el.setAttribute(OURS, "");
  (document.head ?? document.documentElement).appendChild(el);
  let last = "";
  return (css) => {
    if (css !== last) el.textContent = last = css;
  };
}
