/**
 * Regression check: solving a level in the debugger shows the site's
 * "Door Unlocked" dialog. Runs a known Novosibirsk solution.
 *   bun e2e/unlock.ts            with the userscript
 *   NOSCRIPT=1 bun e2e/unlock.ts the site on its own
 */
import { chromium } from "playwright-core";
import { serveSite } from "./fixture";

const PAYLOAD = process.env.PAYLOAD ?? "83ffc8442573256e";
const server = serveSite();
const origin = `http://localhost:${server.port}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: !process.env.HEADED,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on("dialog", (d) => d.accept());
page.on("pageerror", (e) => console.log("pageerror:", String(e).slice(0, 200)));
page.on("console", (m) => m.text().startsWith("[mc+]") && console.log("  page:", m.text()));
if (!process.env.NOSCRIPT) await page.addInitScript(await Bun.file("dist/microcorruption-plus.user.js").text());
await page.goto(`${origin}/debugger/${process.env.LEVEL ?? "Novosibirsk"}`);
await page.waitForFunction(() => localStorage.getItem("cpuid"));
await page.reload();
await page.waitForSelector("#insndecoded", { timeout: 30000 });
await page.waitForTimeout(800);
const okay = page.getByText("okay", { exact: true });
if (await okay.count()) await okay.first().click();

const input = page.locator("#textentry");
await input.fill("c");
await input.press("Enter");
await page.waitForSelector("#io_input_box", { timeout: 10000 });
const hex = page.locator("#io_check_box");
if (!(await hex.isChecked())) await hex.dispatchEvent("click");
console.log("hex box checked:", await hex.isChecked());
await page.locator("#io_input_box").fill(PAYLOAD);
await page.locator("#io_input_box").press("Enter");
await page.waitForTimeout(500);
// the CPU stays paused at the input call until the next command
await input.fill("c");
await input.press("Enter");

let won = false;
for (let i = 0; i < 50 && !won; i++) {
  await page.waitForTimeout(200);
  won = (await page.locator("#youwin_outer").count()) > 0;
}
const info = await page.evaluate(() => {
  const w = window as any;
  const cpu = w.mcplus?.session?.cpu ?? localStorage.getItem("cpuid");
  const st = JSON.parse(w.msp430_state(cpu)).data;
  const pc = (document.querySelector("#r0")?.textContent ?? "").replace(/\s+/g, " ").trim();
  const io = document.querySelector("#ioresponses")?.textContent ?? "";
  return { state: st.state, pc, io: io.slice(-160) };
});
console.log(JSON.stringify(info, null, 1));
console.log(won ? "PASS Door Unlocked dialog shown" : "FAIL no Door Unlocked dialog");
await browser.close();
server.stop(true);
process.exit(won ? 0 : 1);
