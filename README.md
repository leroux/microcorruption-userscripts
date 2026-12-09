# Microcorruption+

A userscript that upgrades the [microcorruption.com](https://microcorruption.com) debugger.

**Install:** with [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/), open
[`dist/microcorruption-plus.user.js`](https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js).
Works in Firefox 140+ and Chrome 105+ (syntax and memory colouring use the CSS Custom Highlight API).

## Features

- **Time travel.** A *History* box under "Current Instruction" lists every step, continue,
  input and register/memory edit. Click a row, drag the timeline, or use ⏮ ◀ ▶ ⏭ to move
  the CPU there. Rewinding is real: the emulator is reset and replayed to that point, so
  registers, memory, the cycle counter, the I/O console and pending input prompts all match.
  Stepping from an earlier point drops the old "future", like undo.
  If exact replay isn't possible (very long history that was trimmed, or a level using
  random numbers), registers and memory are restored directly and the box says so.
  - Keyboard: **Alt+[** back, **Alt+]** forward.
  - Debugger console: `back [n]`, `fwd [n]` (n in hex, like the site's other commands).
- **Call stack.** A *Call Stack* box lists frames innermost first (`INT ← putchar ← printf ← main`),
  each with its stack byte range and where it returns to (`returns to printf+0x7c (4642) via [41f6]`).
  Click a frame to scroll the disassembly to its code and the memory dump to its bytes. A line
  at the bottom shows which registers point into which frame (`sp→#0+0  r4→#2+10`), and the
  same appears in register tooltips.
  - Frames are tracked exactly while single-stepping (each `call`/`ret` is seen); after a
    `continue` or step over, new frames are found by scanning the stack for words that point
    just after a `call` (shown with `~`).
  - In the memory dump, each frame's bytes are tinted and saved return addresses underlined
    green. If a tracked return address gets overwritten (a classic overflow), it turns red in
    the dump and the Call Stack box, and the History row of the `ret` that uses it is flagged.
- **Names and comments**, IDA style, saved per level in your browser:
  - Hover an operand, label or memory byte and press **Alt+N** to name it, or **Alt+;** to
    comment that instruction. Plain **N** / **;** work too when the console isn't focused, and
    right-click opens a menu with the same actions (shift+right-click for the browser's menu).
  - Naming an address (`2400` → `password`) shows it everywhere: `#password`, `&password`,
    `password(r15)`, jump and call targets, the current instruction, register tooltips
    (`r15 → password+0x4`) and an underline in the memory dump. Renaming a function renames
    its label, every `<label+off>` reference and the call stack.
  - Stack variables (`-0x4(r4)`, `0x2(sp)`) are named per function.
  - Console: `name 2400 password`, `name main:-0x4(r4) flag`, `name password` (removes it),
    `comment 4458 load the buffer`, `notes` (list), `notes export`, `notes import {...}`,
    `notes clear`.
- **Three-column layout** that fits the window without page scrolling: disassembly | registers,
  memory, call stack | current instruction, history, consoles. Toggle with the `▥ 3 col`
  button in the History header (remembered; only on screens ≥ 1100×600).
- **Change highlighting.** Registers and memory bytes (hex and ASCII) changed by the last
  step are amber; changes from the three steps before are blue. Hover a register to see its
  previous value and when it last changed. (`pc` is not highlighted since it changes every step.)
- **Syntax highlighting** of the disassembly and the current-instruction box: addresses,
  opcode bytes, control flow, stack ops, compares, registers, immediates, absolute
  addresses, symbols and strings each get their own colour.
- **Branch arrows** in a gutter beside the disassembly: forward jumps grey, loops (backward)
  purple. The jump at the current pc is drawn green if it will be taken given the flags in
  `sr`, red dashed if not.
- `mcplus` in the browser console: `mcplus.log()`, `mcplus.history`, `mcplus.rewind(i)`.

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
- Highlights use `CSS.highlights` ranges over the site's own text, and an SVG overlay for
  arrows, so React's DOM is never rewritten.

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

The browser tests accept the site's license prompt (educational use) on the repo owner's behalf.
The site's content is © NCC Group; the local copy is only for testing and is not redistributed.
