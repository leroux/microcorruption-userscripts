import { describe, expect, test } from "bun:test";
import { Notes, notesKey } from "../src/notes";
import { runCommand } from "../src/ui/notes-ui";

class MemStore {
  m = new Map<string, string>();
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

describe("comments", () => {
  test("persist per key, reload, and clean up when empty", () => {
    const store = new MemStore();
    const notes = new Notes("k", store);
    notes.setComment(0x4458, "  load   the buffer ");
    expect(new Notes("k", store).comment(0x4458)).toBe("load the buffer");
    notes.setComment(0x4458, "");
    expect(store.m.size).toBe(0);
  });

  test("old saved data with names still loads its comments", () => {
    const store = new MemStore();
    store.setItem("k", JSON.stringify({ names: { "2400": "buf" }, locals: {}, comments: { "4400": "hi", "4402": 5 } }));
    expect(new Notes("k", store).data).toEqual({ comments: { "4400": "hi" } });
  });

  test("notesKey uses the level from the path", () => {
    expect(notesKey("/debugger/Novosibirsk")).toBe("mcplus.notes.Novosibirsk");
  });

  test("console commands", () => {
    const notes = new Notes("k", new MemStore());
    expect(runCommand("s", notes)).toBeNull();
    expect(runCommand("name 2400 buf", notes)).toBeNull(); // renaming is gone
    expect(runCommand("comment 4458 load the buffer", notes)).toContain("Commented 4458");
    expect(notes.comment(0x4458)).toBe("load the buffer");
    expect(runCommand("notes", notes)).toContain("4458  ; load the buffer");
    expect(runCommand("comment main hi", notes)).toContain("Usage");
    expect(runCommand("comment 4458", notes)).toContain("Removed");
    expect(notes.empty).toBe(true);
  });
});
