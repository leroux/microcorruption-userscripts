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

/** Where a jump goes, or undefined for anything else. The site prints only the distance: "jnz $-0xc". */
export function jumpTarget(row: Row): number | undefined {
  const m = row.kind === "code" && /^j\w+ \$([+-])0x([0-9a-f]+)/.exec(row.text);
  return m ? (row.addr + (m[1] === "+" ? 1 : -1) * parseInt(m[2], 16)) & 0xffff : undefined;
}

/**
 * The address a row refers to, and where in its text: what a call, br or jump goes to, or a
 * number that the site explains with a name or string, as in `mov #0x44b4 "Enter the password"`.
 */
export function linkTarget(row: Row): { addr: number; from: number; to: number } | undefined {
  if (row.kind !== "code") return undefined;
  const jump = jumpTarget(row);
  if (jump !== undefined) return { addr: jump, from: row.text.indexOf(" ") + 1, to: row.text.length };
  const m = /^(call|br) #0x([0-9a-f]+).*$/.exec(row.text);
  if (m) return { addr: parseInt(m[2], 16), from: m[1].length + 1, to: row.text.length };
  const known = /#0x([0-9a-f]+) (<[^>]*>|"(?:[^"\\]|\\.)*")/.exec(row.text);
  return known ? { addr: parseInt(known[1], 16), from: known.index, to: known.index + known[0].length } : undefined;
}

/**
 * Addresses that jumps land on. The site prints some strings as instructions, and a few of
 * those look like jumps, so only code that can be reached from the start of a function counts.
 */
export function landings(rows: Row[]): Set<number> {
  const code = rows.filter((r) => r.kind === "code");
  const labels = new Set(rows.filter((r) => r.kind === "label").map((r) => r.addr));
  const seen = new Set<Row>();
  const targets = new Set<number>();
  const todo = code.flatMap((r, i) => (labels.has(r.addr) ? [i] : []));
  while (todo.length) {
    const i = todo.pop()!;
    const row = code[i];
    if (!row || seen.has(row)) continue;
    seen.add(row);
    const target = jumpTarget(row);
    if (target !== undefined) {
      targets.add(target);
      // a jump into the middle of an instruction (Hollywood) carries on at the next line
      const next = code.findIndex((r) => r.addr >= target);
      if (next >= 0) todo.push(next);
    }
    // "push pc" then "jmp" is a call that returns to the next line (Hollywood)
    const call = row.text.startsWith("jmp") && code[i - 1]?.text === "push pc";
    if (call || !/^(jmp|br|ret|reti)\b/.test(row.text)) todo.push(i + 1);
  }
  return targets;
}

/** Manual text that says nothing about the level; `keepIn` is the level where it is news. */
export const BOILERPLATE: { text: RegExp; keepIn?: string }[] = [
  { text: /^(OVERVIEW|DETAILS)$/ },
  { text: /^Lockitall LOCKIT .* r \w\.\d+ _+$/i },
  { text: /^User Manual: .* _+$/ },
  { text: /^\(c\) \d+ LOCKITALL Page 1\/1$/ },
  { text: /^The LockIT \w+ \w\.\d+ is the \w+ of a new series of locks\./ },
  { text: /^The LockIT Pro contains a Bluetooth chip/ },
  { text: /^There is no default password on the LockIT Pro/ },
  { text: /^This is Hardware Version \w+\.( It contains the Bluetooth connector built in, and .*)?$/ },
  { text: /^This is Software Revision \d+\.$/ },
  { text: /^- Lockitall is under new management\.$/, keepIn: "Vancouver" },
  { text: /^LockIT Pro Hardware Security Module 1 stores/, keepIn: "Hanoi" },
  { text: /^LockIT Pro Hardware Security Module 2 stores/, keepIn: "Whitehorse" },
];

/** The manual's paragraphs and bullets, each on one line without the padding that justifies it. */
export function paragraphs(manual: string[]): string[] {
  const out: string[] = [];
  let open = false;
  for (const line of manual) {
    const text = line.trim().replace(/\s+/g, " ");
    if (!text) open = false;
    else if (!open || text.startsWith("- ")) {
      out.push(text);
      open = true;
    } else {
      // words split at a hyphen and long hex strings continue without a space
      const joined = out.at(-1)!.endsWith("-") || (/[0-9a-f]{40}$/.test(out.at(-1)!) && /^[0-9a-f]+$/.test(text));
      out[out.length - 1] += (joined ? "" : " ") + text;
    }
  }
  return out;
}

/** The lock's model and the parts of its manual that are specific to this level. */
export function levelManual(name: string, manual: string[]): { lock: string; paragraphs: string[] } {
  const all = paragraphs(manual);
  const title = /^User Manual: Lockitall (.*), (rev \S+)/.exec(all.find((p) => p.startsWith("User Manual")) ?? "");
  return {
    lock: title ? `${title[1]} ${title[2]}` : "",
    paragraphs: all.filter((p) => !BOILERPLATE.some((b) => b.text.test(p) && b.keepIn !== name)),
  };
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
