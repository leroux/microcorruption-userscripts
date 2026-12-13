/**
 * Colour themes, built from one template.
 *
 * ROLES lists every colour Microcorruption+ shows: its own panels and syntax
 * colours, and every colour the site itself sets (in its stylesheet or inline).
 * A theme is a value for each role, so TypeScript rejects a theme that leaves
 * one out. To add a colour anywhere: add a role here, give every theme a
 * value, and use it as var(--mc-<role>) (or v("<role>") in inline styles).
 *
 * SITE_RULES maps each colour rule of the site to the roles that replace it.
 * test/theme.test.ts checks it against the downloaded copy of the site
 * (any colour rule not listed fails the test) and checks text contrast for
 * every theme.
 */
import { PALETTES } from "./palettes";

/** Every colour role, with where it shows up. */
export const ROLES = {
  // ---- the page (site elements)
  "page-bg": "Page background (body)",
  "page-fg": "Page text: memory dump, registers, console output",
  link: "Links in the page text",
  "box-bg": "Inside of the site's boxes (Disassembly, Registers, …)",
  "box-gold": "Gold box borders and header bars",
  "box-teal": "Teal box borders and header bars",
  "box-head-fg": "Text on box header bars",
  insn: "Disassembly text when syntax colours are off",
  "insn-label": "Function labels (<main>) when syntax colours are off",
  "pc-fg": "Current instruction text (the site colours it red)",
  "pc-bg": "Current instruction row background",
  "pc-bar": "Current instruction marker bar",
  "bp-bg": "Breakpoint row background (the site uses dark blue)",
  "bp-fg": "Breakpoint row text when syntax colours are off",
  "bp-bar": "Breakpoint marker bar",
  watch: "Tracked-register markers in the memory dump (the site's track command)",
  "mem-cell-border": "Border around each memory byte group",
  "console-bg": "Debugger console and I/O input boxes",
  "console-fg": "Text in the console and I/O input boxes",
  "io-border": "Border of the I/O output box",
  "dialog-bg": "The site's pop-up dialogs (door unlocked, …)",
  "dialog-fg": "Text in the site's pop-up dialogs",
  "disabled-bg": "Disabled site buttons",
  "disabled-fg": "Text on disabled site buttons",
  "error-fg": "Unknown-command message in the console",
  "head-btn-hover-fg": "Text of a hovered button on a box header bar",
  // ---- Microcorruption+ panels, dialogs and popups
  panel: "Settings window and colour-key popups",
  "panel-fg": "Text in the settings window and popups",
  fg: "Main text in our panels and menus",
  row: "History and call-stack rows",
  "row-cur": "Text of the current history row",
  "cur-row": "Current history row background",
  dim: "Secondary text: step numbers, frame depth, return info",
  muted: "Hints in settings and popups",
  status: "History status line, frame ranges",
  border: "Borders of our panels and controls",
  rule: "Divider lines",
  btn: "Button background",
  "btn-hover": "Button background on hover",
  danger: "The \"Clear all data\" button",
  "danger-fg": "Text on the \"Clear all data\" button",
  "danger-border": "Border of the \"Clear all data\" button",
  "danger-hover": "The \"Clear all data\" button on hover",
  slider: "History timeline slider",
  input: "Text boxes in the settings window",
  "input-fg": "Text in our text boxes",
  hover: "Row hover tint",
  shadow: "Drop shadows",
  backdrop: "Behind the settings window",
  heading: "Section headings in settings and popups",
  accent: "Settings window title bar",
  "accent-fg": "Text on the settings title bar",
  good: "Success messages; branch will be taken",
  bad: "Errors, overwritten return addresses; branch won't be taken",
  warn: "Warnings; what a history step changed",
  note: "Your comments",
  "frame-a": "Stack frame bracket (even depth)",
  "frame-b": "Stack frame bracket (odd depth)",
  "frame-a-bg": "Key swatch for frame tint (even)",
  "frame-b-bg": "Key swatch for frame tint (odd)",
  "br-fwd": "Forward jump arrows",
  "br-fwd-head": "Forward jump arrowheads",
  "br-back": "Backward jump (loop) arrows",
  "br-back-head": "Backward jump arrowheads",
  "sw-last": "Header swatch: changed by the last step",
  "sw-recent": "Header swatch: changed in the steps before",
  "sw-border": "Border around key swatches",
  // ---- text highlights (memory dump, registers)
  "chg-last": "Changed by the last step",
  "chg-last-fg": "Text changed by the last step",
  "chg-recent": "Changed in the few steps before",
  "mem-frame-a": "Stack frame bytes (even depth)",
  "mem-frame-b": "Stack frame bytes (odd depth)",
  retslot: "Saved return address",
  retbad: "Overwritten return address background",
  "retbad-fg": "Overwritten return address text",
  // ---- syntax colours (disassembly and current instruction)
  "syn-addr": "Address",
  "syn-bytes": "Instruction bytes",
  "syn-label": "Function label",
  "syn-mnemonic": "Instruction",
  "syn-flow": "Control flow (call, jz, ret)",
  "syn-stack": "Stack (push, pop)",
  "syn-compare": "Compare / test",
  "syn-reg": "Register",
  "syn-imm": "Immediate value",
  "syn-abs": "Absolute address",
  "syn-num": "Offset / number",
  "syn-rel": "Relative jump target",
  "syn-sym": "Symbol after a jump target",
  "syn-str": "String at an address",
  "syn-comment": "Code changed since it was loaded",
} as const;

