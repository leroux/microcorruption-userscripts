/**
 * Colour themes. Dark keeps the site's own slate look; the others recolour
 * the whole debugger.
 *
 * Every colour Microcorruption+ draws comes from a CSS variable (--mc-*),
 * set per theme on <html>. Text highlights (::highlight) can't reliably read
 * variables, so their rules are written out once per theme.
 */
export const THEMES = ["dark", "light", "solarized", "solarized-dark", "dracula", "contrast"] as const;
export type ThemeName = (typeof THEMES)[number];

export const THEME_LABELS: Record<ThemeName, string> = {
  dark: "Dark (the site's own colours)",
  light: "Light",
  solarized: "Solarized Light",
  "solarized-dark": "Solarized Dark",
  dracula: "Dracula",
  contrast: "High contrast",
};

type Syntax = Record<
  "addr" | "bytes" | "label" | "mnemonic" | "flow" | "stack" | "compare" | "reg" | "imm" | "abs" | "num" | "rel" | "sym" | "str" | "comment",
  string
>;

interface Palette {
  syntax: Syntax;
  /** Text highlights in the listing and memory dump. */
  hl: { last: string; lastFg: string; recent: string; frameA: string; frameB: string; retslot: string; retbad: string; retbadFg: string };
  /** CSS variables for everything else. */
  vars: Record<string, string>;
}

const DARK: Palette = {
  syntax: {
    addr: "#7f8c99",
    bytes: "#5d6e7d",
    label: "#d4b46a",
    mnemonic: "#e8e8e8",
    flow: "#ff9e57",
    stack: "#c792ea",
    compare: "#5fd7c8",
    reg: "#82aaff",
    imm: "#b5e07a",
    abs: "#ffcb6b",
    num: "#f78c6c",
    rel: "#ff9e57",
    sym: "#9aa7b3",
    str: "#e5c07b",
    comment: "#ff6b6b",
  },
  hl: {
    last: "rgba(255, 190, 0, 0.55)",
    lastFg: "#fff",
    recent: "rgba(80, 150, 255, 0.35)",
    frameA: "rgba(0, 185, 160, 0.26)",
    frameB: "rgba(199, 146, 234, 0.3)",
    retslot: "#3ddc84",
    retbad: "rgba(255, 50, 50, 0.75)",
    retbadFg: "#fff",
  },
  vars: {
    "page-bg": "#1d272f",
    "page-fg": "#fff",
    panel: "#1d2630",
    "panel-fg": "#dde3e8",
    fg: "#e8e8e8",
    row: "#ddd",
    "row-cur": "#fff",
    dim: "#7f8c99",
    muted: "#93a1ad",
    status: "#9aa7b3",
    border: "#4a5a6a",
    rule: "#3a4c5a",
    btn: "#33475b",
    "btn-hover": "#45617c",
    input: "#111a22",
    "input-fg": "#cfd8df",
    hover: "rgba(255, 255, 255, 0.06)",
    shadow: "rgba(0, 0, 0, 0.55)",
    backdrop: "rgba(5, 10, 15, 0.6)",
    heading: "#5fd7c8",
    accent: "#e6a01e",
    "accent-fg": "#1d2630",
    good: "#3ddc84",
    bad: "#ff6b6b",
    warn: "#ffcb6b",
    note: "#8fbf7f",
    "pc-bg": "rgba(255, 80, 80, 0.16)",
    pc: "#ff5050",
    "cur-row": "rgba(236, 147, 0, 0.28)",
    "frame-a": "#2fd3bb",
    "frame-b": "#d3a6f0",
    "frame-a-bg": "rgba(0, 185, 160, 0.45)",
    "frame-b-bg": "rgba(199, 146, 234, 0.5)",
    "br-fwd": "rgba(160, 180, 200, 0.55)",
    "br-fwd-head": "rgba(160, 180, 200, 0.7)",
    "br-back": "rgba(199, 146, 234, 0.65)",
    "br-back-head": "rgba(199, 146, 234, 0.8)",
    "sw-last": "#ffbe00",
    "sw-recent": "#5096ff",
    "sw-border": "rgba(255, 255, 255, 0.25)",
    "gold": "#ec9300",
    "teal": "#00b9a0",
    "box-head-fg": "#26343e",
  },
};

