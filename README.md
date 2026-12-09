# Microcorruption+

A userscript that upgrades the [microcorruption.com](https://microcorruption.com) debugger with
time travel, a call stack, change highlighting, syntax colouring, branch arrows, comments and a
layout that fits the window.

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) (recommended) or
   [Tampermonkey](https://www.tampermonkey.net/).
2. Open [`dist/microcorruption-plus.user.js`](https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js)
   and click **Install**. Updates arrive automatically from that URL.
3. Open any level's debugger, e.g. <https://microcorruption.com/debugger/Novosibirsk>.

Works in Firefox 140+ and Chrome 105+ (colouring uses the CSS Custom Highlight API).
Keep only one copy enabled: if two are installed (say, from GitHub and from the dev server),
the second turns itself off and says so in the browser console.

## Features

### Time travel
A **History** box lists every step, continue, input and register/memory edit.

- Click a row, drag the timeline, or use ⏮ ◀ ▶ ⏭ to move the CPU to that point.
- Rewinding is real: the emulator is reset and replayed, so registers, memory, the cycle
  counter, the I/O console and pending input prompts all match. The disassembly's current
  instruction follows along.
- Stepping from an earlier point drops the old "future", like undo.
- If exact replay isn't possible (history trimmed after 200,000 entries, or a level using
  random numbers), registers and memory are restored directly and the box says so.
- Keyboard: **Alt+[** back, **Alt+]** forward. Debugger console: `back [n]`, `fwd [n]`
  (aliases `rw`, `rewind`, `ff`, `forward`; n in hex like the site's other commands).

### Change highlighting
- Registers and memory bytes (hex and ASCII) changed by the **last step** are amber; changes
  from the **steps before** it (3 by default) are blue. The History header has a legend.
- Hover a register for its previous value, when it last changed, and which stack frame it
  points into. (`pc` isn't highlighted since it changes every step.)

### Call stack
- A **Call Stack** box lists frames innermost first (`INT ← putchar ← printf ← main`), each
  with its stack byte range and return target (`returns to printf+0x7c (4642) via [41f6]`).
- Click a frame to scroll the disassembly to its code and the memory dump to its bytes.
- A line at the bottom shows which registers point into which frame (`sp→#0+0  r4→#2+10`).
- Frames are exact while single-stepping (every `call`/`ret` is seen). After a `continue` or
  step over, new frames are found by scanning the stack for return addresses (marked `~`).
- In the memory dump, each frame gets a bracket in a gutter on the left, numbered like the
  Call Stack (`#2`, or `#1–3` when small frames share a row; hover for names and ranges). The
  bracket spans the rows the site folds into `*`, so big frames stay visible. Frame bytes are
  tinted and saved return addresses underlined green.
- **Overflow detection:** if a tracked return address is overwritten, it turns red in the
  dump and the Call Stack box, and the History row of the `ret` that uses it is flagged
  (`⚠ ret to 4141, expected 455c`).

### Disassembly
- **Syntax highlighting** of the listing and the Current Instruction box: addresses, opcode
  bytes, control flow, stack ops, compares, registers, immediates, absolute addresses,
  symbols and strings each get their own colour. The current instruction's row is tinted.
- **Branch arrows** in a gutter beside the listing: forward jumps grey, loops purple. The
  jump at the current pc is green if the flags in `sr` mean it will be taken, red dashed if not.

### Comments
Saved per level in your browser.

- Hover an instruction (in the listing or the Current Instruction box) and press **Alt+;**
  (plain **;** also works when the console isn't focused), or right-click it
  (shift+right-click for the browser's own menu).
- Comments appear after the instruction in green; hover for the full text if it's cut off.
- Debugger console: `comment 4458 load the buffer`, `comment 4458` (removes it), `notes`
  (list), `notes export`, `notes import {...}`, `notes clear`.

### Three-column layout
Disassembly | registers, memory, call stack | current instruction, history, consoles, all
fitting the window without page scrolling. Toggle with the `▥ 3 col` button in the History
header or in Settings (remembered; only on screens at least 1100×600).

### Colour keys
Every box header has a **?** that shows what its colours mean (hover, or click to keep it
open); Register State and Live Memory Dump also show the last-step / before swatches inline.
Keys only list features that are switched on.

### Settings
The **⚙** button in the History header (or `settings` in the debugger console) opens a window to:

- switch syntax highlighting, branch arrows, change highlighting, the call stack and comments
  on or off, and choose how many earlier steps get the "before" highlight;
- pick the three-column or classic layout;
- see and clear comments (this level or all levels) and the recorded history;
- export everything to a JSON backup, or import one;
- **clear all Microcorruption+ data** (comments, settings, layout, history). The site's own
  level progress is never touched.

### Browser console
`mcplus.log()` prints recent history; also `mcplus.history`, `mcplus.rewind(i)`,
`mcplus.settings`, `mcplus.openSettings()`, `mcplus.version`.

## How it works

The emulator is Go compiled to WASM and runs in the page; it exposes its API as
`window.msp430_*` functions that the React UI calls. The script installs accessors for those
names at `document-start` and wraps each function as the WASM runtime defines it:

- After any call that changes the CPU, it records registers plus a byte diff of memory
  (`src/session.ts`, `src/history.ts`).
- `msp430_snapshot_all` hands out console output only once; the script forwards anything it
  reads to the page and keeps a transcript so the console can be restored on rewind.
- Rewind = `reset` + `stepn` to the recorded cycle counts (+ pc, since some instructions take
  no cycles), re-sending input and edits at the right points (`src/replay.ts`). The page is
  then redrawn through its own React callbacks (`src/ui/react.ts`).
- Frames come from watching `call`/`ret` while stepping, plus a stack scan (`src/frames.ts`).
- Colours use `CSS.highlights` ranges over the site's own text, arrows are an SVG overlay,
  comments are CSS pseudo-elements, and the layout is a CSS grid, so React's DOM is never
  rewritten.
- Settings and comments live in `localStorage` under `mcplus.*` keys.

If a userscript manager runs scripts in an isolated sandbox, the script injects itself into
the page with a `<script>` tag (the site's CSP allows inline scripts).

## Development

```sh
bun install
bun test              # unit tests
bun run dev           # rebuild on change + serve http://localhost:8787/microcorruption-plus.user.js
bun run fixture       # download a local copy of the site into e2e/.site (gitignored, testing only)
bun run e2e           # browser tests (headless Chrome) against the local copy
bun run e2e:live      # same, against microcorruption.com
BROWSER=firefox bun run e2e   # in Firefox (first: bunx playwright-core install firefox)
SANDBOX=1 bun run e2e         # exercise the sandboxed-manager injection path
bun e2e/shots.ts out/ # screenshots of each pane
```

To develop against the dev server: run `bun run dev`, open the localhost URL above, tick
**Track external edits** in Violentmonkey and install. Disable the GitHub copy while you do.

The browser tests accept the site's license prompt (educational use) on the repo owner's behalf.
The site's content is © NCC Group; the local copy is only for testing and is not redistributed.
