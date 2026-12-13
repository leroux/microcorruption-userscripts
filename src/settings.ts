/** User settings for Microcorruption+, saved in localStorage. */
import { isTheme, type ThemeName } from "./ui/theme";

export interface Settings {
  syntax: boolean;
  arrows: boolean;
  changes: boolean;
  /** How many steps before the last one get the "before" highlight. */
  recentSteps: number;
  callStack: boolean;
  comments: boolean;
  theme: ThemeName;
}

export const DEFAULTS: Settings = {
  syntax: true,
  arrows: true,
  changes: true,
  recentSteps: 3,
  callStack: true,
  comments: true,
  theme: "dark",
};

/** Every localStorage key this script writes starts with this. */
export const PREFIX = "mcplus.";
const KEY = `${PREFIX}settings`;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function sanitize(raw: unknown): Settings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const v = o[k];
    if (k === "recentSteps") {
      if (typeof v === "number" && Number.isFinite(v)) out.recentSteps = Math.max(0, Math.min(20, Math.round(v)));
    } else if (k === "theme") {
      if (isTheme(v)) out.theme = v;
    } else if (typeof v === "boolean") (out as any)[k] = v;
  }
  return out;
}

export class SettingsStore {
  value: Settings;
  private subs = new Set<() => void>();

  constructor(private store: Store | null) {
    this.value = this.read();
  }

  private read(): Settings {
    let raw: unknown = null;
    try {
      raw = JSON.parse(this.store?.getItem(KEY) ?? "null");
    } catch {
      /* unreadable: defaults */
    }
    return sanitize(raw);
  }

  /** Re-read from storage (after a backup import). */
  reload() {
    this.value = this.read();
    for (const f of this.subs) f();
  }

  set(patch: Partial<Settings>) {
    this.value = sanitize({ ...this.value, ...patch });
    try {
      this.store?.setItem(KEY, JSON.stringify(this.value));
    } catch {
      /* storage unavailable */
    }
    for (const f of this.subs) f();
  }

  reset() {
    try {
      this.store?.removeItem(KEY);
    } catch {
      /* storage unavailable */
    }
    this.value = { ...DEFAULTS };
    for (const f of this.subs) f();
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
}

/** All of this script's localStorage keys. */
export function ownKeys(store: Pick<Storage, "length" | "key">): string[] {
  const out: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) out.push(k);
  }
  return out;
}