const LIGHT: Palette = {
  syntax: {
    addr: "#6a737d",
    bytes: "#9aa3ad",
    label: "#8a5a00",
    mnemonic: "#1f2328",
    flow: "#c24e00",
    stack: "#8250df",
    compare: "#0a7a6a",
    reg: "#0550ae",
    imm: "#2f7a00",
    abs: "#9a6700",
    num: "#b4361a",
    rel: "#c24e00",
    sym: "#57606a",
    str: "#7d5c00",
    comment: "#cf222e",
  },
  hl: {
    last: "rgba(255, 190, 0, 0.6)",
    lastFg: "#000",
    recent: "rgba(80, 150, 255, 0.28)",
    frameA: "rgba(0, 170, 145, 0.18)",
    frameB: "rgba(150, 90, 220, 0.16)",
    retslot: "#1a7f37",
    retbad: "rgba(220, 30, 30, 0.8)",
    retbadFg: "#fff",
  },
  vars: {
    "page-bg": "#f6f8fa",
    "page-fg": "#1f2328",
    panel: "#ffffff",
    "panel-fg": "#1f2328",
    fg: "#1f2328",
    row: "#24292f",
    "row-cur": "#000",
    dim: "#6a737d",
    muted: "#57606a",
    status: "#57606a",
    border: "#c8d1da",
    rule: "#d8dee4",
    btn: "#eef1f4",
    "btn-hover": "#dde3ea",
    input: "#ffffff",
    "input-fg": "#1f2328",
    hover: "rgba(0, 0, 0, 0.05)",
    shadow: "rgba(0, 0, 0, 0.2)",
    backdrop: "rgba(30, 40, 50, 0.35)",
    heading: "#0a7a6a",
    accent: "#e6a01e",
    "accent-fg": "#1d2630",
    good: "#1a7f37",
    bad: "#cf222e",
    warn: "#9a6700",
    note: "#3f7d2b",
    "pc-bg": "rgba(255, 80, 80, 0.14)",
    pc: "#d1242f",
    "cur-row": "rgba(236, 147, 0, 0.25)",
    "frame-a": "#0a9a85",
    "frame-b": "#8250df",
    "frame-a-bg": "rgba(0, 170, 145, 0.3)",
    "frame-b-bg": "rgba(150, 90, 220, 0.28)",
    "br-fwd": "rgba(90, 105, 120, 0.5)",
    "br-fwd-head": "rgba(90, 105, 120, 0.7)",
    "br-back": "rgba(130, 80, 223, 0.6)",
    "br-back-head": "rgba(130, 80, 223, 0.8)",
    "sw-last": "#ffbe00",
    "sw-recent": "#5096ff",
    "sw-border": "rgba(0, 0, 0, 0.25)",
    "gold": "#ec9300",
    "teal": "#00b9a0",
    "box-head-fg": "#1d2630",
  },
};

// Solarized Light: base3 background, base00 text, the standard accents.
const SOL = {
  base03: "#002b36",
  base02: "#073642",
  base01: "#586e75",
  base00: "#657b83",
  base1: "#93a1a1",
  base2: "#eee8d5",
  base3: "#fdf6e3",
  yellow: "#b58900",
  orange: "#cb4b16",
  red: "#dc322f",
  magenta: "#d33682",
  violet: "#6c71c4",
  blue: "#268bd2",
  cyan: "#2aa198",
  green: "#859900",
};

