/**
 * Theme coverage and readability.
 *
 *  - every colour Microcorruption+ uses is a theme role (no stray literals);
 *  - every colour rule of the site is either replaced (SITE_RULES) or kept on
 *    purpose (SITE_KEPT), checked against the downloaded copy of the site;
 *  - in every theme, text is readable on each background it can appear on.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PALETTES } from "../src/ui/palettes";
import { ROLES, SITE_KEPT, SITE_RULES, THEMES, type Theme } from "../src/ui/theme";
import { checks, contrast, parseColor } from "./theme-checks";

const ROOT = join(import.meta.dir, "..");
const SITE = join(ROOT, "e2e/.site");

describe("themes", () => {
  test("every theme sets every role to a colour", () => {
    for (const t of THEMES) {
      const p: Theme = PALETTES[t];
      expect(Object.keys(p).sort()).toEqual(Object.keys(ROLES).sort());
      for (const [role, c] of Object.entries(p)) expect(() => parseColor(c), `${t} ${role}`).not.toThrow();
    }
  });

  for (const t of THEMES) {
    test(`${t}: text is readable`, () => {
      const p = PALETTES[t];
      const bad = checks
        .map((c) => ({ ...c, ratio: contrast(p[c.fg], c.on.map((r) => p[r])) }))
        .filter((c) => c.ratio < c.min)
        .map((c) => `${c.where}: ${c.fg} on ${c.on.slice(1).join("+") || c.on[0]} = ${c.ratio.toFixed(2)} (needs ${c.min})`);
      expect(bad).toEqual([]);
    });
  }
});

// ------------------------------------------------------------- coverage ----

const srcFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? srcFiles(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));

describe("colour coverage", () => {
  const files = srcFiles(join(ROOT, "src"));

  test("every var(--mc-…) used is a theme role", () => {
    const roles = new Set(Object.keys(ROLES));
    const unknown: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/var\(--mc-([a-z0-9-]+)\)/g)) if (!roles.has(m[1])) unknown.push(`${f}: ${m[1]}`);
      for (const m of readFileSync(f, "utf8").matchAll(/\bv\("([a-z0-9-]+)"\)/g)) if (!roles.has(m[1])) unknown.push(`${f}: ${m[1]}`);
    }
    expect(unknown).toEqual([]);
  });

  test("no colours outside the theme files (except black tints over header bars)", () => {
    const stray: string[] = [];
    for (const f of files) {
      if (/[/\\](theme|palettes)\.ts$/.test(f)) continue;
      readFileSync(f, "utf8")
        .split("\n")
        .forEach((line, i) => {
          for (const m of line.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)) {
            if (/^rgba\(0,\s*0,\s*0,/.test(m[0])) continue;
            if (/^#[0-9a-f]{4}$/i.test(m[0]) && !/color|background|border|fill|stroke/.test(line)) continue; // hex addresses in text
            stray.push(`${f.slice(ROOT.length + 1)}:${i + 1}: ${m[0]}`);
          }
        });
    }
    expect(stray).toEqual([]);
  });

  const haveSite = existsSync(SITE);
  test.skipIf(!haveSite)("every colour rule in the site's CSS is replaced or kept on purpose", () => {
    const covered = new Set([...SITE_RULES.map((r) => r.site), ...Object.keys(SITE_KEPT)]);
    const colourDecl = /(?:^|;)\s*(?:color|background(?:-color)?|border(?:-[a-z]+)*)\s*:[^;]*(#[0-9a-f]{3,8}\b|rgba?\(|\b(?:red|blue|white|black|orange|gr[ae]y|green)\b)/i;
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const f of readdirSync(SITE).filter((n) => n.endsWith(".css"))) {
      const css = readFileSync(join(SITE, f), "utf8").replace(/@media[^{]*\{/g, "");
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1].trim();
        seen.add(sel);
        if (colourDecl.test(m[2]) && !covered.has(sel)) missing.push(`${f}: ${sel} { ${m[2]} }`);
      }
    }
    expect(missing).toEqual([]);
    // and nothing listed has disappeared from the site
    const stale = [...covered].filter((s) => !s.startsWith("inline:") && !s.includes("(browser default)") && !seen.has(s));
    expect(stale).toEqual([]);
  });

  test.skipIf(!haveSite)("every colour the site's script sets inline is replaced", () => {
    const covered = new Set(SITE_RULES.map((r) => r.site));
    const missing: string[] = [];
    for (const f of readdirSync(SITE).filter((n) => /^App\..*\.js$/.test(n))) {
      const js = readFileSync(join(SITE, f), "utf8");
      for (const m of js.matchAll(/\b[a-zA-Z_$]\.(?:color|background|backgroundColor|borderColor)="[^"]*"/g)) {
        if (!covered.has(`inline: ${m[0]}`)) missing.push(m[0]);
      }
    }
    expect(missing).toEqual([]);
  });
});
