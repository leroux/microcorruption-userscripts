/** Shared setup for browser tests: open a debugger level with the userscript injected. */
import { chromium, firefox, type Page } from "playwright-core";
import { existsSync } from "node:fs";
import { SITE_DIR, serveSite } from "./fixture";

export interface Debugger {
  page: Page;
  errors: string[];
  /** Type a command into the debugger console. */
  cmd(c: string, wait?: number): Promise<void>;
  /** Evaluate in the page with `m` = window.mcplus. */
  mc<T>(fn: string): Promise<T>;
  close(): Promise<void>;
  /** Queue the text to type into the next prompt() dialog. */
  answer(text: string): void;
}

/** script: false opens the site without the userscript (for before/after comparisons). */
export async function openDebugger(opts: { live?: boolean; level?: string; script?: boolean } = {}): Promise<Debugger> {
  let origin = "https://microcorruption.com";
  let server: ReturnType<typeof serveSite> | undefined;
  if (!opts.live) {
    if (!existsSync(SITE_DIR)) throw new Error("No local mirror. Run `bun e2e/fixture.ts` first, or use --live.");
    server = serveSite();
    origin = `http://localhost:${server.port}`;
  }
  // BROWSER=firefox uses Playwright's Firefox build (bunx playwright-core install firefox).
  const browser =
    process.env.BROWSER === "firefox"
      ? await firefox.launch({ headless: !process.env.HEADED })
      : await chromium.launch({
          executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          headless: !process.env.HEADED,
        });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1100 } });
  // The site asks to accept its license (educational use) on first visit;
  // the repo owner has agreed to it for automated testing.
  // Prompts (our name/comment editors) take queued answers from answer().
  const answers: string[] = [];
  page.on("dialog", (d) => (d.type() === "prompt" && answers.length ? d.accept(answers.shift()) : d.accept()));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e) + (process.env.STACKS ? "\n" + (e.stack ?? "") : "")));
  page.on("console", (m) => {
    if (m.text().startsWith("[mc+]")) {
      console.log("  page:", m.text());
      if (m.type() === "error") errors.push(m.text());
    }
  });
  const withScript = opts.script !== false;
  if (withScript) {
    const script = await Bun.file("dist/microcorruption-plus.user.js").text();
    // SANDBOX=1 simulates a userscript manager that runs us in an isolated
    // world (unsafeWindow !== window), exercising the <script>-tag injection path.
    await page.addInitScript(process.env.SANDBOX ? `(function(){ var unsafeWindow = {}; ${script}\n})();` : script);
  }

  // First visit creates a cpu id asynchronously, and the debugger can render
  // before it exists ("Unrecoverable Error!", a site bug). Load once to get
  // the id, then load again the way a returning visitor would.
  await page.goto(`${origin}/debugger/${opts.level ?? "Novosibirsk"}`);
  await page.waitForFunction(() => localStorage.getItem("cpuid"), null, { timeout: 30000 });
  await page.reload();
  if (withScript) await page.waitForFunction(() => (window as any).mcplus?.history.length > 0, null, { timeout: 30000 });
  else await page.waitForSelector("#insndecoded", { timeout: 30000 });
  const okay = page.getByText("okay", { exact: true });
  if (await okay.count()) await okay.first().click();

  const input = page.locator(".textentrywrap input, .textentrywrap textarea").first();
  return {
    page,
    errors,
    async cmd(c, wait = 250) {
      await input.fill(c);
      await input.press("Enter");
      await page.waitForTimeout(wait);
    },
    mc: (fn) => page.evaluate(`(() => { const m = window.mcplus; return (${fn}); })()`),
    answer: (text) => void answers.push(text),
    async close() {
      await browser.close();
      server?.stop(true);
    },
  };
}

/**
 * Repeat the last console command (Enter on an empty line), then repeat it
 * again right after the site's poll sees the CPU stopped, before React
 * re-renders. On the unmodified site this freezes the display.
 */
export async function raceStep(page: Page) {
  await page.evaluate(() => {
    const enter = () =>
      document.getElementById("textentry")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true } as KeyboardEventInit));
    const w = window as any;
    const original = w.setInterval;
    w.setInterval = (fn: () => void, ms: number, ...rest: unknown[]) => {
      if (ms !== 100) return original(fn, ms, ...rest);
      w.setInterval = original; // only the first polling loop
      let raced = false;
      return original(() => {
        fn();
        if (!raced) enter();
        raced = true;
      }, ms);
    };
    enter();
  });
}
