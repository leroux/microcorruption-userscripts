# Microcorruption+

**A better debugger for [Microcorruption](https://microcorruption.com), the MSP430 reverse-engineering CTF.**
Step backwards through a program, watch the call stack build, see which bytes each instruction
changed, and leave notes on the disassembly. It installs as a userscript and runs on the real
site, so your level progress stays on microcorruption.com. The script makes no network requests;
its settings and comments are saved in your browser's `localStorage` under `mcplus.*` keys.

![The Microcorruption debugger with Microcorruption+: coloured disassembly with branch arrows and comments, highlighted register and memory changes, a History timeline, and a Call Stack panel](docs/screenshots/debugger-dark.png)
<sub>The Tutorial level, partway through checking a wrong password.</sub>

- **Step backwards** through every instruction, with exact replay.
- **See what changed**: registers and memory touched by recent steps are highlighted.
- **Follow the stack**: a call stack panel, frames marked in memory, and a warning when a return address is overwritten.
- **Read faster**: syntax colouring, branch arrows, and your own comments on any instruction.
- **Fits any window**, in six colour themes.

### Before and after

Both screenshots stop at the same instruction of the Tutorial level after the same commands.

| Microcorruption on its own | With Microcorruption+ |
|---|---|
| ![The plain Microcorruption debugger: uncoloured disassembly, registers and memory with no record of what changed, and no history or call stack](docs/screenshots/before.png) | ![The same moment with Microcorruption+: coloured disassembly with branch arrows and comments, highlighted changes, History and Call Stack panels, laid out in three columns](docs/screenshots/debugger-dark.png) |
| Registers and memory show only their current values, and the console lists the commands you typed (`s`, `s`, `s`, …) without saying what they did. Half the window is empty. | Changed registers and bytes are highlighted, the History lists each step with what it changed, the Call Stack shows you're in `check_password` called from `main`, and the layout fills the window. |

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) (recommended) or
   [Tampermonkey](https://www.tampermonkey.net/).
2. Open [`dist/microcorruption-plus.user.js`](https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js)
   and click **Install**. Updates arrive automatically from that URL.
3. Open any level's debugger, e.g. <https://microcorruption.com/debugger/Tutorial>.

Works in Firefox 140+ and Chrome 105+ (colouring uses the CSS Custom Highlight API).

## Play offline

With [Bun](https://bun.sh) installed and this repository cloned, one command starts Microcorruption
on your computer, with Microcorruption+ built in, and opens it in your browser:

```sh
bun run offline
```

**Run it once while you have internet.** The first run downloads a copy of the site (about 6 MB,
including the Lockitall manual). After that it needs no connection, and `bun install` isn't needed.
Press `Ctrl+C` to stop it.

- Every level, the level map, the assembler and the manual work offline.
- It always runs at <http://localhost:4400>. Your browser keeps progress and comments separately for
  each address, so levels solved offline don't show up on microcorruption.com, or the other way round.
- The **Progress** page shows an error offline, because the solver counts come from the site's server.
- `bun run fixture` downloads the site again if it has been updated.

## Solve on paper

[`level-pdfs/`](level-pdfs) has every level as a PDF, numbered in the order of the site's level list (`00` is the Tutorial, `14` is Vladivostok):

- [`print/`](level-pdfs/print): compact, black and white, US Letter, made for single-sided printing at 100% scale.
- [`tablet/`](level-pdfs/tablet): larger, coloured text with the right half blank, for writing on in a PDF app. Tap a call, jump or
  string address to go to it. Page 1 lists the functions and where each is used; every page links back to it.
- [`msp430-reference.pdf`](level-pdfs/msp430-reference.pdf): a one-page cheat sheet for every level, so print it once.

Each level's PDF has the full disassembly with instruction bytes, the starting registers, any memory the
disassembly doesn't show, the parts of the lock's manual that are specific to the level, and a blank grid for
tracing registers and memory. Jumps end with the address they go to (`→ 4416`), and `>` marks the lines they
land on. Nothing is explained or hinted at beyond what the site says. Check your answers later with
`bun run offline`, which also has the full manuals.

To make them again (needs Google Chrome, and no internet once the offline copy above exists):

```sh
bun install                  # once
bun run paper --all          # or name levels: bun run paper Vladivostok "New Orleans"
```

## What you get

### Step backwards

<img src="docs/screenshots/history.png" width="420" align="right" alt="History panel listing each step with the registers it changed, and a timeline slider">

Overshot the interesting instruction? The **History** box lists every step with the registers it
changed. Drag the timeline, press `Alt+[` / `Alt+]`, or type `back 3` / `fwd` in the console to
move through it. Rewinding resets the emulator and replays it to that point, so registers, memory,
the cycle count, console output and input prompts all match what they were. (If an exact replay
isn't possible, for example after the history was trimmed or on a level that uses the hardware
random number generator, it restores registers and memory instead.)

<br clear="right">

### See what changed

Registers and memory bytes changed by the last step are highlighted in amber, and those changed
in the few steps before it in blue. Hover a register to see its previous value and which step
wrote it.

### Follow the stack

<img src="docs/screenshots/memory.png" width="420" align="right" alt="Memory dump with the current stack frame tinted and bracketed, and return-address slots marked">

The **Call Stack** box lists each frame with its address range and where it returns to. Frames are
tracked exactly on `call` and `ret` while you step. After a `continue` the script can't see the
calls, so it finds frames by scanning the stack for return addresses and marks those with `~`. In the memory dump each frame is tinted and bracketed in the left margin, and its
return-address slot is underlined. When a buffer overflow overwrites a return address, the call
stack, the memory dump and the History all flag it (`⚠ ret to 4141`).

<br clear="right">

### Read the disassembly faster

- MSP430 syntax colouring.
- Branch arrows: loops in purple, and at `pc` whether the branch will be taken, worked out from the
  flags in `sr`.
- Comments on any instruction, saved per level: `Alt+;`, right-click, or
  `comment 4488 count characters until the NUL` in the console.
- Copying from the disassembly or memory dump gives one line per row.

### Fits your window

The page uses as many columns (3, 2 or 1) as it can while every line of text still fits, and
re-measures when the window or the text changes. At the default font that means 3 columns from
about 1620px wide and 2 from about 1160px, so it works in a tiling window manager or side by side
with your notes.

<img src="docs/screenshots/two-columns.png" width="600" alt="The debugger in a narrower window, laid out in two columns">

### Themes

Dark (default), Light, Solarized Light, Solarized Dark, Dracula and High contrast, chosen from
**⚙ Settings** in the site's top bar. Every theme is tested for text contrast.

| Light | Solarized Dark | Dracula |
|---|---|---|
| ![Light theme](docs/screenshots/debugger-light.png) | ![Solarized Dark theme](docs/screenshots/debugger-solarized-dark.png) | ![Dracula theme](docs/screenshots/debugger-dracula.png) |

### And

- `?` on each box header explains its colours.
- **Settings** (⚙ Settings in the top bar, or type `settings`): turn features on and off, choose a
  theme and layout, export or import a backup, or clear everything the script saved. Clearing
  leaves your level progress alone.
- Console API: `mcplus.log()`, `mcplus.history`, `mcplus.rewind(i)`, `mcplus.settings`.

## Extras for solving

These don't need the userscript. Both use only what the site shows before you start a level (the
level map and each level's manual), so they give nothing away.

### Level dependency graph

Arrows point from a level to the levels it unlocks, as on the site's level map.

```mermaid
flowchart TD
  Tutorial --> NewOrleans[New Orleans] --> Sydney
  Sydney --> Reykjavik
  Sydney --> Hanoi
  Hanoi --> Cusco
  Hanoi --> Addis[Addis Ababa]
  Cusco --> Whitehorse --> Montevideo
  Cusco --> Johannesburg
  Johannesburg --> SantaCruz[Santa Cruz]
  Johannesburg --> Jakarta
  Addis --> Novosibirsk
  Reykjavik --> Algiers
  Novosibirsk --> Algiers
  Montevideo --> Algiers
  Jakarta --> Algiers
  Algiers --> Vladivostok --> Bangalore
  Algiers --> Lagos
  Lagos --> Chernobyl
  Bangalore --> Chernobyl
  Chernobyl --> Hollywood
  Tutorial --> Vancouver
  Vancouver --> ColdLake[Cold Lake] --> Churchill --> StJohns[St. John's]
  Vancouver --> Halifax
  Tutorial --> Baku
```

### Lock hardware reference

[docs/lock-hardware.md](docs/lock-hardware.md) collects every level's Lockitall user manual: each
lock's hardware version, what is plugged into its ports (HSM-1, HSM-2, Account Manager, …) and what
each manual says changed from the previous revision.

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
bun run fixture       # download a local copy of the site into e2e/.site (gitignored)
bun run e2e           # browser tests (headless Chrome) against the local copy
bun run e2e:live      # same, against microcorruption.com
bun run e2e:offline   # the offline site: first visit, solving and the manual with other hosts blocked
BROWSER=firefox bun run e2e   # in Firefox (first: bunx playwright-core install firefox)
SANDBOX=1 bun run e2e         # exercise the sandboxed-manager injection path
bun run e2e:paper     # every level's PDFs against the site (needs poppler)
bun e2e/shots.ts out/ # screenshots of each pane
bun e2e/readme-shots.ts  # regenerate the README screenshots in docs/screenshots
bun e2e/unlock.ts     # a Novosibirsk solution shows the "Door Unlocked" dialog
```

To develop against the dev server: run `bun run dev`, open the localhost URL above, tick
**Track external edits** in Violentmonkey and install. Disable the GitHub copy while you do; if
both are enabled, the second one to load turns itself off and says so in the browser console.

The browser tests and `bun run paper` accept the site's license prompt (educational use) on the repo owner's behalf.
The site's content is © NCC Group; the local copy is only for testing and offline use on your own computer, and is not redistributed. The disassembly and lock manuals in `level-pdfs/` are also NCC Group's.

### Themes

`src/ui/theme.ts` lists every colour role: our own panels and syntax colours, and every colour the site
sets in its stylesheet or inline (`SITE_RULES`; ones left alone on purpose are in `SITE_KEPT`).
`src/ui/palettes.ts` gives each theme a value for every role; TypeScript rejects a theme with one missing.
`bun test` checks that no colour is used outside these files, that every colour rule in the local copy
of the site is covered, and that text in every theme meets contrast minimums on each background it
can appear on. `bun scripts/tune-theme.ts` suggests the nearest passing colour for any that fail.
