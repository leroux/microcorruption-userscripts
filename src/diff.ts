/** Byte-level difference between two memory images of equal length. */
export interface MemDiff {
  addrs: Uint32Array;
  before: Uint8Array;
  after: Uint8Array;
}

export const EMPTY_DIFF: MemDiff = Object.freeze({
  addrs: new Uint32Array(0),
  before: new Uint8Array(0),
  after: new Uint8Array(0),
}) as MemDiff;

export function diffBytes(prev: Uint8Array, next: Uint8Array): MemDiff {
  const n = Math.min(prev.length, next.length);
  let count = 0;
  for (let i = 0; i < n; i++) if (prev[i] !== next[i]) count++;
  if (count === 0) return EMPTY_DIFF;
  const addrs = new Uint32Array(count);
  const before = new Uint8Array(count);
  const after = new Uint8Array(count);
  for (let i = 0, j = 0; i < n; i++) {
    if (prev[i] !== next[i]) {
      addrs[j] = i;
      before[j] = prev[i];
      after[j] = next[i];
      j++;
    }
  }
  return { addrs, before, after };
}

/** Apply a diff in place: forward writes `after`, backward writes `before`. */
export function applyDiff(mem: Uint8Array, d: MemDiff, dir: "forward" | "backward"): void {
  const src = dir === "forward" ? d.after : d.before;
  for (let i = 0; i < d.addrs.length; i++) mem[d.addrs[i]] = src[i];
}
