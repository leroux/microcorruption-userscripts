/** Reads a level from the local copy of the site as plain data. */
import type { Page } from "playwright-core";

export interface Row {
  kind: "label" | "code" | "string";
  addr: number;
  /** Code only: the instruction's bytes as the site prints them, "3140 0044". */
  bytes: string;
  text: string;
}

export interface Level {
  /** Position on the site's map page, from 0 (Tutorial); the site itself shows no numbers. */
  number: number;
  name: string;
  /** r0-r15 before the first instruction. */
  regs: number[];
  rows: Row[];
  /** All 64 KiB before the first instruction. */
  mem: Uint8Array;
  /** The lock's user manual, line by line; empty if the level has none. */
  manual: string[];
}

/** "14 Vladivostok" */
export const numbered = (level: Pick<Level, "number" | "name">) => `${String(level.number).padStart(2, "0")} ${level.name}`;

export const hex = (n: number) => n.toString(16).padStart(4, "0");

export function parseListing(text: string): Row[] {
  const rows: Row[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let m: RegExpExecArray | null;
    if ((m = /^([0-9a-f]{4}):\s*(".*")\s*$/.exec(line))) {
      rows.push({ kind: "string", addr: parseInt(m[1], 16), bytes: "", text: m[2] });
      // the bytes column is 15 characters wide; without that, "decd" reads as bytes
    } else if ((m = /^([0-9a-f]{4}):  (?=.{15}\S)((?:[0-9a-f]{4} ){1,3} *)(?<=^.{22})(\S.*)$/.exec(line))) {
      rows.push({
        kind: "code",
        addr: parseInt(m[1], 16),
        bytes: m[2].trim().replace(/\s+/g, " "),
        text: m[3].trimEnd().replace("\t", " "),
      });
    } else if ((m = /^([0-9a-f]{4}) (<.*>|\.\S+)\s*$/.exec(line))) {
      rows.push({ kind: "label", addr: parseInt(m[1], 16), bytes: "", text: m[2] });
    } else throw new Error(`Unexpected line in the listing: ${line}`);
  }
  return rows;
}

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "0": "\0" };

/**
 * Address -> byte for everything the listing shows. The site also prints some binary
 * data as strings, dropping bytes (Baku); a string that doesn't match memory shows nothing.
 */
export function shownBytes(rows: Row[], mem: Uint8Array): Map<number, number> {
  const shown = new Map<number, number>();
  for (const row of rows) {
    const bytes =
      row.kind === "string"
        ? [...row.text.slice(1, -1).replace(/\\x([0-9a-f]{2})|\\(.)/gi, (_, x, c) => (x ? String.fromCharCode(parseInt(x, 16)) : (ESCAPES[c] ?? c)))].map((c) => c.charCodeAt(0))
        : (row.bytes.replace(/ /g, "").match(/../g) ?? []).map((b) => parseInt(b, 16));
    if (row.kind === "string" && bytes.some((b, i) => mem[row.addr + i] !== b)) continue;
    bytes.forEach((b, i) => shown.set(row.addr + i, b));
  }
  return shown;
}

/** Non-zero memory the listing doesn't show, in the site's dump format; repeated words become one line. */
export function summarize(mem: Uint8Array, shown: Map<number, number>): string[] {
  const out: string[] = [];
  const byte = (a: number) => mem[a].toString(16).padStart(2, "0");
  const word = (a: number) => byte(a) + byte(a + 1);
  const hidden = (a: number) => a < mem.length && [a, a + 1].some((b) => mem[b] && !shown.has(b));
  let a = 0;
  while (a < mem.length) {
    if (!hidden(a)) {
      a += 2;
      continue;
    }
    let end = a;
    while (hidden(end) && word(end) === word(a)) end += 2;
    if (end - a >= 8) {
      out.push(`${hex(a)}-${hex(end - 1)}: ${word(a)} repeated`);
      a = end;
      continue;
    }
    const start = a;
    // up to 8 words per line, stopping where a repeated run begins
    while (hidden(a) && a < start + 16 && !(a > start && [2, 4, 6].every((d) => hidden(a + d) && word(a + d) === word(a)))) a += 2;
    const words: string[] = [];
    let ascii = "";
    for (let b = start; b < a; b += 2) words.push(word(b));
    for (let b = start; b < a; b++) ascii += mem[b] >= 0x20 && mem[b] < 0x7f ? String.fromCharCode(mem[b]) : ".";
    out.push(`${hex(start)}: ${words.join(" ")}  ${ascii}`);
  }
  return out;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export const findLevel = (query: string, names: string[]) => names.find((n) => plain(n) === plain(query));

/** Level names from the site's map page, in its order: a level's index is its number. */
export async function levelNames(page: Page, origin: string): Promise<string[]> {
  await page.goto(`${origin}/map`);
  await page.waitForSelector('a[href^="/debugger/"]');
  const hrefs = await page.$$eval('a[href^="/debugger/"]', (as) => as.map((a) => a.getAttribute("href")!));
  return [...new Set(hrefs.map((h) => decodeURIComponent(h.slice("/debugger/".length))))];
}

export async function readLevel(page: Page, origin: string, name: string, number: number): Promise<Level> {
  await page.goto(`${origin}/debugger/${encodeURIComponent(name)}`);
  await page.waitForFunction(() => /\nLive Memory Dump\n/.test(document.body.innerText));
  const raw = await page.evaluate(() => {
    const w = window as any;
    const cpu = localStorage.getItem("cpuid");
    return {
      text: document.body.innerText,
      regs: JSON.parse(w.msp430_getregs(cpu)).data.regs as number[],
      mem: JSON.parse(w.msp430_memory(cpu, "0", "0")).raw as string,
    };
  });
  const listing = raw.text.split("\nDisassembly\n")[1].split("\nLive Memory Dump\n")[0];
  const manual = (raw.text.split("\nManual\n")[1] ?? "")
    .split(/\n© NCC Group/)[0]
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l, i, all) => l || all[i - 1]); // one blank line at a time
  while (manual.length && !manual.at(-1)) manual.pop();
  while (manual.length && !manual[0]) manual.shift();
  return { number, name, regs: raw.regs, rows: parseListing(listing), mem: Uint8Array.from(Buffer.from(raw.mem, "base64")), manual };
}