export type Role = keyof typeof ROLES;
/** A theme: a colour for every role. */
export type Theme = Record<Role, string>;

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

export const isTheme = (v: unknown): v is ThemeName => typeof v === "string" && (THEMES as readonly string[]).includes(v);

/** A theme variable, for inline styles: v("bad") → "var(--mc-bad)". */
export const v = (role: Role) => `var(--mc-${role})`;
/** A syntax colour variable, for inline styles. */
export const syn = (k: string) => `var(--mc-syn-${k})`;

/**
 * Every colour rule of the site, and what replaces it. `site` is the
 * selector exactly as the site's stylesheet writes it (or "inline: …" for a
 * colour its script sets on an element); `css` is our replacement.
 * Selectors are prefixed with :root so they beat the site's rule whatever
 * order the stylesheets load in.
 */
export const SITE_RULES: { site: string; css: string }[] = [
  { site: "body", css: ":root body { background: var(--mc-page-bg); color: var(--mc-page-fg); }" },
  { site: "a", css: ":root a:not(.orange, .oorange, .ggreen) { color: var(--mc-link); }" },
  { site: "a:visited", css: ":root a:not(.orange, .oorange, .ggreen):visited { color: var(--mc-link); }" },
  { site: "h3 .highlight", css: ":root h3 .highlight { color: var(--mc-page-fg); }" },
  { site: "#tutorial", css: ":root #tutorial { color: var(--mc-page-fg); }" },
  { site: ".insn", css: ":root .insn { color: var(--mc-insn); }" },
  { site: ".insnlabel", css: ":root .insnlabel { color: var(--mc-insn-label); }" },
  { site: ".wrongcmd", css: ":root .wrongcmd { color: var(--mc-error-fg); }" },
  { site: ".gold-box", css: ":root .gold-box { border-color: var(--mc-box-gold); background: var(--mc-box-bg); }" },
  { site: ".gold-box h2", css: ":root .gold-box h2 { background-color: var(--mc-box-gold); color: var(--mc-box-head-fg); }" },
  { site: ".teal-box", css: ":root .teal-box { border-color: var(--mc-box-teal); background: var(--mc-box-bg); }" },
  { site: ".teal-box h2", css: ":root .teal-box h2 { background-color: var(--mc-box-teal); color: var(--mc-box-head-fg); }" },
  { site: "#memorybox span", css: ":root #memorybox span { border-color: var(--mc-mem-cell-border); }" },
  { site: "#memorybox div.watchline", css: ":root #memorybox div.watchline { border-bottom-color: var(--mc-watch); }" },
  { site: "#memorybox span.watchbox", css: ":root #memorybox span.watchbox { border-color: var(--mc-watch); }" },
  { site: "#memorybox span.pointedat", css: ":root #memorybox span.pointedat { border-color: var(--mc-watch); }" },
  { site: "div#io_output_box", css: ":root div#io_output_box { border-color: var(--mc-io-border); }" },
  { site: "div.myalert_inner", css: ":root div.myalert_inner { background: var(--mc-dialog-bg); color: var(--mc-dialog-fg); }" },
  { site: "textarea", css: ":root textarea { background: var(--mc-console-bg); color: var(--mc-console-fg); }" },
  {
    site: ".button:disabled,.button:disabled:hover",
    css: ":root .button:disabled, :root .button:disabled:hover { background: var(--mc-disabled-bg); color: var(--mc-disabled-fg); }",
  },
  // inputs have no colour in the site's CSS: they use the browser's white box
  { site: "input (browser default)", css: ":root .textentrywrap input, :root input#io_input_box, :root input.textentry { background: var(--mc-console-bg); color: var(--mc-console-fg); }" },
  // set by the site's script: style="color: red" on the current instruction,
  // style="background: #00a" on a breakpoint
  {
    site: 'inline: c.color="red"',
    css: '#asmbox .insn[style*="red"] { color: var(--mc-pc-fg) !important; background: var(--mc-pc-bg); box-shadow: inset 2px 0 var(--mc-pc-bar); }',
  },
  {
    site: 'inline: c.background="#00a"',
    css: '#asmbox .insn[style*="background"] { background: var(--mc-bp-bg) !important; color: var(--mc-bp-fg); box-shadow: inset 3px 0 var(--mc-bp-bar); }\n' +
      '#asmbox .insn[style*="background"][style*="red"] { color: var(--mc-pc-fg) !important; box-shadow: inset 2px 0 var(--mc-pc-bar), inset 5px 0 var(--mc-bp-bar); }',
  },
];

