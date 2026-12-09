/**
 * Browser tests against the real emulator, with the userscript injected at
 * document start (like a userscript manager).
 *
 *   bun run build && bun e2e/smoke.ts          against the local mirror (bun e2e/fixture.ts first)
 *   bun run build && bun e2e/smoke.ts --live   against microcorruption.com
 */
import { openDebugger } from "./harness";

const live = process.argv.includes("--live");
let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${ok || detail === undefined ? "" : "  " + JSON.stringify(detail)}`);
  if (!ok) failures++;
}

const d = await openDebugger({ live });
const { page } = d;
const domPc = () => page.locator("#r0").innerText();
const domCycles = () => page.locator("#stepcount").innerText();
const io = () => page.locator("#ioresponses").innerText();

// ---- recording
for (let i = 0; i < 5; i++) await d.cmd("s");
await d.cmd("break 4438");
await d.cmd("c", 1500);
const rec = await d.mc<any>(`{
  n: m.history.length,
  memOk: m.history.memoryAt(m.history.length - 1).every((b, i) => b === m.emu.memory(m.session.cpu)[i]),
  pc: m.emu.regs(m.session.cpu)[0],
}`);
check("records reset + 5 steps + continue", rec.n === 7, rec);
check("reconstructed memory matches emulator", rec.memOk);
check("stopped at breakpoint 4438", rec.pc === 0x4438, rec.pc);

// ---- UI is present
check("history panel mounted", (await page.locator(".mcplus-box").count()) === 1);
check("branch arrows drawn", (await page.locator("#asmbox svg[data-mcplus] path.br").count()) > 3);
check(
  "syntax highlights registered",
  await page.evaluate(() => (CSS as any).highlights?.has("mc-flow") && (CSS as any).highlights.get("mc-flow").size > 5),
);

// ---- rewind with the panel
await page.locator(".mcplus-controls button").first().click(); // ⏮
await page.waitForTimeout(400);
check("⏮ rewinds pc to 4400", (await domPc()).includes("4400"), await domPc());
check("⏮ resets cycle counter", (await domCycles()).includes("0"), await domCycles());
check("rewind was exact", (await page.locator(".mcplus-status").innerText()).includes("exactly"), await page.locator(".mcplus-status").innerText());

await d.cmd("fwd 3", 400);
const e3 = await d.mc<any>(`({ pc: m.history.entries[3].regs[0], steps: m.history.entries[3].meta.steps, cur: m.history.cursor })`);
check("console 'fwd 3' moves to entry 3", e3.cur === 3, e3);
check("page shows entry 3's pc", (await domPc()).includes(e3.pc.toString(16)), await domPc());
check("page shows entry 3's cycle count", (await domCycles()).endsWith(" " + e3.steps), await domCycles());

await page.locator(".textentrywrap input, .textentrywrap textarea").first().focus();
await page.keyboard.press("Alt+BracketRight");
await page.waitForTimeout(300);
check("Alt+] steps forward", (await d.mc<number>("m.history.cursor")) === 4);

await page.locator(".mcplus-row").last().click();
await page.waitForTimeout(400);
check("clicking the newest row returns to 4438", (await domPc()).includes("4438"), await domPc());

await d.cmd("back 4", 400);
await d.cmd("s", 400);
const br = await d.mc<any>(`({ n: m.history.length, atLatest: m.history.atLatest })`);
check("stepping after rewinding drops the old future", br.n === 4 && br.atLatest, br);

// ---- input + console output restore
await d.cmd("reset", 400);
await d.cmd("unbreak 4438");
await d.cmd("c", 1500);
const prompt = await io();
check("program prompts for input", /username/i.test(prompt), prompt);
await page.evaluate(() => (window as any).msp430_send_input((window as any).mcplus.session.cpu, "41414141"));
await page.waitForTimeout(200);
// close the site's input dialog if it opened, then continue
await page.keyboard.press("Escape");
await d.cmd("c", 2000);
const end = await io();
check("program finished with output", /not valid|access granted|denied/i.test(end), end);
const n = await d.mc<number>("m.history.length");
await page.locator(".mcplus-row").first().click(); // back to reset
await page.waitForTimeout(500);
check("rewinding to reset clears the I/O console", (await io()).trim() === "", await io());
await page.locator(".mcplus-row").last().click();
await page.waitForTimeout(600);
const again = await io();
check("rewinding to the end restores the I/O console", again === end, { again, end });
check("…and replay was exact", (await page.locator(".mcplus-status").innerText()).includes("exactly"));
check("history length unchanged by rewinds", (await d.mc<number>("m.history.length")) === n);

check("no page errors", d.errors.length === 0, d.errors);
await d.close();
console.log(failures ? `SMOKE FAILED (${failures})` : "SMOKE OK");
process.exit(failures ? 1 : 0);
