import { API_NAMES, Emu } from "./emu";
import { installHooks } from "./hook";
import { EMPTY_LISTING, type Listing } from "./frames";
import { Notes, notesKey, renamedListing } from "./notes";
import { Session } from "./session";
import { CallStackBox, ListingReader, currentFrames, describeStackAddr, refreshFrameMemory } from "./ui/callstack";
import { onPageChange } from "./ui/dom";
import { LAYOUT_CSS, installLayout, updateTop } from "./ui/layout";
import { refreshArrows, refreshChanges, refreshSyntax, setHighlight } from "./ui/features";
import { applyNotes, installNotesUi, namedMemoryRanges } from "./ui/notes-ui";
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
const bridge = new ReactBridge();
session = new Session(new Emu(hooks.raw), bridge);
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

// Names and comments, per level (the site can switch levels without a reload).
const notesByKey = new Map<string, Notes>();
let onNotesChange = () => {};
function notesHere(): Notes {
  const key = notesKey(location.pathname);
  let n = notesByKey.get(key);
  if (!n) {
    let store: Storage | null = null;
    try {
      store = window.localStorage;
    } catch {
      /* storage blocked */
    }
    n = new Notes(key, store);
    n.subscribe(() => onNotesChange());
    notesByKey.set(key, n);
  }
  return n;
}
/** The listing as the site prints it (labels not renamed). */
let rawListing: Listing = EMPTY_LISTING;
const notesCtx = () => ({ notes: notesHere(), listing: rawListing });
(window as any).mcplus.notes = notesHere;

function start() {
  injectStyles(`:root { --mcplus-last: ${CHANGE.last}; --mcplus-recent: ${CHANGE.recent}; }\n${LAYOUT_CSS}`);
  installLayout();
  const panel = new HistoryPanel(s);
  const stack = new CallStackBox(s);
  const listing = new ListingReader();
  installShortcuts(panel, s);
  installNotesUi({ ctx: notesCtx, print: (t) => bridge.print(t) || console.log(t) });
  const refresh = onPageChange(() => {
    if (!document.getElementById("asmbox")) return; // not on a debugger page
    const l = listing.read();
    if (l) rawListing = l;
    const notes = notesHere();
    s.listing = renamedListing(rawListing, notes);
    setHighlight("mc-name", applyNotes(notesCtx(), s.history.current?.regs[0]), 3);
    setHighlight("mc-name-mem", namedMemoryRanges(notes), 3);
    if (panel.mount() && !stack.el.isConnected) {
      stack.mount(panel.el);
      updateTop();
    }
    const views = currentFrames(s);
    refreshSyntax();
    refreshChanges(s, 3, (i, v) => {
      if (i !== 1 && i < 4) return "";
      const named = notes.describe(v);
      return [named && `→ ${named}`, describeStackAddr(views, v)].filter(Boolean).join("\n");
    });
    refreshFrameMemory(views);
    refreshArrows(s);
    stack.render(views);
  });
  s.history.subscribe(refresh);
  onNotesChange = refresh;
}

if (document.body) start();
else document.addEventListener("DOMContentLoaded", start, { once: true });
