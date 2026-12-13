/**
 * The Microcorruption+ settings window: feature switches, layout, and data
 * (comments, history, backup, clear everything). Opened from "⚙ Settings" in
 * the site's top navigation bar or the "settings" console command.
 */
import type { Notes } from "../notes";
import type { Session } from "../session";
import { DEFAULTS, PREFIX, ownKeys, type Settings, type SettingsStore } from "../settings";
import { OURS, h } from "./dom";
import { applyLayout, layoutEnabled } from "./layout";
import { THEMES, THEME_LABELS } from "./theme";

export interface SettingsDeps {
  settings: SettingsStore;
  session: Session;
  version: string;
  notesHere(): Notes;
  /** Forget in-memory comments after storage changed underneath them. */
  reloadNotes(): void;
  refresh(): void;
}

const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Comment counts per level, read from storage. */
function commentStats(): { levels: number; comments: number } {
  const s = store();
  let levels = 0;
  let comments = 0;
  if (!s) return { levels, comments };
  for (const k of ownKeys(s)) {
    if (!k.startsWith(`${PREFIX}notes.`)) continue;
    try {
      const n = Object.keys(JSON.parse(s.getItem(k) ?? "{}").comments ?? {}).length;
      if (n) {
        levels++;
        comments += n;
      }
    } catch {
      /* skip unreadable */
    }
  }
  return { levels, comments };
}

/** Everything this script keeps in localStorage, as one JSON backup. */
export function exportBackup(version: string): string {
  const s = store();
  const data: Record<string, string> = {};
  if (s) for (const k of ownKeys(s)) data[k] = s.getItem(k) ?? "";
  return JSON.stringify({ mcplus: version, data }, null, 1);
}

/** Restores a backup; only keys starting with "mcplus." are written. */
export function importBackup(json: string): number {
  const s = store();
  if (!s) throw new Error("localStorage isn't available");
  const parsed = JSON.parse(json);
  const data = parsed?.data;
  if (!data || typeof data !== "object") throw new Error('Not a Microcorruption+ backup (no "data" object)');
  let n = 0;
  for (const [k, v] of Object.entries(data)) {
    if (!k.startsWith(PREFIX) || typeof v !== "string") continue;
    s.setItem(k, v);
    n++;
  }
  return n;
}

const FEATURES: [keyof Settings, string, string][] = [
  ["syntax", "Syntax highlighting", "Colours the disassembly and the current instruction."],
  ["arrows", "Branch arrows", "Jump arrows in a gutter beside the disassembly."],
  ["changes", "Change highlighting", "Registers and memory changed by the last step (and the steps before it)."],
  ["callStack", "Call stack", "The Call Stack box and stack-frame shading in the memory dump."],
  ["comments", "Comments", "Show your instruction comments."],
];

export class SettingsDialog {
  private el: HTMLElement | null = null;
  private msg: HTMLElement | null = null;

  constructor(private deps: SettingsDeps) {
    window.addEventListener(
      "keydown",
      (ev) => {
        if (ev.key === "Escape" && this.el) {
          ev.stopImmediatePropagation();
          this.close();
        }
      },
      true,
    );
  }

  get isOpen() {
    return !!this.el;
  }

  open() {
    this.close();
    const backdrop = h("div", { class: "mcplus-modal-backdrop", [OURS]: "" });
    backdrop.addEventListener("mousedown", (ev) => {
      if (ev.target === backdrop) this.close();
    });
    backdrop.append(this.build());
    document.body.append(backdrop);
    this.el = backdrop;
    backdrop.querySelector<HTMLElement>("input, button")?.focus();
  }

  close() {
    this.el?.remove();
    this.el = null;
  }

  private rerender() {
    if (!this.el) return;
    const text = this.msg?.textContent ?? "";
    const cls = this.msg?.className ?? "";
    this.el.replaceChildren(this.build());
    if (this.msg) {
      this.msg.textContent = text;
      this.msg.className = cls;
    }
  }

  private say(text: string, bad = false) {
    if (!this.msg) return;
    this.msg.textContent = text;
    this.msg.className = `mcplus-settings-msg${bad ? " bad" : ""}`;
  }

