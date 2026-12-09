/**
 * MSP430 disassembly text analysis: syntax tokens, branch targets, branch
 * conditions. Pure functions over the text the site renders, e.g.
 *   "4414:  0724           jz\t$+0x10 <__do_clear_bss+0x0>"
 *   "4400 <__init_stack>"            (label line)
 *   "mov #0x4400, sp"                (current-instruction box)
 */

export type TokenType =
  | "addr"
  | "bytes"
  | "label"
  | "mnemonic"
  | "flow"
  | "stack"
  | "compare"
  | "reg"
  | "imm"
  | "abs"
  | "num"
  | "rel"
  | "sym"
  | "str"
  | "comment";

export interface Token {
  start: number;
  end: number;
  type: TokenType;
}

const FLOW = /^(j\w+|call|br|ret|reti)$/;
const STACK = /^(push|pop)$/;
const COMPARE = /^(cmp|tst|bit)$/;

export function mnemonicType(m: string): TokenType {
  const base = m.replace(/\.[bw]$/, "");
  if (FLOW.test(base)) return "flow";
  if (STACK.test(base)) return "stack";
  if (COMPARE.test(base)) return "compare";
  return "mnemonic";
}

const OPERAND = new RegExp(
  [
    '("[^"]*")', // 0 string literal
    "(<[^>]*>)", // 1 symbol
    "(#-?(?:0x[0-9a-f]+|\\d+))", // 2 immediate
    "(&-?(?:0x[0-9a-f]+|\\d+))", // 3 absolute
    "(@?\\b(?:r1[0-5]|r[0-9]|pc|sp|sr|cg)\\b\\+?)", // 4 register
    "(\\$[+-]0x[0-9a-f]+)", // 5 pc-relative
    "(-?0x[0-9a-f]+|-?\\b\\d+\\b)", // 6 number
  ].join("|"),
  "gi",
);
const OPERAND_TYPES: TokenType[] = ["str", "sym", "imm", "abs", "reg", "rel", "num"];

function operandTokens(text: string, offset: number, out: Token[]) {
  OPERAND.lastIndex = 0;
  for (let m; (m = OPERAND.exec(text)); ) {
    const g = m.slice(1).findIndex((x) => x !== undefined);
    out.push({ start: offset + m.index, end: offset + m.index + m[0].length, type: OPERAND_TYPES[g] });
  }
}

/** "mnemonic operands" (no address/bytes), starting at offset. */
function insnTokens(text: string, offset: number, out: Token[]) {
  const m = /^(\s*)([a-z]+(?:\.[bw])?)/i.exec(text);
  if (!m) return;
  const start = offset + m[1].length;
  out.push({ start, end: start + m[2].length, type: mnemonicType(m[2].toLowerCase()) });
  operandTokens(text.slice(m[0].length), offset + m[0].length, out);
}

export function tokenize(line: string): Token[] {
  const out: Token[] = [];
  // label line: "4400 <__init_stack>"
  let m = /^([0-9a-f]{4}) (<[^>]*>)\s*$/i.exec(line);
  if (m) {
    out.push({ start: 0, end: 4, type: "addr" });
    out.push({ start: 5, end: 5 + m[2].length, type: "label" });
    return out;
  }
  // listing line: "4414:  0724           jz\t$+0x10 <...>"
  m = /^([0-9a-f]{4}:)(\s+)/i.exec(line);
  if (m) {
    out.push({ start: 0, end: 5, type: "addr" });
    const rest = line.slice(m[0].length);
    if (/^\[[^\]]*\]/.test(rest.trim()) || /overwritten/.test(rest)) {
      out.push({ start: m[0].length, end: line.length, type: "comment" });
      return out;
    }
    // bytes: 1-3 groups of 4 hex digits, then (mnemonic) — the bytes field is
    // fixed-width (15 chars), which disambiguates mnemonics like "addc".
    const bytesField = /^((?:[0-9a-f]{4} ?){1,3})/i.exec(line.slice(7, 22));
    if (m[0].length === 7 && bytesField && line.length > 22) {
      out.push({ start: 7, end: 7 + bytesField[1].trimEnd().length, type: "bytes" });
      insnTokens(line.slice(22), 22, out);
      return out;
    }
    insnTokens(rest, m[0].length, out);
    return out;
  }
  insnTokens(line, 0, out);
  return out;
}

