/**
 * Screenshots for the README, taken on the Tutorial level of the local copy.
 *   bun run build && bun e2e/readme-shots.ts [outdir=docs/screenshots]
 * Also takes before.png: the same moment on the site without the userscript.
 */
import { mkdirSync } from "node:fs";
import { openDebugger, type Debugger } from "./harness";

const outDir = process.argv[2] ?? "docs/screenshots";
mkdirSync(outDir, { recursive: true });

/** Opens the Tutorial and stops partway through check_password's loop. */
async function setUp(script: boolean) {
  const d = await openDebugger({ level: "Tutorial", script });
  const { page } = d;
  // The Tutorial level opens a guided-tour dialog, sometimes a while after loading.
  const skipTour = async () => {
    const skip = page.getByText("I know what I'm doing", { exact: false });
    if (await skip.count()) {
      await skip.first().click();
      await page.waitForTimeout(300);
    }
  };
  const shot = async (name: string) => {
    await skipTour();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${outDir}/${name}.png` });
  };
  await page.setViewportSize({ width: 1720, height: 1060 });
  await page.waitForTimeout(1500);
  await skipTour();
  await d.cmd("break 4484");
  await d.cmd("c", 600);
  await page.locator("#io_input_box").fill("hunter2");
  await page.locator("#io_input_box").press("Enter");
  await page.waitForTimeout(400);
  await d.cmd("c", 600);
  for (let i = 0; i < 9; i++) await d.cmd("s", 220);
  return { d, page, skipTour, shot };
}

function done(d: Debugger) {
  if (d.errors.length) console.log("errors:", d.errors);
  return d.close();
}

{
  const { d, page, shot } = await setUp(false);
  await page.waitForTimeout(600);
  await shot("before");
  await done(d);
}

{
  const { d, page, skipTour, shot } = await setUp(true);
  const theme = (t: string) => d.mc(`m.settings.set({ theme: ${JSON.stringify(t)} })`).then(() => page.waitForTimeout(400));
  await d.cmd("comment 4488 count characters until the NUL", 300);
  await d.cmd("comment 448e compare the count with 9", 300);
  await page.waitForTimeout(600);
  await shot("debugger-dark");

  for (const [sel, name] of [
    [".mcplus-box", "history"],
    ["#memorybox", "memory"],
  ] as const) {
    await skipTour();
    const el = page.locator(sel).first();
    if (await el.count()) await el.screenshot({ path: `${outDir}/${name}.png` });
  }

  for (const t of ["light", "solarized-dark", "dracula"]) {
    await theme(t);
    await shot(`debugger-${t}`);
  }
  await theme("dark");

  await page.setViewportSize({ width: 1240, height: 1300 });
  await page.waitForTimeout(800);
  await shot("two-columns");
  await done(d);
}
console.log(`saved to ${outDir}`);
