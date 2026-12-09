/**
 * Dev helper: screenshots of each debugger pane with the userscript running
 * (local mirror). bun run build && bun e2e/shots.ts [outdir]
 * CMDS="s;s;c" sets console commands to run first; BROWSER=firefox to use Firefox.
 */
import { mkdirSync } from "node:fs";
import { openDebugger } from "./harness";

const outDir = process.argv[2] ?? "/tmp/mcplus-shots";
mkdirSync(outDir, { recursive: true });
const d = await openDebugger({ level: process.env.LEVEL });
for (const c of (process.env.CMDS ?? "s;s;s;s;s;s;s;s;s;s;s;s").split(";").filter(Boolean)) {
  if (c === "wait") await d.page.waitForTimeout(1000);
  else await d.cmd(c, 200);
}
await d.page.waitForTimeout(600);
await d.page.screenshot({ path: `${outDir}/full.png` });
for (const [name, sel] of [
  ["asm", "#asmboxwrap"],
  ["regs", ".gold-box.smaller"],
  ["cur", ".gold-box.smaller2"],
  ["mem", "#memorybox"],
  ["panel", ".mcplus-box"],
  ["io", "#ioresponses"],
]) {
  const el = d.page.locator(sel).first();
  if (await el.count()) await el.screenshot({ path: `${outDir}/${name}.png` }).catch((e) => console.log(name, String(e).slice(0, 100)));
}
if (d.errors.length) console.log("errors:", d.errors);
await d.close();
console.log(`saved to ${outDir}`);