export interface Branch {
  from: number;
  to: number;
  mnemonic: string;
  /** Conditional jumps can fall through; jmp/br cannot. */
  conditional: boolean;
}

/**
 * Branch target of a listing line, if it is a jump with a known target.
 * Relative jumps are "$±off" from the instruction's own address.
 */
export function parseBranch(line: string): Branch | null {
  const m = /^([0-9a-f]{4}):\s+(?:[0-9a-f]{4} ?){1,3}\s+([a-z]+)\s+(\S+)/i.exec(line);
  if (!m) return null;
  const from = parseInt(m[1], 16);
  const mn = m[2].toLowerCase();
  const op = m[3];
  if (mn.startsWith("j")) {
    const r = /^\$([+-])0x([0-9a-f]+)/i.exec(op);
    if (!r) return null;
    const off = parseInt(r[2], 16) * (r[1] === "-" ? -1 : 1);
    return { from, to: (from + off) & 0xffff, mnemonic: mn, conditional: mn !== "jmp" };
  }
  if (mn === "br") {
    const r = /^#0x([0-9a-f]+)/i.exec(op);
    if (!r) return null;
    return { from, to: parseInt(r[1], 16), mnemonic: mn, conditional: false };
  }
  return null;
}

/** SR flag bits. */
const C = 1,
  Z = 2,
  N = 4,
  V = 0x100;

/** Whether a jump would be taken with status register `sr`; null if not a jump. */
export function branchTaken(mnemonic: string, sr: number): boolean | null {
  const c = !!(sr & C),
    z = !!(sr & Z),
    n = !!(sr & N),
    v = !!(sr & V);
  switch (mnemonic) {
    case "jmp":
    case "br":
      return true;
    case "jz":
    case "jeq":
      return z;
    case "jnz":
    case "jne":
      return !z;
    case "jc":
    case "jhs":
      return c;
    case "jnc":
    case "jlo":
      return !c;
    case "jn":
      return n;
    case "jge":
      return n === v;
    case "jl":
      return n !== v;
    default:
      return null;
  }
}

/**
 * Assign each branch (as a vertical span between two row indexes) a lane so
 * that overlapping spans never share one. Shorter spans get inner lanes.
 */
export function assignLanes(spans: { a: number; b: number }[]): number[] {
  const order = spans
    .map((s, i) => ({ lo: Math.min(s.a, s.b), hi: Math.max(s.a, s.b), i }))
    .sort((x, y) => x.hi - x.lo - (y.hi - y.lo) || x.lo - y.lo);
  const lanes: { lo: number; hi: number }[][] = [];
  const out = new Array<number>(spans.length);
  for (const s of order) {
    let k = 0;
    while (lanes[k]?.some((o) => o.lo <= s.hi && s.lo <= o.hi)) k++;
    (lanes[k] ??= []).push(s);
    out[s.i] = k;
  }
  return out;
}

/** Character columns of byte `b` (0-15) in a memory dump line "xxxx: hhhh hhhh ...   ascii". */
export function memColumns(line: string): { hex: (b: number) => [number, number]; ascii: (b: number) => [number, number] } | null {
  const m = /^([0-9a-f]{4}): ((?:[0-9a-f]{4} ){8})\s*/i.exec(line);
  if (!m) return null;
  const asciiStart = m[0].length;
  return {
    hex: (b) => {
      const s = 6 + (b >> 1) * 5 + (b & 1) * 2;
      return [s, s + 2];
    },
    ascii: (b) => [asciiStart + b, asciiStart + b + 1],
  };
}
