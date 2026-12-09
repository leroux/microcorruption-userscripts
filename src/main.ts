import { API_NAMES, Emu } from "./emu";
import { History, type Entry } from "./history";
import { installHooks } from "./hook";
import { Recorder } from "./recorder";

const hex4 = (n: number) => n.toString(16).padStart(4, "0");
const REG_NAMES = ["pc", "sp", "sr", "cg", ...Array.from({ length: 12 }, (_, i) => `r${i + 4}`)];

const history = new History();
let recorder: Recorder | null = null;

const hooks = installHooks(window, [...API_NAMES], {
  after: (name, args, result) => recorder?.onCall(name, args, result),
  onReady: () => console.info("[mc+] emulator API hooked"),
});
const emu = new Emu(hooks.raw);
recorder = new Recorder(emu, history);

/** Human-readable summary of one history entry. */
function describe(e: Entry): string {
  const regs = e.changedRegs.map((i) => `${REG_NAMES[i]}=${hex4(e.regs[i])}`).join(" ");
  const d = e.memDiff;
  const mem = Array.from(d.addrs.slice(0, 16), (a, i) => `${hex4(a)}:${d.before[i].toString(16).padStart(2, "0")}→${d.after[i].toString(16).padStart(2, "0")}`).join(" ");
  const more = d.addrs.length > 16 ? ` (+${d.addrs.length - 16})` : "";
  return `#${e.seq} ${e.reason}  ${regs}${mem ? "  mem " + mem + more : ""}  next: ${e.meta.next ?? "?"}`;
}

// Console API for poking at things until the UI exists.
(window as any).mcplus = {
  history,
  emu,
  raw: hooks.raw,
  recorder,
  describe,
  /** Print the last n entries. */
  log(n = 10) {
    for (const e of history.entries.slice(-n)) console.log(describe(e));
  },
};

// Minimal status badge so it's obvious the script is running.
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
    pointerEvents: "none",
  });
  const render = (e: Entry | null) => {
    el.textContent = e ? `MC+ ${history.length} • ${e.reason}` : "MC+ ready";
  };
  render(history.latest ?? null);
  history.subscribe(render);
  document.body.appendChild(el);
}
if (document.body) mountBadge();
else document.addEventListener("DOMContentLoaded", mountBadge, { once: true });
