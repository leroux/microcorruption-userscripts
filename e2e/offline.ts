/**
 * Browser test for the offline site: a first-time visitor with no internet can
 * debug a level, solve it, and open the manual. All other hosts are blocked.
 *   bun run e2e:offline
 */
import { chromium } from "playwright-core";
import { serveOffline } from "../scripts/offline";

const server = serveOffline(0);
const origin = `http://localhost:${server.port}`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: !process.env.HEADED,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.route((u) => u.hostname !== "localhost", (r) => r.abort());
page.on("dialog", (d) => d.accept()); // the site's license prompt, as in harness.ts

let failed = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
};
const appears = (selector: string) =>
  page.waitForSelector(selector, { timeout: 15000 }).then(
    () => true,
    () => false,
  );

await page.goto(`${origin}/debugger/Vladivostok`);
check("first visit opens the debugger without a reload", await appears("#insndecoded"));
check("Microcorruption+ is running", await page.evaluate(() => (window as any).mcplus?.history.length > 0));

const manual = await fetch(`${origin}/public/manual.pdf`);
check("the manual is a PDF", (await manual.text()).startsWith("%PDF"));

// Solve Novosibirsk (known solution, as in unlock.ts) on the real lock page.
await page.goto(`${origin}/solver/Novosibirsk`);
const cpuPage = await appears("#io_input_box");
if (cpuPage) {
  const hex = page.locator("#io_check_box");
  if (!(await hex.isChecked())) await hex.dispatchEvent("click");
  await page.locator("#io_input_box").fill("83ffc8442573256e");
  await page.locator("#io_input_box").press("Enter");
}
check("solving a level offline shows Door Unlocked", cpuPage && (await appears("#youwin_outer")));
await page.reload();
check("the solve is saved in the browser", await page.evaluate(() => (localStorage.solutions ?? "").includes("level_id")));

await browser.close();
server.stop(true);
process.exit(failed ? 1 : 0);
