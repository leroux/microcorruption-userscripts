import { describe, expect, test } from "bun:test";
import { DEFAULTS, SettingsStore, ownKeys, sanitize } from "../src/settings";

class MemStore {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

describe("settings", () => {
  test("sanitize drops junk and clamps numbers", () => {
    expect(sanitize(null)).toEqual(DEFAULTS);
    expect(sanitize({ syntax: "no", arrows: false, recentSteps: 99, bogus: 1 })).toEqual({ ...DEFAULTS, arrows: false, recentSteps: 20 });
    expect(sanitize({ recentSteps: -3 }).recentSteps).toBe(0);
  });

  test("theme must be a known name", () => {
    expect(sanitize({}).theme).toBe("dark");
    expect(sanitize({ theme: "solarized" }).theme).toBe("solarized");
    expect(sanitize({ theme: "light" }).theme).toBe("light");
    expect(sanitize({ theme: "neon" }).theme).toBe("dark");
    expect(sanitize({ theme: 3 }).theme).toBe("dark");
  });

  test("persist, reload and reset", () => {
    const store = new MemStore();
    const s = new SettingsStore(store);
    let calls = 0;
    s.subscribe(() => calls++);
    s.set({ syntax: false });
    expect(new SettingsStore(store).value.syntax).toBe(false);
    store.setItem("mcplus.settings", JSON.stringify({ arrows: false }));
    s.reload();
    expect(s.value).toEqual({ ...DEFAULTS, arrows: false });
    s.reset();
    expect(s.value).toEqual(DEFAULTS);
    expect(store.m.has("mcplus.settings")).toBe(false);
    expect(calls).toBe(3);
  });

  test("ownKeys only lists this script's keys", () => {
    const store = new MemStore();
    store.setItem("cpuid", "x");
    store.setItem("mcplus.layout", "3col");
    store.setItem("mcplus.notes.Novosibirsk", "{}");
    expect(ownKeys(store).sort()).toEqual(["mcplus.layout", "mcplus.notes.Novosibirsk"]);
  });
});
