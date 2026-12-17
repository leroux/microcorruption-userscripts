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

- **Time travel**: History box + timeline; rewind resets and replays the emulator (regs, memory, cycle count, I/O, input prompts exact). `Alt+[` / `Alt+]`, console `back [n]` / `fwd [n]`. Falls back to restoring regs/memory if replay can't be exact (trimmed history, RNG).
- **Change highlighting**: regs and memory bytes changed by the last step (amber) and the N steps before (blue). Register tooltips show previous value and last write.
- **Call stack**: frames tracked exactly on `call`/`ret` while stepping, stack-scan fallback after `continue` (`~`). Return-address slot per frame; clobbered return addresses flagged in the call stack, memory dump and History (`⚠ ret to 4141`).
- **Stack frames in memory**: tinted frame bytes, numbered brackets in a left gutter (span folded `*` rows), return slots underlined.
- **Disassembly**: MSP430 syntax highlighting; branch arrows (loops purple, taken/not-taken at pc from `sr` flags). Copying from the disassembly or memory dump gives one line per row (no blank lines in Firefox or rich-text editors).
- **Comments**: per instruction, per level. `Alt+;`, right-click, or console `comment <addr> [text]`, `notes [export|import|clear]`.
- **Layout that fits the window**: uses the most columns (3, 2 or 1) for which every line of text fits, measured as the window or the text changes; 1 column scrolls. At the default font that is 3 columns from about 1620px and 2 from about 1160px, so it works in tiled and side-by-side windows (toggle in History header).
- **Colour keys**: `?` on each box header.
- **Settings** (⚙ Settings in the top bar, or `settings`): feature toggles, colour theme (Dark, Light, Solarized Light, Solarized Dark, Dracula, High contrast), layout, backup export/import, clear all `mcplus.*` data (site progress untouched).
- **Console API**: `mcplus.log()`, `mcplus.history`, `mcplus.rewind(i)`, `mcplus.settings`.

## How it works

The emulator is Go compiled to WASM and runs in the page; it exposes its API as
`window.msp430_*` functions that the React UI calls. The script installs accessors for those
names at `document-start` and wraps each function as the WASM runtime defines it:

- After any call that changes the CPU, it records registers plus a byte diff of memory
  (`src/session.ts`, `src/history.ts`).
- `msp430_snapshot_all` hands out console output, the stop reason and the "unlocked" flag only
  once; the script forwards anything it reads to the page (so its "Door Unlocked" dialog still
  appears) and keeps a transcript so the console can be restored on rewind.
- If the CPU waits for input but the site's input box isn't open (and you didn't dismiss it),
  the script asks the site to show it and logs a `[mc+]` warning (`src/ui/input-guard.ts`).
- The site can stop refreshing the registers and memory if a command arrives just as its polling
  stops; the script notices the missing poll and restarts polling (`src/ui/poll-guard.ts`).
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
bun e2e/unlock.ts     # a Novosibirsk solution shows the "Door Unlocked" dialog
```

To develop against the dev server: run `bun run dev`, open the localhost URL above, tick
**Track external edits** in Violentmonkey and install. Disable the GitHub copy while you do.

The browser tests accept the site's license prompt (educational use) on the repo owner's behalf.
The site's content is © NCC Group; the local copy is only for testing and is not redistributed.

### Themes

`src/ui/theme.ts` lists every colour role: our own panels and syntax colours, and every colour the site
sets in its stylesheet or inline (`SITE_RULES`; ones left alone on purpose are in `SITE_KEPT`).
`src/ui/palettes.ts` gives each theme a value for every role; TypeScript rejects a theme with one missing.
`bun test` checks that no colour is used outside these files, that every colour rule in the local copy
of the site is covered, and that text in every theme meets contrast minimums on each background it
can appear on. `bun scripts/tune-theme.ts` suggests the nearest passing colour for any that fail.
