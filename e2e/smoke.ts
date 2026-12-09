/**
 * Smoke test against the live site: injects the built userscript at document
 * start (like a userscript manager), drives the debugger's command box, and
 * checks that history is recorded.  Run: bun run build && bun e2e/smoke.ts
 */
import { chromium } from "playwright-core";

const script = await Bun.file("dist/microcorruption-plus.user.js").text();
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const page = await browser.newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.text().startsWith("[mc+]") && console.log("  page:", m.text()));
await page.addInitScript(script);
await page.goto("https://microcorruption.com/debugger/Novosibirsk");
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
  return {
    length: h.length,
    lines: h.entries.map(m.describe),
    memAt0Matches: h.memoryAt(h.length - 1).every((b: number, i: number) => b === m.emu.memory(m.recorder.cpu)[i]),
    badge: document.getElementById("mcplus-badge")?.textContent,
    pcShown: document.querySelector("#r00, #pc")?.textContent ?? null,
  };
});
console.log(r.lines.join("\n"));
console.log({ length: r.length, memMatches: r.memAt0Matches, badge: r.badge, errors });
await browser.close();
const ok = r.length >= 6 && r.memAt0Matches && errors.length === 0;
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
