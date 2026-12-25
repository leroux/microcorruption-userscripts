# Decision Log: Paper version of the levels
**Date**: 2026-12-24
**Intensity**: light

## Decision 1: Where the solving happens

**Options considered:**
- Printed paper: fewest sheets, black and white
- Tablet or Mac: larger text and wide margins, page count doesn't matter
- Both, one PDF: simplest, but cramped on a tablet
- Both, two PDFs: each fits its use, a bit more to build and check

**Choice:** Both, two PDFs (a compact print version and a roomy tablet version from the same data)
**Rationale:** Not stated.

## Decision 2: Print density

**Options considered** (single-sided Letter pages for Vladivostok's listing):
- 2 columns, 7pt: 4 pages, short notes beside instructions
- 2 columns, spaced out: 6 pages, room between lines
- 3 columns, 6pt: 3 pages, almost no room for notes
- 1 column plus notes: 9 pages, half of each page blank

**Choice:** 2 columns, 7pt, portrait
**Rationale:** Not stated; it was the recommended option.

## Decision 3: Initial memory

**Options considered:**
- Summary + blank grid: a few lines for memory the listing doesn't show, plus a page to fill in while tracing
- Summary only: almost no extra paper
- Full memory dump: 117 rows for Vladivostok, nearly all repeating the listing

**Choice:** Summary + blank memory/stack grid with registers
**Rationale:** Not stated; it was the recommended option.

## Decision 4: Tablet layout

**Options considered:**
- Landscape, notes on the right: about one screen per page, works in any PDF app
- One function per page: never splits a function, suits a Freeform board, page sizes vary
- Portrait, notes on the right: more code per page, narrower notes

**Choice:** Landscape, notes on the right
**Rationale:** Not stated; it was the recommended option.

## Decision 5: Reference material

**Options considered:**
- Shared cheat sheet + each level's lock manual: up to a page more per level
- Shared cheat sheet only
- Neither: least paper

**Choice:** Shared MSP430 cheat sheet, printed once, plus each level's lock manual in its PDF
**Rationale:** Not stated; it was the recommended option.

## Decision 6: Where the PDFs live

**Options considered:**
- Gitignored: NCC Group's content stays on this computer (the original design)
- Committed: anyone with the repository can print them without running anything

**Choice:** All 25 levels committed, in `level-pdfs/`
**Rationale:** Requested by the user after the Vladivostok PDFs were done.

## Decision 7: Reading the code on paper

**Options considered:**
- Add each jump's destination address, mark the lines jumps land on, and put a blank line before each function
- Keep the listing exactly as the site prints it

**Choice:** All three additions
**Rationale:** Not stated; it was the recommended option.

## Decision 8: Lock manuals

**Options considered:**
- The full manual in every level
- Only the parts that are specific to the level

**Choice:** Only the specific parts
**Rationale:** The manuals are very repetitive.
