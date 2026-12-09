import { API_NAMES, Emu } from "./emu";
import { installHooks } from "./hook";
import { Session } from "./session";
import { CallStackBox, ListingReader, currentFrames, describeStackAddr, refreshFrameMemory } from "./ui/callstack";
import { onPageChange } from "./ui/dom";
import { LAYOUT_CSS, installLayout, updateTop } from "./ui/layout";
import { refreshArrows, refreshChanges, refreshSyntax } from "./ui/features";
import { HistoryPanel, describeEntry, installShortcuts } from "./ui/panel";
import { ReactBridge } from "./ui/react";
import { CHANGE, injectStyles } from "./ui/styles";

let session: Session | null = null;

// Must run before the WASM runtime defines window.msp430_* (document-start).
const hooks = installHooks(window, [...API_NAMES], {
  transform: (name, _args, result) => (name === "msp430_snapshot_all" && session ? session.transformSnapshot(result) : result),
  after: (name, args, result) => session?.onCall(name, args, result),
  onReady: () => console.info("[mc+] emulator API hooked"),
});
session = new Session(new Emu(hooks.raw), new ReactBridge());
const s = session;

// Console API for poking at things.
(window as any).mcplus = {
  session: s,
  history: s.history,
  emu: s.emu,
  raw: hooks.raw,
  rewind: (i: number) => s.rewind(i),
  /** Print the last n history entries. */
  log(n = 10) {
    const e = s.history.entries;
    for (let j = Math.max(0, e.length - n); j < e.length; j++) {
      const d = describeEntry(e, j);
      console.log(`#${e[j].seq} ${d.what}  ${d.chg}`);
    }
  },
};

function start() {
  injectStyles(`:root { --mcplus-last: ${CHANGE.last}; --mcplus-recent: ${CHANGE.recent}; }\n${LAYOUT_CSS}`);
  installLayout();
  const panel = new HistoryPanel(s);
  const stack = new CallStackBox(s);
  const listing = new ListingReader();
  installShortcuts(panel, s);
  const refresh = onPageChange(() => {
    if (!document.getElementById("asmbox")) return; // not on a debugger page
    const l = listing.read();
    if (l) s.listing = l;
    if (panel.mount() && !stack.el.isConnected) {
      stack.mount(panel.el);
      updateTop();
    }
    const views = currentFrames(s);
    refreshSyntax();
    refreshChanges(s, 3, (i, v) => (i === 1 || i >= 4 ? describeStackAddr(views, v) : ""));
    refreshFrameMemory(views);
    refreshArrows(s);
    stack.render(views);
  });
  s.history.subscribe(refresh);
}

if (document.body) start();
else document.addEventListener("DOMContentLoaded", start, { once: true });
