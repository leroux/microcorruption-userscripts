# Paper levels Implementation Plan

**Goal:** `bun run paper Vladivostok` writes print, tablet and cheat sheet PDFs to `paper/`.

**Architecture:** Read a level from the offline site in headless Chrome, turn it into plain data, lay the
lines out on fixed pages ourselves (monospace text, so line counts are exact), and let Chrome print the HTML.

**Tech Stack:** Bun, playwright-core with the installed Chrome (both already used by the tests).

**Spec:** docs/superpowers/specs/2026-12-24-paper-levels-design.md (approved, including license acceptance)

## Global Constraints

- PDFs show only what the site shows; no hints. `paper/` is gitignored.
- Print: Letter portrait, black and white, 2 columns, 7pt. Tablet: landscape, notes on the right.
- Works without internet once the offline copy exists.

## Review Focus

- Level names with spaces, other capitalisation or apostrophes (`"st. john's"`): found and safely named files.
- Unknown level name: lists the valid names, writes nothing.
- Lines wider than the column (long strings): wrapped with every character kept.
- Strings containing escapes or quotes: their bytes count as shown, so the summary neither repeats nor drops them.
- Levels without a manual (Tutorial): no empty manual section.

### Task 1: Level data (`scripts/paper/level.ts`, `test/paper.test.ts`)

- `parseListing(text: string): Row[]`, `Row = { kind: "label" | "code" | "string"; addr: number; bytes: string; text: string }`
- `shownBytes(rows: Row[]): Map<number, number>`: address to byte for everything the listing shows
- `summarize(mem: Uint8Array, shown: Map<number, number>): string[]`: non-zero memory not shown; runs of 4+ equal words become one line
- `readLevel(page, origin, name): Promise<Level>`, `Level = { name, regs: number[], rows, mem, manual: string[] }`
- [ ] Unit tests for the three pure functions, failing first, then the code

### Task 2: Pages (`scripts/paper/pages.ts`)

- `wrap(text, width, indent): string[]` loses no characters; `paginate(lines, perColumn, columns)` never leaves a label at the bottom of a column
- `levelHtml(level, "print" | "tablet"): string`; each page headed by level, address range and page number; blank grid last
- [ ] Unit tests for `wrap` and `paginate`, failing first, then the code

### Task 3: Cheat sheet and command (`scripts/paper/reference.ts`, `scripts/paper.ts`, `package.json`, `.gitignore`)

- `bun run paper <level>...` or `--all`; refuses to write a PDF with clipped text or an unexpected page count
- [ ] Opcode tables in the sheet are data, so the check below can compare them with real listings

### Task 4: Check every level (`e2e/paper.ts`, `bun run e2e:paper`)

- [ ] Every listing line is in both PDFs once and in order; listing bytes match memory; every non-zero byte
  is in the listing or summary; the cheat sheet's opcodes match each instruction in the listings
- [ ] Look at Vladivostok's pages, document in the README, commit, push