const SOLARIZED: Palette = {
  syntax: {
    addr: SOL.base1,
    bytes: SOL.base1,
    label: SOL.yellow,
    mnemonic: SOL.base02,
    flow: SOL.orange,
    stack: SOL.violet,
    compare: SOL.cyan,
    reg: SOL.blue,
    imm: SOL.green,
    abs: SOL.yellow,
    num: SOL.magenta,
    rel: SOL.orange,
    sym: SOL.base00,
    str: SOL.yellow,
    comment: SOL.red,
  },
  hl: {
    last: "rgba(181, 137, 0, 0.4)",
    lastFg: SOL.base03,
    recent: "rgba(38, 139, 210, 0.22)",
    frameA: "rgba(42, 161, 152, 0.18)",
    frameB: "rgba(108, 113, 196, 0.17)",
    retslot: SOL.green,
    retbad: "rgba(220, 50, 47, 0.85)",
    retbadFg: SOL.base3,
  },
  vars: {
    "page-bg": SOL.base3,
    "page-fg": SOL.base01,
    panel: SOL.base3,
    "panel-fg": SOL.base01,
    fg: SOL.base01,
    row: SOL.base00,
    "row-cur": SOL.base02,
    dim: SOL.base1,
    muted: SOL.base00,
    status: SOL.base00,
    border: "#d3cbb7",
    rule: "#e4ddc8",
    btn: SOL.base2,
    "btn-hover": "#e3dcc6",
    input: "#fffbf0",
    "input-fg": SOL.base01,
    hover: "rgba(88, 110, 117, 0.08)",
    shadow: "rgba(0, 43, 54, 0.2)",
    backdrop: "rgba(0, 43, 54, 0.3)",
    heading: SOL.cyan,
    accent: SOL.yellow,
    "accent-fg": SOL.base3,
    good: SOL.green,
    bad: SOL.red,
    warn: SOL.yellow,
    note: SOL.green,
    "pc-bg": "rgba(220, 50, 47, 0.12)",
    pc: SOL.red,
    "cur-row": "rgba(181, 137, 0, 0.22)",
    "frame-a": SOL.cyan,
    "frame-b": SOL.violet,
    "frame-a-bg": "rgba(42, 161, 152, 0.3)",
    "frame-b-bg": "rgba(108, 113, 196, 0.3)",
    "br-fwd": "rgba(101, 123, 131, 0.5)",
    "br-fwd-head": "rgba(101, 123, 131, 0.7)",
    "br-back": "rgba(108, 113, 196, 0.6)",
    "br-back-head": "rgba(108, 113, 196, 0.8)",
    "sw-last": "#e0b020",
    "sw-recent": "#5aa5e0",
    "sw-border": "rgba(0, 43, 54, 0.25)",
    "gold": SOL.yellow,
    "teal": SOL.cyan,
    "box-head-fg": SOL.base02,
  },
};

const SOLARIZED_DARK: Palette = {
  syntax: { ...SOLARIZED.syntax, addr: SOL.base01, bytes: SOL.base01, mnemonic: SOL.base1, sym: "#839496" },
  hl: {
    last: "rgba(181, 137, 0, 0.5)",
    lastFg: SOL.base3,
    recent: "rgba(38, 139, 210, 0.35)",
    frameA: "rgba(42, 161, 152, 0.25)",
    frameB: "rgba(108, 113, 196, 0.3)",
    retslot: SOL.green,
    retbad: "rgba(220, 50, 47, 0.85)",
    retbadFg: SOL.base3,
  },
  vars: {
    ...DARK.vars,
    "page-bg": SOL.base03,
    "page-fg": "#839496",
    panel: SOL.base02,
    "panel-fg": SOL.base1,
    fg: SOL.base1,
    row: "#839496",
    "row-cur": SOL.base2,
    dim: SOL.base01,
    muted: SOL.base00,
    status: SOL.base00,
    border: "#1f4f5c",
    rule: "#0d3f4b",
    btn: "#0d4655",
    "btn-hover": "#16596a",
    input: "#00212b",
    "input-fg": SOL.base1,
    hover: "rgba(147, 161, 161, 0.08)",
    heading: SOL.cyan,
    accent: SOL.yellow,
    "accent-fg": SOL.base03,
    good: SOL.green,
    bad: SOL.red,
    warn: SOL.yellow,
    note: SOL.green,
    pc: SOL.red,
    "pc-bg": "rgba(220, 50, 47, 0.18)",
    "cur-row": "rgba(181, 137, 0, 0.3)",
    "frame-a": SOL.cyan,
    "frame-b": SOL.violet,
    "frame-a-bg": "rgba(42, 161, 152, 0.45)",
    "frame-b-bg": "rgba(108, 113, 196, 0.5)",
    "br-fwd": "rgba(131, 148, 150, 0.5)",
    "br-fwd-head": "rgba(131, 148, 150, 0.7)",
    "br-back": "rgba(108, 113, 196, 0.7)",
    "br-back-head": "rgba(108, 113, 196, 0.9)",
    gold: SOL.yellow,
    teal: SOL.cyan,
    "box-head-fg": SOL.base03,
  },
};