/**
 * Site colour rules every theme keeps as they are, with the reason. These
 * are brand-coloured buttons and bars, or parts of other pages and the
 * tutorial that sit on their own backgrounds.
 */
export const SITE_KEPT: Record<string, string> = {
  ".ggreen": "brand green text",
  ".oorange": "brand orange text",
  ".orange": "brand orange text",
  ".red": "red text class the debugger doesn't use",
  ".button.green": "brand button",
  ".button.green:hover": "brand button",
  ".button.orange": "brand button",
  ".button.orange:hover": "brand button",
  ".button.red": "brand button",
  ".button.red:hover": "brand button",
  ".button.grey": "brand button",
  ".button.grey:hover": "brand button",
  ".grey_select": "grey dropdown with its own background",
  ".grey_select:focus": "grey dropdown with its own background",
  h3: "grey headings, readable on every theme",
  h4: "grey headings, readable on every theme",
  "#header": "white top bar",
  "#nav li a": "top bar links (on the white bar)",
  ".logo": "logo on white",
  "#footer": "white footer",
  img: "transparent image text",
  "table td,table th": "tables on other pages",
  ".green_table": "tables on other pages",
  ".green_table th": "tables on other pages",
  ".grey_table": "tables on other pages",
  ".grey_table th": "tables on other pages",
  ".orange_table": "tables on other pages",
  ".orange_table th": "tables on other pages",
  ".page_header": "header rule on other pages",
  ".alert-info": "coloured alert with its own background",
  ".alert-error": "coloured alert with its own background",
  ".map_float_left_done": "map page",
  ".map_level_done_css": "map page",
  ".map_level_not_done_css": "map page",
  ".cities": "map page",
  "#cities a.citynotcomplete": "map page",
  "#cities a.citynotcomplete:visited": "map page",
  "#cities a.citycomplete": "map page",
  "#cities a.citycomplete:visited": "map page",
  "#cities a.citylacksprereqs": "map page",
  "#cities a.citylacksprereqs:visited": "map page",
  "#starthere a": "brand orange link",
  "#starthere a:visited": "brand orange link",
  "tr.highlight td": "black on white table row",
  "tr.highlight td a,tr.highlight td a:visited": "black on white table row",
  "ul.barcontainer li.ggreen": "progress bars",
  "ul.barcontainer li.oorange": "progress bars",
  "ul.barcontainer li span.col-count": "progress bars",
  ".hof_gray_italic": "grey text, readable on every theme",
  "div.debug-menu": "grey menu bar with its own background",
  "#right-menu ul li a": "teal menu buttons",
  "div#real_bg": "dimming overlay behind dialogs",
  "a.youwin_link:link": "link inside the dialog (red/orange/blue)",
  "a.youwin_link:visited": "link inside the dialog",
  "a.youwin_link:hover": "link inside the dialog",
  "a.youwin_link:active": "link inside the dialog",
  ".tipsy-inner": "black tooltips",
  ".tipsy-arrow": "black tooltips",
  ".tipsy-arrow-n": "black tooltips",
  ".tipsy-arrow-s": "black tooltips",
  ".tipsy-arrow-e": "black tooltips",
  ".tipsy-arrow-w": "black tooltips",
  ".tipsy-n .tipsy-arrow": "black tooltips",
  ".tipsy-nw .tipsy-arrow": "black tooltips",
  ".tipsy-ne .tipsy-arrow": "black tooltips",
  ".tipsy-s .tipsy-arrow": "black tooltips",
  ".tipsy-sw .tipsy-arrow": "black tooltips",
  ".tipsy-se .tipsy-arrow": "black tooltips",
  ".tipsy-e .tipsy-arrow": "black tooltips",
  ".tipsy-w .tipsy-arrow": "black tooltips",
  ".rtf--mb__c>span": "floating 'min' button",
  ".rtf--mb": "floating 'min' button",
  ".rtf--ab__c>span": "floating 'min' button",
  ".rtf--ab": "floating 'min' button",
};

