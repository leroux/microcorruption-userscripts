import { API_NAMES, Emu } from "./emu";
import { installHooks } from "./hook";
import { Notes, notesKey } from "./notes";
import { SettingsStore } from "./settings";
import { Session } from "./session";
import { CallStackBox, ListingReader, currentFrames, describeStackAddr, refreshFrameMemory } from "./ui/callstack";
import { installLineCopy } from "./ui/copy";
import { InputGuard } from "./ui/input-guard";
import { onPageChange } from "./ui/dom";
import { LAYOUT_CSS, installLayout, measureNeeds, updateColumns, updateTop } from "./ui/layout";
import { refreshArrows, refreshChanges, refreshSyntax } from "./ui/features";
import { applyComments, installNotesUi } from "./ui/notes-ui";
import { SettingsDialog } from "./ui/settings-ui";
import { refreshLegends } from "./ui/legends";
import { OURS, h, setInputValue } from "./ui/dom";
import { HistoryPanel, describeEntry, installShortcuts } from "./ui/panel";
import { PollGuard } from "./ui/poll-guard";
import { ReactBridge } from "./ui/react";
import { injectStyles } from "./ui/styles";
import { applyTheme } from "./ui/theme";

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ === "string" ? __VERSION__ : "dev";

let session: Session | null = null;
let guard: InputGuard | null = null;
let pollGuard: PollGuard | null = null;

// Must run before the WASM runtime defines window.msp430_* (document-start).
const hooks = installHooks(window, [...API_NAMES], {
  transform: (name, _args, result) => (name === "msp430_snapshot_all" && session ? session.transformSnapshot(result) : result),
  after: (name, args, result) => {
    session?.onCall(name, args, result);
    guard?.onCall(name);
    pollGuard?.onCall(name);
  },
  onReady: () => console.info("[mc+] emulator API hooked"),
});
const bridge = new ReactBridge();
session = new Session(new Emu(hooks.raw), bridge);
const s = session;
guard = new InputGuard(s, bridge);
pollGuard = new PollGuard((on) => bridge.setPolling(on));
bridge.onRefresh = () => pollGuard?.expectPoll();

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

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked
  }
};
const settings = new SettingsStore(storage());
// Set the theme class straight away (document-start) and on every change.
applyTheme(settings.value.theme);
settings.subscribe(() => applyTheme(settings.value.theme));

// Comments, per level (the site can switch levels without a reload).
const notesByKey = new Map<string, Notes>();
let onNotesChange = () => {};
function notesHere(): Notes {
  const key = notesKey(location.pathname);
  let n = notesByKey.get(key);
  if (!n) {
    n = new Notes(key, storage());
    n.subscribe(() => onNotesChange());
    notesByKey.set(key, n);
  }
  return n;
}
(window as any).mcplus.notes = notesHere;
(window as any).mcplus.settings = settings;
(window as any).mcplus.version = VERSION;
/** Width each box needs for its text to fit (decides 2 columns vs 1). */
(window as any).mcplus.layoutNeeds = measureNeeds;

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
    refresh: () => refresh(),
  });
  (window as any).mcplus.openSettings = () => dialog.open();
  // "⚙ Settings" in the site's top navigation bar, on every page
  const navItem = h(
    "li",
    { class: "mcplus-nav", [OURS]: "" },
    h("a", { href: "#", class: "mcplus-nav-settings", title: "Microcorruption+ settings (console: settings)" }, "⚙ Settings"),
  );
  navItem.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    dialog.open();
  });
  const panel = new HistoryPanel(s);
  const stack = new CallStackBox(s);
  const listing = new ListingReader();
  installShortcuts(panel, s);
  installLineCopy();
  guard?.install();
  installNotesUi({ notes: notesHere, pc: () => s.history.current?.regs[0], print: (t) => bridge.print(t) || console.log(t) });
  refresh = onPageChange(() => {
    const nav = document.querySelector("#nav > ul");
    if (nav && navItem.parentElement !== nav) nav.append(navItem);
    if (!document.getElementById("asmbox")) return; // not on a debugger page
    const cfg = settings.value;
    const root = document.documentElement.classList;
    root.toggle("mcplus-nostack", !cfg.callStack);
    root.toggle("mcplus-nocomments", !cfg.comments);
    const l = listing.read();
    if (l) s.listing = l;
    applyComments(notesHere(), s.history.current?.regs[0]);
    if (panel.mount() && !stack.el.isConnected) {
      stack.mount(panel.el);
      updateTop();
    }
    const views = cfg.callStack ? currentFrames(s) : [];
    refreshSyntax(cfg.syntax);
    refreshChanges(s, cfg.recentSteps, (i, v) => (i === 1 || i >= 4 ? describeStackAddr(views, v) : ""), cfg.changes);
    refreshFrameMemory(views);
    refreshArrows(s, cfg.arrows);
    if (cfg.callStack) stack.render(views);
    updateColumns(); // text widths may have changed
    refreshLegends(cfg);
  });
  s.history.subscribe(refresh);
  onNotesChange = refresh;
  settings.subscribe(refresh);

  // "settings" in the debugger console opens the window
  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key !== "Enter") return;
      const input = ev.target as HTMLInputElement;
      if (!input?.closest?.(".textentrywrap") || !/^\s*(settings|prefs|options)\s*$/i.test(input.value)) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      setInputValue(input, "");
      dialog.open();
    },
    true,
  );
}

if (document.body) start();
else document.addEventListener("DOMContentLoaded", start, { once: true });