const DRAC = {
  bg: "#282a36",
  line: "#44475a",
  fg: "#f8f8f2",
  comment: "#6272a4",
  cyan: "#8be9fd",
  green: "#50fa7b",
  orange: "#ffb86c",
  pink: "#ff79c6",
  purple: "#bd93f9",
  red: "#ff5555",
  yellow: "#f1fa8c",
};

const DRACULA: Palette = {
  syntax: {
    addr: DRAC.comment,
    bytes: "#525a7e",
    label: DRAC.yellow,
    mnemonic: DRAC.fg,
    flow: DRAC.pink,
    stack: DRAC.purple,
    compare: DRAC.cyan,
    reg: "#9aa5ff",
    imm: DRAC.green,
    abs: DRAC.orange,
    num: DRAC.orange,
    rel: DRAC.pink,
    sym: "#a4aac8",
    str: DRAC.yellow,
    comment: DRAC.red,
  },
  hl: {
    last: "rgba(241, 250, 140, 0.45)",
    lastFg: DRAC.bg,
    recent: "rgba(189, 147, 249, 0.35)",
    frameA: "rgba(139, 233, 253, 0.18)",
    frameB: "rgba(255, 121, 198, 0.2)",
    retslot: DRAC.green,
    retbad: "rgba(255, 85, 85, 0.85)",
    retbadFg: "#fff",
  },
  vars: {
    ...DARK.vars,
    "page-bg": DRAC.bg,
    "page-fg": DRAC.fg,
    panel: "#21222c",
    "panel-fg": DRAC.fg,
    fg: DRAC.fg,
    row: "#e2e2dc",
    "row-cur": "#fff",
    dim: DRAC.comment,
    muted: "#a4aac8",
    status: "#a4aac8",
    border: DRAC.line,
    rule: "#383a4a",
    btn: DRAC.line,
    "btn-hover": "#565a73",
    input: "#1e1f29",
    "input-fg": DRAC.fg,
    hover: "rgba(255, 255, 255, 0.06)",
    heading: DRAC.cyan,
    accent: DRAC.purple,
    "accent-fg": DRAC.bg,
    good: DRAC.green,
    bad: DRAC.red,
    warn: DRAC.yellow,
    note: DRAC.green,
    pc: DRAC.red,
    "pc-bg": "rgba(255, 85, 85, 0.18)",
    "cur-row": "rgba(68, 71, 90, 0.9)",
    "frame-a": DRAC.cyan,
    "frame-b": DRAC.pink,
    "frame-a-bg": "rgba(139, 233, 253, 0.4)",
    "frame-b-bg": "rgba(255, 121, 198, 0.45)",
    "br-fwd": "rgba(98, 114, 164, 0.8)",
    "br-fwd-head": "rgba(98, 114, 164, 1)",
    "br-back": "rgba(189, 147, 249, 0.7)",
    "br-back-head": "rgba(189, 147, 249, 0.9)",
    "sw-last": "#e8f07a",
    "sw-recent": DRAC.purple,
    gold: DRAC.orange,
    teal: DRAC.purple,
    "box-head-fg": DRAC.bg,
  },
};