const scope = (t: ThemeName) => (t === "dark" ? ":root" : `html.mcplus-theme-${t}`);

function varsCss(t: ThemeName): string {
  const p = PALETTES[t];
  return `${scope(t)} { ${Object.entries(p).map(([k, c]) => `--mc-${k}: ${c};`).join(" ")} }`;
}

/** ::highlight can't reliably read variables, so these are written per theme. */
function highlightCss(t: ThemeName): string {
  const p = PALETTES[t];
  const s = t === "dark" ? "" : `html.mcplus-theme-${t} `;
  const rule = (name: string, body: string) => `${s}::highlight(${name}) { ${body} }`;
  const synRoles = (Object.keys(p) as Role[]).filter((r) => r.startsWith("syn-"));
  return [
    ...synRoles.map((r) => rule(`mc-${r.slice(4)}`, `color: ${p[r]};`)),
    rule("mc-mem-last", `background-color: ${p["chg-last"]}; color: ${p["chg-last-fg"]};`),
    rule("mc-mem-recent", `background-color: ${p["chg-recent"]};`),
    rule("mc-frame-a", `background-color: ${p["mem-frame-a"]};`),
    rule("mc-frame-b", `background-color: ${p["mem-frame-b"]};`),
    rule("mc-retslot", `color: ${p.retslot}; text-decoration: underline 1px ${p.retslot};`),
    rule("mc-retbad", `background-color: ${p.retbad}; color: ${p["retbad-fg"]};`),
  ].join("\n");
}

/** All theme CSS: variables, highlight colours, and the site's colour rules. */
export const THEME_CSS = [...THEMES.map(varsCss), ...THEMES.map(highlightCss), ...SITE_RULES.map((r) => r.css)].join("\n");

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
