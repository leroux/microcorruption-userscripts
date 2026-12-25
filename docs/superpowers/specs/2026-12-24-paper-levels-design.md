# Paper levels: design

## Intent

Solve Microcorruption levels away from the debugger: on printed paper, or by writing on a PDF on a
tablet or Mac. Answers get checked later in the debugger (`bun run offline`). Start with Vladivostok;
the same command should work for the other levels.

**Goals:** few printed pages, readable text, everything needed to reason about a level on the page.
**Non-goals:** checking answers from paper, changes to the userscript.
**Must avoid:** hints or analysis (the PDFs show only what the site shows), and silently missing or
cut-off lines.

## What you run

`bun run paper Vladivostok` writes to `level-pdfs/`:

| File | Contents |
|---|---|
| `print/14-Vladivostok-print.pdf` | Letter portrait, black and white: listing, memory summary, lock manual, blank grid |
| `tablet/14-Vladivostok-tablet.pdf` | The same content in landscape, with larger text and blank space on the right |
| `msp430-reference.pdf` | One-page cheat sheet, the same for every level |

## Print version

- Listing in 2 columns at 7pt (Decision 2): address, bytes, instruction. Function names are bold headings.
  Nothing is folded or left out. Vladivostok's listing measured 4 pages.
- Memory summary (Decision 3): starting registers, plus non-zero memory the listing doesn't show.
  Repeated rows become one line, such as `ff80-fffd: 7e44 repeated`.
- Each function starts after a blank line.
- Tablet only: calls, jumps and the addresses the site explains link to their lines. Page 1 lists the functions
  with links to each place that uses them, since many PDF apps have no back button; every page links to it.
- Jumps end with the address they go to, and `>` marks the lines they land on (Decision 7). The site prints
  some strings as instructions, so only jumps reachable from the start of a function make marks.
- The lock manual follows the listing, without the text most manuals share (Decision 8): `BOILERPLATE` in
  `scripts/paper/level.ts` lists what is left out. `SHOW_LEFT_OUT=1 bun run e2e:paper` prints it per level.
- The last page is a blank grid: register columns and 16-byte memory rows with empty addresses. It has
  no other text, so it can be reprinted alone. Line spacing varies by level so that no page before it is nearly
  empty: the text takes as few pages as the tightest spacing allows, then spreads out to fill them.
- Each page shows the level number and name, page number and address range. Pages are designed for single-sided
  printing, and nothing depends on seeing two pages together.

## Tablet version

Landscape, listing on the left at a larger size, right side blank (Decision 4). Colours follow the
userscript's Light theme. PDF bookmarks for functions if the PDF tool supports them.

## Cheat sheet

Written in our own words: registers, addressing modes, instructions, jumps with the flags they test,
byte order, calling convention, and the interrupt numbers from the Lockitall manual.

## Approaches

1. **Command that builds PDFs from the offline copy (picked by Claude, to be approved).** Reuses the local
   site and the Chrome-based tooling the tests already use, and works without internet.
2. Print button in the userscript: works for anyone on the site, but adds UI to the published script and
   gives less control over page breaks.
3. Print stylesheet for the site: least code, but the page's boxes don't reflow well into columns.

## Constraints

- The PDFs are committed in `level-pdfs/` (Decision 6). The listings and manuals in them are NCC Group's content.
- Reading the levels opens the local site in a hidden browser, which shows the site's license prompt
  (educational use). Automatic acceptance is so far approved only for tests.

## Checks

For every level: each listing line appears in both PDFs once, no text is cut off, and every non-zero
starting byte appears in either the listing or the summary. Vladivostok's pages are also checked by eye.

## Left to the builder

Fonts, exact margins, grid row count, file layout of the script.
