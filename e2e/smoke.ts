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
check("history panel mounted", (await page.locator(".mcplus-history").count()) === 1);
check("call stack box mounted", (await page.locator(".mcplus-callstack").count()) === 1);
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

// ---- frames
await d.cmd("reset", 400);
await d.cmd("break 458a");
await d.cmd("c", 1500);
const frameRows = () => page.locator(".mcplus-frame .fn").allInnerTexts();
let fns = await frameRows();
check("call stack at getsn: getsn ← main (found by scanning)", fns[0] === "~getsn" && fns.includes("main"), fns);
for (let i = 0; i < 4; i++) await d.cmd("s", 200); // push r14, push r15, push #0x2, call INT
fns = await frameRows();
check("stepping into INT pushes an exact frame", fns[0] === "INT" && fns[1].replace("~", "") === "getsn", fns);
check("return slots marked in the memory dump", await page.evaluate(() => (CSS as any).highlights.get("mc-retslot")?.size > 0));
await d.cmd("unbreak 458a");
// putchar's INT call needs no input, so we can single-step through its ret
await d.cmd("reset", 400);
await d.cmd("break 4558"); // call #0x4536 <INT> inside putchar
await d.cmd("c", 1500);
await d.cmd("s", 300); // into INT: exact frame
fns = await frameRows();
check("stepping into putchar's INT call: INT ← putchar", fns[0] === "INT" && fns[1].replace("~", "") === "putchar", fns);
// clobber INT's return address the way the page's "let" command would
const slot = await d.mc<number>("m.history.current.meta.frames[0].retSlot");
await page.evaluate((a) => {
  const w = window as any;
  w.msp430_updatememory(w.mcplus.session.cpu, JSON.stringify({ data: { addr: a, val: 0x4141 } }));
}, slot);
await page.waitForTimeout(300);
check("overwritten return address flagged in call stack", (await page.locator(".mcplus-frame-ret.bad").count()) === 1, await page.locator(".mcplus-frames").innerText());
check("…and in the memory dump", await page.evaluate(() => (CSS as any).highlights.get("mc-retbad")?.size > 0));
let bad = false;
for (let i = 0; i < 20 && !bad; i++) {
  await d.cmd("s", 150);
  bad = (await page.locator(".mcplus-row .chg.bad").count()) > 0;
}
check("history flags the ret to the clobbered address", bad, await page.locator(".mcplus-row").last().innerText());
check("pc is the clobbered value", (await domPc()).includes("4141"), await domPc());
await d.cmd("unbreak 4558");

// ---- layout fits the window
const fit = await page.evaluate(() => ({
  scroll: document.documentElement.scrollHeight - window.innerHeight,
  grid: getComputedStyle(document.querySelector("#main_content > .wrap")!).display,
}));
check("3-column layout fits without page scrolling", fit.grid === "grid" && fit.scroll <= 2, fit);

// ---- names and comments
{
  await page.evaluate(() => localStorage.removeItem("mcplus.notes.Novosibirsk"));
  const row = (a: string) => page.evaluate((a) => document.querySelector(`#insn${a} pre`)?.textContent ?? "", a);
  const arrowsBefore = await page.evaluate(() => document.querySelectorAll("#asmbox > svg path.br").length);
  await d.cmd("name 2400 password");
  await d.cmd("name 45c6 my_printf");
  await d.cmd("comment 4458 load the buffer");
  check("name command renames operands", (await row("4458")).endsWith("mov\t#password, r15"), await row("4458"));
  check("renamed function shows at call sites", (await row("4444")).endsWith("call\t#my_printf"), await row("4444"));
  check(
    "comment shown on its row",
    (await page.evaluate(() => document.querySelector("#insn4458 pre")?.getAttribute("data-mcplus-comment"))) === "load the buffer",
  );
  check("branch arrows unaffected by renames", (await page.evaluate(() => document.querySelectorAll("#asmbox > svg path.br").length)) === arrowsBefore);
  // Alt+N over a stack operand names a local of that function only
  const at = await page.evaluate(() => {
    const pre = document.querySelector("#insn44b8 pre")!;
    pre.scrollIntoView({ block: "center" });
    const i = pre.textContent!.indexOf("-0x4");
    const r = document.createRange();
    r.setStart(pre.firstChild!, i + 1);
    r.setEnd(pre.firstChild!, i + 2);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.mouse.move(at.x, at.y);
  d.answer("unlock_flag");
  await page.keyboard.press("Alt+KeyN");
  await page.waitForTimeout(300);
  check("Alt+N names a stack variable", (await row("44b8")).endsWith("unlock_flag(r4)"), await row("44b8"));
  check("…only in its own function", (await row("457c")).includes("-0x4(r4)"), await row("457c"));
  await page.mouse.click(at.x, at.y, { button: "right" });
  const menu = await page.locator(".mcplus-menu button").allInnerTexts();
  check("right-click menu offers rename and comment", menu.some((t) => t.startsWith("Rename")) && menu.some((t) => t.startsWith("Comment")), menu);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.waitForSelector("#insndecoded");
  await page.waitForTimeout(800);
  check("names persist across reload", (await row("4458")).includes("#password"), await row("4458"));
  await page.evaluate(() => localStorage.removeItem("mcplus.notes.Novosibirsk"));
}

check("no page errors", d.errors.length === 0, d.errors);
await d.close();
console.log(failures ? `SMOKE FAILED (${failures})` : "SMOKE OK");
process.exit(failures ? 1 : 0);
