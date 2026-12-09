/** Comments on instructions, saved per level in localStorage. */

export interface NotesData {
  /** hex4 address → comment */
  comments: Record<string, string>;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const hex4 = (n: number) => (n & 0xffff).toString(16).padStart(4, "0");

export function notesKey(pathname: string): string {
  const level = pathname.split("/").filter(Boolean).pop() ?? "default";
  return `mcplus.notes.${level}`;
}

const strings = (o: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([, v]) => typeof v === "string"));

export class Notes {
  data: NotesData = { comments: {} };
  private subs = new Set<() => void>();

  constructor(
    private key: string,
    private store: Store | null,
  ) {
    try {
      const raw = store?.getItem(key);
      if (raw) this.data = { comments: strings(JSON.parse(raw).comments) };
    } catch {
      /* unreadable: start empty */
    }
  }

  comment(addr: number): string | undefined {
    return this.data.comments[hex4(addr)];
  }

  setComment(addr: number, text: string) {
    text = text.replace(/\s+/g, " ").trim();
    if (text) this.data.comments[hex4(addr)] = text;
    else delete this.data.comments[hex4(addr)];
    this.changed();
  }

  get empty(): boolean {
    return !Object.keys(this.data.comments).length;
  }

  export(): string {
    return JSON.stringify(this.data);
  }

  import(json: string) {
    const d = JSON.parse(json);
    if (!d || typeof d !== "object") throw new Error("not a notes object");
    this.data = { comments: strings(d.comments) };
    this.changed();
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private changed() {
    try {
      if (this.empty) this.store?.removeItem(this.key);
      else this.store?.setItem(this.key, this.export());
    } catch {
      /* storage full or unavailable: keep in memory */
    }
    for (const f of this.subs) f();
  }
}
