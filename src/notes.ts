/**
 * User annotations, IDA style: names for addresses (data, code, functions),
 * names for stack variables (an "off(sp)" / "off(r4)" operand inside one
 * function), and comments on instructions. Saved per level in localStorage.
 *
 * annotateRow / annotateInsn rewrite disassembly text to show the names and
 * report where every nameable operand ended up, for hit-testing.
 */
import { functionAt, type Listing } from "./frames";

export interface NotesData {
  /** hex4 address → name */
  names: Record<string, string>;
  /** "fnhex4:operand" (e.g. "4438:-0x4(r4)") → name */
  locals: Record<string, string>;
  /** hex4 address → comment */
  comments: Record<string, string>;
}

export type Target = { kind: "addr"; addr: number } | { kind: "local"; fn: number; operand: string };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const hex4 = (n: number) => (n & 0xffff).toString(16).padStart(4, "0");
export const NAME_RE = /^[A-Za-z_.$?@][\w.$?@]*$/;
/** Words that would read as registers or numbers once substituted. */
const RESERVED = /^(r1[0-5]|r[0-9]|pc|sp|sr|cg|0x[0-9a-f]*|\d.*)$/i;

const empty = (): NotesData => ({ names: {}, locals: {}, comments: {} });

export function notesKey(pathname: string): string {
  const level = pathname.split("/").filter(Boolean).pop() ?? "default";
  return `mcplus.notes.${level}`;
}

export class Notes {
  data: NotesData = empty();
  /** Bumped on every change, for caches. */
  version = 0;
  private subs = new Set<() => void>();

  constructor(
    private key: string,
    private store: Store | null,
  ) {
    try {
      const raw = store?.getItem(key);
      if (raw) this.data = { ...empty(), ...JSON.parse(raw) };
    } catch {
      this.data = empty();
    }
  }

  name(addr: number): string | undefined {
    return this.data.names[hex4(addr)];
  }
  local(fn: number, operand: string): string | undefined {
    return this.data.locals[`${hex4(fn)}:${operand.toLowerCase()}`];
  }
  comment(addr: number): string | undefined {
    return this.data.comments[hex4(addr)];
  }
  nameOf(t: Target): string | undefined {
    return t.kind === "addr" ? this.name(t.addr) : this.local(t.fn, t.operand);
  }
  /** Address with this name, if any. */
  addrOf(name: string): number | undefined {
    for (const [k, v] of Object.entries(this.data.names)) if (v === name) return parseInt(k, 16);
    return undefined;
  }

  /** Name (or with "" unname) a target. Throws on an invalid or duplicate name. */
  rename(t: Target, name: string) {
    name = name.trim();
    if (name) {
      if (!NAME_RE.test(name) || RESERVED.test(name)) throw new Error(`"${name}" isn't a valid name (letters, digits, _ . $; not a register or number)`);
      if (t.kind === "addr") {
        const other = this.addrOf(name);
        if (other !== undefined && other !== t.addr) throw new Error(`"${name}" already names ${hex4(other)}`);
      }
    }
    const [map, k] = t.kind === "addr" ? [this.data.names, hex4(t.addr)] : [this.data.locals, `${hex4(t.fn)}:${t.operand.toLowerCase()}`];
    if (name) map[k] = name;
    else delete map[k];
    this.changed();
  }

  setComment(addr: number, text: string) {
    text = text.replace(/\s+/g, " ").trim();
    if (text) this.data.comments[hex4(addr)] = text;
    else delete this.data.comments[hex4(addr)];
    this.changed();
  }

  /** Nearest named address at or below addr (within `range` bytes), as "name" / "name+0x4". */
  describe(addr: number, range = 0x100): string | undefined {
    let best = -1;
    for (const k of Object.keys(this.data.names)) {
      const a = parseInt(k, 16);
      if (a <= addr && addr - a < range && a > best) best = a;
    }
    if (best < 0) return undefined;
    const n = this.data.names[hex4(best)];
    return addr === best ? n : `${n}+0x${(addr - best).toString(16)}`;
  }

  get empty(): boolean {
    const d = this.data;
    return !Object.keys(d.names).length && !Object.keys(d.locals).length && !Object.keys(d.comments).length;
  }

  export(): string {
    return JSON.stringify(this.data);
  }

  import(json: string) {
    const d = JSON.parse(json);
    if (!d || typeof d !== "object") throw new Error("not a notes object");
    const pick = (o: unknown) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([, v]) => typeof v === "string"));
    this.data = { names: pick(d.names), locals: pick(d.locals), comments: pick(d.comments) };
    this.changed();
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private changed() {
    this.version++;
    try {
      if (this.empty) this.store?.removeItem(this.key);
      else this.store?.setItem(this.key, this.export());
    } catch {
      /* storage full or unavailable: keep in memory */
    }
    for (const f of this.subs) f();
  }
}

// ------------------------------------------------------------ rewriting ----

export interface Span {
  start: number;
  end: number;
  target: Target;
  /** The target has a user name (shown in the text). */
  named: boolean;
}

export interface Annotated {
  text: string;
  spans: Span[];
  /** Address of the row (instruction or label), if it has one. */
  addr?: number;
  label?: boolean;
}

export interface Ctx {
  notes: Notes;
  listing: Listing;
}

/** A listing label with a user name applied: "<main+0x8>" → "<check+0x8>". */
function renameSym(inner: string, ctx: Ctx): string {
  const m = /^([^+\s]+)(\+0x[0-9a-f]+)?$/i.exec(inner);
  if (!m) return inner;
  const lab = ctx.listing.labels.find((l) => l.name === m[1]);
  const n = lab && ctx.notes.name(lab.addr);
  return n ? n + (m[2] ?? "") : inner;
}