const CONTRAST: Palette = {
  syntax: {
    addr: "#b8b8b8",
    bytes: "#8f8f8f",
    label: "#ffd700",
    mnemonic: "#ffffff",
    flow: "#ffa040",
    stack: "#e38cff",
    compare: "#00ffd5",
    reg: "#79bfff",
    imm: "#80ff5c",
    abs: "#ffe14d",
    num: "#ff9a70",
    rel: "#ffa040",
    sym: "#d0d0d0",
    str: "#ffe14d",
    comment: "#ff5c5c",
  },
  hl: {
    last: "rgba(255, 215, 0, 0.75)",
    lastFg: "#000",
    recent: "rgba(60, 140, 255, 0.55)",
    frameA: "rgba(0, 220, 190, 0.3)",
    frameB: "rgba(220, 120, 255, 0.32)",
    retslot: "#3dff7a",
    retbad: "#ff2020",
    retbadFg: "#fff",
  },
  vars: {
    ...DARK.vars,
    "page-bg": "#000",
    "page-fg": "#fff",
    panel: "#0a0a0a",
    "panel-fg": "#fff",
    fg: "#fff",
    row: "#f0f0f0",
    "row-cur": "#fff",
    dim: "#b8b8b8",
    muted: "#c8c8c8",
    status: "#c8c8c8",
    border: "#8a8a8a",
    rule: "#5a5a5a",
    btn: "#1e1e1e",
    "btn-hover": "#383838",
    input: "#000",
    "input-fg": "#fff",
    hover: "rgba(255, 255, 255, 0.12)",
    shadow: "rgba(0, 0, 0, 0.8)",
    heading: "#00ffd5",
    accent: "#ffb000",
    "accent-fg": "#000",
    good: "#3dff7a",
    bad: "#ff5c5c",
    warn: "#ffe14d",
    note: "#9dff7a",
    pc: "#ff4040",
    "pc-bg": "rgba(255, 64, 64, 0.3)",
    "cur-row": "rgba(255, 176, 0, 0.4)",
    "frame-a": "#00ffd5",
    "frame-b": "#e38cff",
    "frame-a-bg": "rgba(0, 220, 190, 0.55)",
    "frame-b-bg": "rgba(220, 120, 255, 0.55)",
    "br-fwd": "rgba(200, 200, 200, 0.75)",
    "br-fwd-head": "#d0d0d0",
    "br-back": "rgba(227, 140, 255, 0.9)",
    "br-back-head": "#e38cff",
    "sw-border": "rgba(255, 255, 255, 0.6)",
    gold: "#ffb000",
    teal: "#00e0c0",
    "box-head-fg": "#000",
  },
};

export const PALETTES: Record<ThemeName, Palette> = {
  dark: DARK,
  light: LIGHT,
  solarized: SOLARIZED,
  "solarized-dark": SOLARIZED_DARK,
  dracula: DRACULA,
  contrast: CONTRAST,
};

export const isTheme = (v: unknown): v is ThemeName => typeof v === "string" && (THEMES as readonly string[]).includes(v);

/** A theme variable, for inline styles: v("bad") → "var(--mc-bad)". */
export const v = (name: string) => `var(--mc-${name})`;
/** A syntax colour variable, for inline styles. */
export const syn = (k: keyof Syntax) => `var(--mc-syn-${k})`;

const scope = (t: ThemeName) => (t === "dark" ? ":root" : `html.mcplus-theme-${t}`);

function varsCss(t: ThemeName): string {
  const p = PALETTES[t];
  const decl = [
    ...Object.entries(p.vars).map(([k, c]) => `--mc-${k}: ${c};`),
    ...Object.entries(p.syntax).map(([k, c]) => `--mc-syn-${k}: ${c};`),
    `--mcplus-last: ${p.hl.last};`,
    `--mcplus-last-fg: ${p.hl.lastFg};`,
    `--mcplus-recent: ${p.hl.recent};`,
  ];
  return `${scope(t)} { ${decl.join(" ")} }`;
}

