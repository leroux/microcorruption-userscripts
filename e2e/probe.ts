/**
 * Dev helper: open the debugger on the local mirror and evaluate a JS
 * expression file in the page.  bun e2e/probe.ts path/to/snippet.js
 * The snippet is the body of an async function; its return value is printed.
 */
import { chromium } from "playwright-core";
import { serveSite } from "./fixture";

const server = serveSite();
const origin = `http://localhost:${server.port}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on("dialog", (d) => d.accept());
page.on("pageerror", (e) => console.log("pageerror:", String(e)));
page.on("console", (m) => m.text().startsWith("[mc+]") && console.log("page:", m.text()));
if (!process.env.NOSCRIPT) await page.addInitScript(await Bun.file("dist/microcorruption-plus.user.js").text());
await page.goto(`${origin}/debugger/${process.env.LEVEL ?? "Novosibirsk"}`);
await page.waitForFunction(() => localStorage.getItem("cpuid"));
await page.reload();
await page.waitForSelector("#insndecoded", { timeout: 30000 });
await page.waitForTimeout(300);
const body = await Bun.file(process.argv[2]).text();
const result = await page.evaluate(`(async () => { ${body} })()`);
console.log(typeof result === "string" ? result : JSON.stringify(result, null, 1));
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
await browser.close();
server.stop(true);
