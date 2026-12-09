# Microcorruption+

A userscript that upgrades the [microcorruption.com](https://microcorruption.com) debugger.

**Install:** with [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/), open
[`dist/microcorruption-plus.user.js`](https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/microcorruption-plus.user.js).

## Features

- [x] Execution history: registers + memory diff recorded after every step / continue / reset
- [ ] Highlight registers and memory changed by the last instruction
- [ ] Time travel: step backwards, history timeline
- [ ] Better disassembly syntax highlighting
- [ ] Branch / jump arrows

For now, open the browser console on a debugger page and run `mcplus.log()` to print recent history.

## How it works

The emulator is Go compiled to WASM and runs in the page; it exposes its API as
`window.msp430_*` functions that the React UI calls. The script installs
accessors for those names at `document-start`, wraps each function as the WASM
runtime defines it, and records state after any call that changes the CPU.

## Development

```sh
bun install
bun test            # unit tests
bun run dev         # rebuild on change + serve http://localhost:8787/microcorruption-plus.user.js
bun run fixture     # download a local copy of the site into e2e/.site (gitignored, for testing only)
bun run e2e         # headless Chrome smoke test against the local copy
bun run e2e:live    # same, against microcorruption.com
```

The site's content is © NCC Group; the local copy is only for testing and is not redistributed.
