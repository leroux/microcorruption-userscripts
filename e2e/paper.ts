/**
 * Checks the PDFs of every level against the site (needs pdftotext and pdfinfo, from poppler):
 *   bun run e2e:paper                 every level
 *   bun run e2e:paper Vladivostok     one level
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { fileName, withSite, writeLevel } from "../scripts/paper";
import { findLevel, hex, levelNames, numbered, readLevel, shownBytes, summarize, type Row } from "../scripts/paper/level";
import { rowText } from "../scripts/paper/pages";
import { JUMPS, ONE_OPERAND, TWO_OPERAND } from "../scripts/paper/reference";

let failed = 0;
const fail = (message: string) => {
  console.log(`FAIL ${message}`);
  failed++;
};
const squash = (s: string) => s.replace(/\s+/g, "");

/** Shorthand mnemonics -> the instruction the cheat sheet says they stand for. */
const REAL: Record<string, string> = {
  ret: "mov", pop: "mov", br: "mov", clr: "mov", nop: "mov", tst: "cmp", inc: "add", incd: "add", dec: "sub", decd: "sub",
  inv: "xor", rla: "add", rlc: "addc", adc: "addc", sbc: "subc", clrc: "bic", setc: "bis",
};

/** Mnemonics the cheat sheet gives for a row's first word. */
function fromSheet(row: Row): string[] {
  const word = firstWord(row);
  if (word >> 13 === 1) return JUMPS.find(([op]) => parseInt(op, 16) === (word & 0xfc00))?.[1] ?? [];
  if (word >> 12 === 1) return ONE_OPERAND.filter(([op]) => parseInt(op, 16) === (word & 0xff80 & ~(byteForm(word) ? 0x40 : 0))).map((o) => o[1]);
  return TWO_OPERAND.filter(([op]) => op === (word >> 12).toString(16)).map((o) => o[1]);
}
const firstWord = (row: Row) => parseInt(row.bytes.slice(2, 4) + row.bytes.slice(0, 2), 16);
const byteForm = (word: number) => (word & 0x40) !== 0;

const dir = await mkdtemp(join(tmpdir(), "mc-paper-"));
await withSite(async (page, origin) => {
  const all = await levelNames(page, origin);
  const only = process.argv[2] && findLevel(process.argv[2], all);
  if (process.argv[2] && !only) throw new Error(`No level called ${process.argv[2]}`);
  const names = only ? [only] : all;
  const out = await page.context().newPage();
  const odd = new Set<string>();
  for (const name of names) {
    const before = failed;
    const level = await readLevel(page, origin, name, all.indexOf(name));
    const shown = shownBytes(level.rows, level.mem);

    for (const [a, b] of shown) if (level.mem[a] !== b) fail(`${name}: listing says ${b.toString(16)} at ${hex(a)}, memory has ${level.mem[a].toString(16)}`);

    // rebuild memory from the listing and the printed summary alone
    const rebuilt = new Uint8Array(0x10000);
    for (const [a, b] of shown) rebuilt[a] = b;
    const put = (a: number, w: string) => rebuilt.set([parseInt(w.slice(0, 2), 16), parseInt(w.slice(2), 16)], a);
    for (const line of summarize(level.mem, shown)) {
      const run = /^(\w{4})-(\w{4}): (\w{4}) repeated$/.exec(line);
      if (run) for (let a = parseInt(run[1], 16); a < parseInt(run[2], 16); a += 2) put(a, run[3]);
      else line.slice(6).split("  ")[0].split(" ").forEach((w, i) => put(parseInt(line.slice(0, 4), 16) + 2 * i, w));
    }
    const wrong = rebuilt.findIndex((b, a) => b !== level.mem[a]);
    if (wrong >= 0) fail(`${name}: paper memory differs at ${hex(wrong)}`);

    for (const row of level.rows) {
      // words below 1000 aren't MSP430 instructions: the site is disassembling data
      if (row.kind !== "code" || firstWord(row) < 0x1000) continue;
      const mnemonic = row.text.split(" ")[0].replace(/\.[bw]$/, "");
      const sheet = fromSheet(row);
      if (!sheet.includes(mnemonic) && !sheet.includes(REAL[mnemonic])) odd.add(`${row.bytes} ${row.text} (${name} ${hex(row.addr)}; sheet: ${sheet.join("/") || "none"})`);
    }

    const summary = await writeLevel(out, level, dir);
    const listing = squash(level.rows.map(rowText).join(""));
    const rest = squash(summarize(level.mem, shown).join(""));
    for (const version of ["print", "tablet"] as const) {
      const file = join(dir, fileName(level, version));
      const pages = (await $`pdftotext -raw ${file} -`.text()).split("\f").slice(0, -1).map(squash);
      const total = Number(/Pages:\s+(\d+)/.exec(await $`pdfinfo ${file}`.text())![1]);
      const header = (n: number) => new RegExp(`^${squash(numbered(level)).replace(/\W/g, "\\$&")}([0-9a-f]{4}-[0-9a-f]{4})?${n}/${total}`);
      pages.forEach((p, i) => i < total - 1 && !header(i + 1).test(p) && fail(`${name} ${version}: page ${i + 1} header`));
      const body = pages.slice(0, -1).map((p, i) => p.replace(header(i + 1), "")).join("");
      if (!body.startsWith(listing)) fail(`${name} ${version}: listing differs from the site`);
      if (!body.includes(rest)) fail(`${name} ${version}: memory summary missing`);
      if (!body.endsWith(squash(level.manual.join("")))) fail(`${name} ${version}: manual differs from the site`);
      if (!pages.at(-1)!.includes("Registers")) fail(`${name} ${version}: no trace grid`);
      if (!pages.at(-1)!.startsWith(squash(numbered(level)))) fail(`${name} ${version}: trace grid header`);
    }
    if (failed === before) console.log(`PASS ${summary}`);
  }
  for (const o of odd) fail(`cheat sheet disagrees with ${o}`);
});
await rm(dir, { recursive: true });
console.log(failed ? `${failed} FAILED` : "PAPER OK");
process.exit(failed ? 1 : 0);
