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
import { findLevel, hex, landings, levelManual, levelNames, linkTarget, numbered, paragraphs, readLevel, shownBytes, summarize, type Row } from "../scripts/paper/level";
import { JUMPS, ONE_OPERAND, TWO_OPERAND } from "../scripts/paper/reference";

let failed = 0;
let links = 0;
const fail = (message: string) => {
  console.log(`FAIL ${message}`);
  failed++;
};
const squash = (s: string) => s.replace(/\s+/g, "");
/** How the trace grid starts, on the last page. */
const GRID = "Registersafterpcspsrr04";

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
/** Where a jump goes according to its encoding: a signed 10-bit word offset from the next instruction. */
const encodedTarget = (row: Row) => (row.addr + 2 + 2 * (((firstWord(row) & 0x3ff) ^ 0x200) - 0x200)) & 0xffff;
const isJump = (row: Row) => row.kind === "code" && /^j/.test(row.text);
const byteForm = (word: number) => (word & 0x40) !== 0;

const dir = await mkdtemp(join(tmpdir(), "mc-paper-"));
await withSite(async (page, origin) => {
  const all = await levelNames(page, origin);
  const only = process.argv[2] && findLevel(process.argv[2], all);
  if (process.argv[2] && !only) throw new Error(`No level called ${process.argv[2]}`);
  const names = only ? [only] : all;
  const out = await page.context().newPage();
  const odd = new Set<string>();
  /** Manual text the PDFs leave out -> levels it is in. */
  const left = new Map<string, string[]>();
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
    const encoded = new Set(level.rows.filter(isJump).map(encodedTarget));
    const targets = landings(level.rows);
    for (const t of targets) if (!encoded.has(t)) fail(`${name}: no jump goes to ${hex(t)}`);
    const unmarked = level.rows.filter((r) => r.kind === "code" && encoded.has(r.addr) && !targets.has(r.addr));
    if (unmarked.length && process.env.SHOW_LEFT_OUT) console.log(`not marked in ${name}: ${unmarked.map((r) => hex(r.addr)).join(" ")}`);
    const listing = squash(
      level.rows
        .map((r) => (r.kind === "code" && targets.has(r.addr) ? ">" : "") + hex(r.addr) + r.bytes + r.text + (isJump(r) ? `\u2192${hex(encodedTarget(r))}` : ""))
        .join(""),
    );
    const kept = levelManual(name, level.manual).paragraphs;
    for (const p of paragraphs(level.manual)) if (!kept.includes(p)) left.set(p, [...(left.get(p) ?? []), name]);
    const rest = squash(summarize(level.mem, shown).join(""));
    for (const version of ["print", "tablet"] as const) {
      const file = join(dir, fileName(level, version));
      const pages = (await $`pdftotext -raw ${file} -`.text()).split("\f").slice(0, -1).map(squash);
      const total = Number(/Pages:\s+(\d+)/.exec(await $`pdfinfo ${file}`.text())![1]);
      const header = (n: number) => new RegExp(`^${squash(numbered(level)).replace(/\W/g, "\\$&")}([0-9a-f]{4}-[0-9a-f]{4}|tracegrid\\(reprintthispageformore\\))?(functionsgrid)?${n}/${total}`);
      pages.forEach((p, i) => !header(i + 1).test(p) && fail(`${name} ${version}: page ${i + 1} header`));
      const body = pages.map((p, i) => p.replace(header(i + 1), "")).slice(version === "tablet" ? 1 : 0).join("").split(GRID)[0];
      if (!body.startsWith(listing)) fail(`${name} ${version}: listing differs from the site`);
      if (!body.includes(rest)) fail(`${name} ${version}: memory summary missing`);
      if (!body.endsWith(squash(kept.join("")))) fail(`${name} ${version}: manual differs from the site`);
      if (!pages.at(-1)!.includes(GRID)) fail(`${name} ${version}: no trace grid`);

      const linked = new Map<string, number>(); // "a4400" -> how often the PDF links to it
      for (const [, id] of (await Bun.file(file).bytes().then((b) => Buffer.from(b).toString("latin1"))).matchAll(/\/Dest \/(\w+)/g)) linked.set(id, (linked.get(id) ?? 0) + 1);
      if (version === "print") {
        if (linked.size) fail(`${name} print: has links`);
        continue;
      }
      const at = new Map([...(await $`pdfinfo -dests ${file}`.text()).matchAll(/^\s*(\d+) \[.*\] "(\w+)"/gm)].map((m) => [m[2], Number(m[1])]));
      const wanted = new Map<string, number>();
      const listed = new Set(level.rows.map((r) => r.addr));
      const want = (a: number) => wanted.set(`a${hex(a)}`, (wanted.get(`a${hex(a)}`) ?? 0) + 1);
      for (const r of level.rows) {
        const t = linkTarget(r);
        if (t && listed.has(t.addr)) want(t.addr);
        if (r.kind === "label") want(r.addr);
      }
      for (const [id, n] of wanted) {
        const page = at.get(id);
        const text = page && pages[page - 1].replace(header(page), "");
        if (!text || !text.includes(id.slice(1))) fail(`${name} tablet: link to ${id.slice(1)} goes to page ${page}, which doesn't have it`);
        if ((linked.get(id) ?? 0) < n) fail(`${name} tablet: ${linked.get(id) ?? 0} of ${n} links to ${id.slice(1)}`);
      }
      for (const id of linked.keys()) if (!at.has(id)) fail(`${name} tablet: link to ${id} goes nowhere`);
      links += [...linked.values()].reduce((a, b) => a + b, 0);
    }
    if (failed === before) console.log(`PASS ${summary}`);
  }
  if (process.env.SHOW_LEFT_OUT) for (const [p, levels] of left) console.log(`left out of ${levels.length}: ${p}`);
  for (const o of odd) fail(`cheat sheet disagrees with ${o}`);
});
await rm(dir, { recursive: true });
console.log(`${links} links in the tablet PDFs`);
console.log(failed ? `${failed} FAILED` : "PAPER OK");
process.exit(failed ? 1 : 0);
