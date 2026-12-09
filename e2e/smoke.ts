/**
 * Smoke test: injects the built userscript at document start (like a
 * userscript manager), drives the debugger's command box, and checks that
 * history is recorded and consistent with the emulator.
 *
 *   bun run build && bun e2e/smoke.ts          against the local mirror (bun e2e/fixture.ts first)
 *   bun run build && bun e2e/smoke.ts --live   against microcorruption.com
 */
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { SITE_DIR, serveSite } from "./fixture";

const live = process.argv.includes("--live");
let origin = "https://microcorruption.com";
let server: ReturnType<typeof serveSite> | undefined;
if (!live) {
  if (!existsSync(SITE_DIR)) {
    console.error("No local mirror. Run `bun e2e/fixture.ts` first, or pass --live.");
    process.exit(2);
  }
  server = serveSite();
  origin = `http://localhost:${server.port}`;
}

const script = await Bun.file("dist/microcorruption-plus.user.js").text();
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: !process.env.HEADED,
});
const page = await browser.newPage();
// The site asks to accept its license (educational use) on first visit;
// the repo owner has agreed to it for automated testing.
page.on("dialog", (d) => d.accept());
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.text().startsWith("[mc+]") && console.log("  page:", m.text()));
await page.addInitScript(script);

// First visit creates a cpu id asynchronously, and the debugger can render
// before it exists ("Unrecoverable Error!", a site bug). Load once to get the
// id, then load again the way a returning visitor would.
await page.goto(`${origin}/debugger/Novosibirsk`);
await page.waitForFunction(() => localStorage.getItem("cpuid"), null, { timeout: 30000 });
await page.reload();
await page.waitForFunction(() => (window as any).mcplus?.history.length > 0, null, { timeout: 30000 });

const input = page.locator(".textentrywrap input, .textentrywrap textarea").first();
async function cmd(c: string) {
  await input.fill(c);
  await input.press("Enter");
  await page.waitForTimeout(300);
}
for (let i = 0; i < 5; i++) await cmd("s");
await cmd("break 4438");
await cmd("c");
await page.waitForTimeout(1500);

const r = await page.evaluate(() => {
  const m = (window as any).mcplus;
  const h = m.history;
  const now = m.emu.memory(m.recorder.cpu);
  const regsNow = m.emu.regs(m.recorder.cpu);
  return {
    length: h.length,
    lines: h.entries.map(m.describe),
    memMatches: h.memoryAt(h.length - 1).every((b: number, i: number) => b === now[i]),
    regsMatch: h.regsAt(h.length - 1).every((v: number, i: number) => v === regsNow[i]),
    firstPc: h.regsAt(0)[0],
    lastPc: regsNow[0],
    badge: document.getElementById("mcplus-badge")?.textContent,
  };
});
console.log(r.lines.join("\n"));
console.log({ ...r, lines: undefined, errors });
await browser.close();
server?.stop(true);

const ok =
  r.length === 7 && r.memMatches && r.regsMatch && r.firstPc === 0x4400 && r.lastPc === 0x4438 && errors.length === 0;
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