  private build(): HTMLElement {
    const d = this.deps;
    const v = d.settings.value;
    const set = (patch: Partial<Settings>) => {
      d.settings.set(patch);
      d.refresh();
    };

    // features
    const features = FEATURES.map(([key, label, hint]) => {
      const box = h("input", { type: "checkbox" }) as HTMLInputElement;
      box.checked = v[key] as boolean;
      box.addEventListener("change", () => set({ [key]: box.checked }));
      return h("label", { class: "mcplus-check" }, box, h("span", {}, h("b", {}, label), h("small", {}, hint)));
    });
    const recent = h("input", { type: "number", min: "0", max: "20", value: String(v.recentSteps), "aria-label": "Steps before" }) as HTMLInputElement;
    recent.addEventListener("change", () => set({ recentSteps: +recent.value }));

    // layout
    const radio = (three: boolean, label: string) => {
      const r = h("input", { type: "radio", name: "mcplus-layout" }) as HTMLInputElement;
      r.checked = layoutEnabled() === three;
      r.addEventListener("change", () => {
        applyLayout(three);
        d.refresh();
      });
      return h("label", { class: "mcplus-check" }, r, h("span", {}, h("b", {}, label)));
    };

    // theme
    const themes = THEMES.map((t) => {
      const r = h("input", { type: "radio", name: "mcplus-theme" }) as HTMLInputElement;
      r.checked = v.theme === t;
      r.addEventListener("change", () => set({ theme: t }));
      return h("label", { class: "mcplus-check" }, r, h("span", {}, h("b", {}, THEME_LABELS[t])));
    });

    // data
    const notes = d.notesHere();
    const here = Object.keys(notes.data.comments).length;
    const all = commentStats();
    const steps = d.session.history.length;
    const level = location.pathname.split("/").filter(Boolean).pop() ?? "this level";
    const button = (label: string, fn: () => void, cls = "") => h("button", { type: "button", class: cls, onClick: fn }, label);
    const backup = h("textarea", { rows: "4", spellcheck: "false", placeholder: "Export fills this box; paste a backup here and press Import." }) as HTMLTextAreaElement;

    const clearLevel = () => {
      if (!here || !confirm(`Remove all ${here} comment(s) on ${level}?`)) return;
      notes.import("{}");
      this.say(`Removed comments on ${level}.`);
      this.rerender();
    };
    const clearAllComments = () => {
      if (!all.comments || !confirm(`Remove all ${all.comments} comment(s) on ${all.levels} level(s)?`)) return;
      const s = store();
      if (s) for (const k of ownKeys(s)) if (k.startsWith(`${PREFIX}notes.`)) s.removeItem(k);
      d.reloadNotes();
      d.refresh();
      this.say("Removed all comments.");
      this.rerender();
    };
    const clearHistory = () => {
      if (!steps || !confirm(`Forget all ${steps} recorded steps? You won't be able to rewind to them.`)) return;
      d.session.history.clear();
      this.say("History cleared. Recording continues from the next step; reset to make full rewinds possible again.");
      this.rerender();
    };
    const doExport = () => {
      backup.value = exportBackup(d.version);
      backup.select();
      navigator.clipboard?.writeText(backup.value).then(
        () => this.say("Backup copied to the clipboard (and shown below)."),
        () => this.say("Backup shown below: copy it somewhere safe."),
      );
    };
    const doImport = () => {
      try {
        const n = importBackup(backup.value);
        d.settings.reload();
        d.reloadNotes();
        applyLayout(layoutEnabled());
        d.refresh();
        this.say(`Imported ${n} item(s).`);
        this.rerender();
      } catch (e) {
        this.say(`Import failed: ${(e as Error).message}`, true);
      }
    };
    const clearEverything = () => {
      if (
        !confirm(
          "Clear ALL Microcorruption+ data?\n\nThis removes comments on every level, your settings and layout choice, and the step history.\nThe site's own level progress is not touched.",
        )
      )
        return;
      const s = store();
      if (s) for (const k of ownKeys(s)) s.removeItem(k);
      d.reloadNotes();
      d.settings.reset();
      d.session.history.clear();
      applyLayout(layoutEnabled());
      d.refresh();
      this.say("All Microcorruption+ data cleared.");
      this.rerender();
    };

    this.msg = h("div", { class: "mcplus-settings-msg", role: "status" });
    const section = (title: string, ...kids: (Node | string)[]) => h("section", {}, h("h3", {}, title), ...kids);

    return h(
      "div",
      { class: "mcplus-settings", role: "dialog", "aria-modal": "true", "aria-label": "Microcorruption+ settings" },
      h(
        "header",
        {},
        h("h2", {}, "Microcorruption+ ", h("small", {}, `v${d.version}`)),
        button("✕", () => this.close(), "mcplus-x"),
      ),
      h(
        "div",
        { class: "mcplus-settings-body" },
        section(
          "Features",
          ...features,
          h("label", { class: "mcplus-inline" }, "Also highlight changes from the ", recent, " steps before the last one"),
          h("p", { class: "mcplus-actions" }, button("Reset settings to defaults", () => {
            d.settings.reset();
            d.refresh();
            this.say(`Settings reset (highlight ${DEFAULTS.recentSteps} steps before, everything on, dark theme).`);
            this.rerender();
          })),
        ),
        section("Theme", ...themes),
        section("Layout", radio(true, "Fit the window (3, 2 or 1 columns, by the window's width)"), radio(false, "Classic (the site's own layout)")),
        section(
          "Data",
          h("p", {}, `Comments on ${level}: ${here}`, " ", button("Clear", clearLevel)),
          h("p", {}, `Comments on all levels: ${all.comments} on ${all.levels} level(s)`, " ", button("Clear", clearAllComments)),
          h("p", {}, `Recorded history: ${steps} step(s)`, " ", button("Clear", clearHistory)),
          h("p", { class: "mcplus-actions" }, button("Export backup", doExport), button("Import backup", doImport)),
          backup,
          h(
            "p",
            { class: "mcplus-danger" },
            button("Clear all Microcorruption+ data", clearEverything, "danger"),
            h("small", {}, "Comments, settings, layout and history. The site's own progress is kept."),
          ),
        ),
        this.msg,
      ),
    );
  }
}