function highlightCss(t: ThemeName): string {
  const p = PALETTES[t];
  const s = t === "dark" ? "" : `html.mcplus-theme-${t} `;
  const rule = (name: string, body: string) => `${s}::highlight(${name}) { ${body} }`;
  return [
    ...Object.entries(p.syntax).map(([k, c]) => rule(`mc-${k}`, `color: ${c};`)),
    rule("mc-mem-last", `background-color: ${p.hl.last}; color: ${p.hl.lastFg};`),
    rule("mc-mem-recent", `background-color: ${p.hl.recent};`),
    rule("mc-frame-a", `background-color: ${p.hl.frameA};`),
    rule("mc-frame-b", `background-color: ${p.hl.frameB};`),
    rule("mc-retslot", `color: ${p.hl.retslot}; text-decoration: underline 1px ${p.hl.retslot};`),
    rule("mc-retbad", `background-color: ${p.hl.retbad}; color: ${p.hl.retbadFg};`),
  ].join("\n");
}

/**
 * Restyles the site's own elements for every theme except Dark, which leaves
 * the site exactly as it is.
 */
const SITE_OVERRIDES = (t: ThemeName) => {
  const s = `html.mcplus-theme-${t}`;
  return `
${s}, ${s} body { background: var(--mc-page-bg); color: var(--mc-page-fg); }
${s} a, ${s} a:visited, ${s} #tutorial { color: var(--mc-page-fg); }
${s} .insn { color: var(--mc-fg); }
${s} .insnlabel { color: var(--mc-syn-label); }
${s} #memorybox span { border-color: var(--mc-page-bg); }
${s} .gold-box { border-color: var(--mc-gold); }
${s} .gold-box h2 { background-color: var(--mc-gold); color: var(--mc-box-head-fg); }
${s} .teal-box { border-color: var(--mc-teal); }
${s} .teal-box h2 { background-color: var(--mc-teal); color: var(--mc-box-head-fg); }
${s} .gold-box, ${s} .teal-box { background: var(--mc-panel); }
${s} div.myalert_inner { background: var(--mc-panel); color: var(--mc-panel-fg); box-shadow: 0 10px 40px var(--mc-shadow); }
${s} div#io_output_box { border-color: var(--mc-border); }
${s} table td, ${s} table th { border-color: var(--mc-border); }
${s} .page_header { border-bottom-color: var(--mc-border); }
${s} h3 .highlight { color: var(--mc-fg); }
${s} .textentrywrap input, ${s} .textentrywrap textarea, ${s} #ioresponses input, ${s} input[type=text], ${s} textarea {
  background: var(--mc-input); color: var(--mc-input-fg); border: 1px solid var(--mc-border); }
${s} .button:disabled, ${s} .button:disabled:hover { background: var(--mc-btn); color: var(--mc-dim); }
`;
};

/** All theme CSS: variables, highlight colours, and site overrides. */
export const THEME_CSS = [
  ...THEMES.map(varsCss),
  ...THEMES.map(highlightCss),
  ...THEMES.filter((t) => t !== "dark").map(SITE_OVERRIDES),
].join("\n");

/**
 * Puts the theme's class on <html>. At document-start <html> may not exist
 * yet; then the class is set as soon as it appears.
 */
export function applyTheme(t: ThemeName) {
  if (!document.documentElement) {
    const mo = new MutationObserver(() => {
      if (!document.documentElement) return;
      mo.disconnect();
      applyTheme(t);
    });
    mo.observe(document, { childList: true });
    return;
  }
  const root = document.documentElement.classList;
  for (const name of THEMES) root.toggle(`mcplus-theme-${name}`, name === t && name !== "dark");
}
