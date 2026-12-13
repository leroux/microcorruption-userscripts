/**
 * Suggests fixes for theme colours that fail the readability checks.
 * For each failing text colour, it finds the smallest change in lightness
 * (same hue and saturation) that passes every check for that colour.
 *
 *   bun scripts/tune-theme.ts          print suggestions
 *   bun scripts/tune-theme.ts --json   the same, as { theme: { role: colour } }
 */
import { PALETTES } from "../src/ui/palettes";
import { THEMES, type Role, type Theme } from "../src/ui/theme";
import { checks, contrast, parseColor } from "../test/theme-checks";

function toHsl([r, g, b]: number[]): [number, number, number] {
  [r, g, b] = [r / 255, g / 255, b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): number[] {
  if (s === 0) return [l, l, l].map((x) => Math.round(x * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((x) => Math.round(x * 255));
}

const hex = (rgb: number[]) => "#" + rgb.map((x) => x.toString(16).padStart(2, "0")).join("");

function passes(p: Theme, role: Role, colour: string) {
  return checks.filter((c) => c.fg === role).every((c) => contrast(colour, c.on.map((r) => p[r])) >= c.min);
}

export function suggest(p: Theme): Partial<Record<Role, string>> {
  const out: Partial<Record<Role, string>> = {};
  const failing = new Set(checks.filter((c) => contrast(p[c.fg], c.on.map((r) => p[r])) < c.min).map((c) => c.fg));
  for (const role of failing) {
    const [r, g, b, a] = parseColor(p[role]);
    const [h, s, l] = toHsl([r, g, b]);
    for (let step = 0.005; step <= 1; step += 0.005) {
      const tries = [Math.min(1, l + step), Math.max(0, l - step)].map((nl) => {
        const rgb = fromHsl(h, s, nl);
        return a < 1 ? `rgba(${rgb.join(", ")}, ${a})` : hex(rgb);
      });
      const ok = tries.find((c) => passes(p, role, c));
      if (ok) {
        out[role] = ok;
        break;
      }
    }
  }
  return out;
}

if (import.meta.main) {
  const all: Record<string, Partial<Record<Role, string>>> = {};
  for (const t of THEMES) all[t] = suggest(PALETTES[t]);
  if (process.argv.includes("--json")) console.log(JSON.stringify(all, null, 1));
  else
    for (const t of THEMES) {
      const s = Object.entries(all[t]);
      console.log(`${t}: ${s.length ? "" : "all readable"}`);
      for (const [role, c] of s) console.log(`  ${role}: ${PALETTES[t][role as Role]} → ${c}`);
    }
}