const OPS = new RegExp(
  [
    "#(-?0x[0-9a-f]+)((?: <[^>]*>)?)", // 1,2 immediate (+ symbol)
    "&(0x[0-9a-f]+)", // 3 absolute
    "\\$([+-])0x([0-9a-f]+)((?: <[^>]*>)?)", // 4,5,6 pc-relative (+ symbol)
    "(-?0x[0-9a-f]+)\\((r1[0-5]|r[0-9]|sp|pc|sr)\\)", // 7,8 indexed
    "<([^>]*)>", // 9 bare symbol
  ].join("|"),
  "gi",
);

/** Rewrites "mnemonic operands" text at instruction address addr. */
export function annotateInsn(insn: string, addr: number, ctx: Ctx): { text: string; spans: Span[] } {
  const m = /^(\s*[a-z]+(?:\.[bw])?\s*)/i.exec(insn);
  if (!m) return { text: insn, spans: [] };
  const spans: Span[] = [];
  let out = m[1];
  const ops = insn.slice(m[1].length);
  const fn = functionAt(ctx.listing, addr)?.addr;
  let last = 0;
  OPS.lastIndex = 0;
  for (let g; (g = OPS.exec(ops)); ) {
    out += ops.slice(last, g.index);
    last = g.index + g[0].length;
    let text = g[0];
    let target: Target | undefined;
    let name: string | undefined;
    if (g[1] !== undefined) {
      const v = parseInt(g[1], 16) & 0xffff;
      target = { kind: "addr", addr: v };
      name = ctx.notes.name(v);
      text = name ? `#${name}` : g[2] ? `#${g[1]} <${renameSym(g[2].slice(2, -1), ctx)}>` : g[0];
    } else if (g[3] !== undefined) {
      const v = parseInt(g[3], 16);
      target = { kind: "addr", addr: v };
      name = ctx.notes.name(v);
      if (name) text = `&${name}`;
    } else if (g[4] !== undefined) {
      const to = (addr + parseInt(g[5], 16) * (g[4] === "-" ? -1 : 1)) & 0xffff;
      target = { kind: "addr", addr: to };
      name = ctx.notes.name(to);
      const sym = name ?? (g[6] ? renameSym(g[6].slice(2, -1), ctx) : "");
      text = `$${g[4]}0x${g[5]}` + (sym ? ` <${sym}>` : "");
    } else if (g[7] !== undefined) {
      const off = parseInt(g[7], 16);
      const reg = g[8].toLowerCase();
      if (reg === "sp" || reg === "r4") {
        if (fn !== undefined) target = { kind: "local", fn, operand: `${g[7]}(${reg})`.toLowerCase() };
      } else if (Math.abs(off) >= 0x100) target = { kind: "addr", addr: off & 0xffff };
      name = target && ctx.notes.nameOf(target);
      if (name) text = `${name}(${g[8]})`;
    } else if (g[9] !== undefined) {
      text = `<${renameSym(g[9], ctx)}>`;
    }
    if (target) spans.push({ start: out.length, end: out.length + text.length, target, named: !!name });
    out += text;
  }
  out += ops.slice(last);
  return { text: out, spans };
}

/** Rewrites one listing row (instruction or label line). */
export function annotateRow(line: string, ctx: Ctx): Annotated {
  let m = /^([0-9a-f]{4}) <([^>]*)>\s*$/i.exec(line);
  if (m) {
    const addr = parseInt(m[1], 16);
    const name = ctx.notes.name(addr);
    const text = name ? `${m[1]} <${name}>` : line;
    return { text, spans: [{ start: 0, end: text.length, target: { kind: "addr", addr }, named: !!name }], addr, label: true };
  }
  m = /^([0-9a-f]{4}):\s+/i.exec(line);
  if (!m) return { text: line, spans: [] };
  const addr = parseInt(m[1], 16);
  const self: Span = { start: 0, end: 0, target: { kind: "addr", addr }, named: !!ctx.notes.name(addr) };
  // fixed-width bytes field, then the instruction (see asm.ts tokenize)
  if (m[0].length !== 7 || line.length <= 22 || !/^((?:[0-9a-f]{4} ?){1,3})/i.test(line.slice(7, 22))) {
    self.end = line.length;
    return { text: line, spans: [self], addr };
  }
  const r = annotateInsn(line.slice(22), addr, ctx);
  const text = line.slice(0, 22) + r.text;
  self.end = text.length;
  return { text, spans: [...r.spans.map((s) => ({ ...s, start: s.start + 22, end: s.end + 22 })), self], addr };
}

/** The innermost span at text offset `at` (spans may nest inside the row span). */
export function spanAt(spans: Span[], at: number): Span | undefined {
  let best: Span | undefined;
  for (const s of spans) if (s.start <= at && at < s.end && (!best || s.end - s.start < best.end - best.start)) best = s;
  return best;
}

/** The listing with user names applied to its labels (for call stacks etc.). */
export function renamedListing(l: Listing, notes: Notes): Listing {
  if (!Object.keys(notes.data.names).length) return l;
  return { ...l, labels: l.labels.map((lab) => ({ ...lab, name: notes.name(lab.addr) ?? lab.name })) };
}

export function describeTarget(t: Target, ctx: Ctx): string {
  if (t.kind === "local") {
    const f = ctx.listing.labels.find((l) => l.addr === t.fn);
    const fname = ctx.notes.name(t.fn) ?? f?.name ?? hex4(t.fn);
    return `${t.operand} in ${fname}`;
  }
  const lab = ctx.listing.labels.find((l) => l.addr === t.addr);
  return lab ? `${hex4(t.addr)} <${lab.name}>` : hex4(t.addr);
}
