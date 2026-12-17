/**
 * Browser tests against the real emulator, with the userscript injected at
 * document start (like a userscript manager).
 *
 *   bun run build && bun e2e/smoke.ts          against the local mirror (bun e2e/fixture.ts first)
 *   bun run build && bun e2e/smoke.ts --live   against microcorruption.com
 */
import { openDebugger, raceStep } from "./harness";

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

// ---- a step that lands between the site's last poll and React's re-render
await d.cmd("reset", 400);
await d.cmd("s", 400);
await raceStep(page);
await page.waitForTimeout(1000);
const raced = await d.mc<any>(`({ pc: m.emu.regs(m.session.cpu)[0], n: m.history.length })`);
check("both racing steps ran", raced.n === 4, raced);
check("the page still shows the CPU's pc after racing steps", (await domPc()).includes(raced.pc.toString(16)), { raced, dom: await domPc() });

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
check("frame brackets drawn beside the memory dump", (await page.locator(".mcplus-bracket").count()) >= 2, await page.locator(".mcplus-bracket-label").allInnerTexts());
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
check("fitted layout needs no page scrolling", fit.grid === "grid" && fit.scroll <= 2, fit);

// ---- comments
{
  await page.evaluate(() => localStorage.removeItem("mcplus.notes.Novosibirsk"));
  const comment = (a: string) => page.evaluate((a) => document.querySelector(`#insn${a} pre`)?.getAttribute("data-mcplus-comment"), a);
  await d.cmd("comment 4458 load the buffer");
  check("comment command shows on its row", (await comment("4458")) === "load the buffer");
  const at = await page.evaluate(() => {
    const row = document.querySelector("#insn44b8")!;
    row.scrollIntoView({ block: "center" });
    const b = row.getBoundingClientRect();
    return { x: b.x + 120, y: b.y + b.height / 2 };
  });
  await page.mouse.move(at.x, at.y);
  d.answer("clear the flag");
  await page.keyboard.press("Alt+Semicolon");
  await page.waitForTimeout(300);
  check("Alt+; comments the hovered instruction", (await comment("44b8")) === "clear the flag");
  await page.mouse.click(at.x, at.y, { button: "right" });
  const menu = await page.locator(".mcplus-menu button").allInnerTexts();
  check("right-click menu offers edit/remove comment", menu.some((t) => t.startsWith("Edit comment")) && menu.includes("Remove comment"), menu);
  await page.keyboard.press("Escape");
  await page.reload();
  await page.waitForSelector("#insndecoded");
  await page.waitForTimeout(800);
  check("comments persist across reload", (await comment("4458")) === "load the buffer");
  const okay = page.getByText("okay", { exact: true });
  if (await okay.count()) await okay.first().click(); // the manual reopens after a reload
  await page.evaluate(() => localStorage.removeItem("mcplus.notes.Novosibirsk"));
}

// ---- colour keys
{
  check("every box header has a colour key", (await page.locator(".mcplus-key").count()) === 6, await page.locator(".mcplus-key").count());
  await page.locator('.mcplus-key-btn[aria-label="Disassembly colour key"]').click();
  const pop = await page.locator(".mcplus-pop").innerText();
  check("disassembly key explains arrows, pc and breakpoints", /loop/.test(pop) && /Current instruction/.test(pop) && /Breakpoint/.test(pop), pop);
  await page.keyboard.press("Escape");
  check("Escape closes the key", (await page.locator(".mcplus-pop").count()) === 0);
}

// ---- settings window
{
  const hl = (n: string) => page.evaluate((n) => (CSS as any).highlights.get(n)?.size ?? 0, n);
  await page.locator("#nav .mcplus-nav-settings").click();
  check("settings window opens from the top bar", (await page.locator(".mcplus-settings").count()) === 1);
  const box = (label: string) => page.locator(".mcplus-check", { hasText: label }).locator("input");
  await box("Syntax highlighting").uncheck();
  await box("Branch arrows").uncheck();
  await page.waitForTimeout(300);
  check("keys drop switched-off features", !(await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('.mcplus-key-btn[aria-label="Disassembly colour key"]')!;
    b.dispatchEvent(new MouseEvent("mouseenter"));
    const t = document.querySelector(".mcplus-pop")?.textContent ?? "";
    b.dispatchEvent(new MouseEvent("mouseleave"));
    return /loop/.test(t);
  })));
  check("switching off syntax + arrows removes them", (await hl("mc-mnemonic")) === 0 && (await page.locator("#asmbox > svg").count()) === 0);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkBg = await bg();
  await page.locator(".mcplus-check", { hasText: "Solarized Light" }).locator("input").check();
  await page.waitForTimeout(200);
  check("Solarized Light recolours the page", (await bg()) === "rgb(253, 246, 227)", await bg());
  await page.locator(".mcplus-check", { hasText: "Dracula" }).locator("input").check();
  await page.waitForTimeout(200);
  check("Dracula recolours the page", (await bg()) === "rgb(40, 42, 54)", await bg());
  await page.evaluate(() => (window as any).mcplus.settings.set({ theme: "light" }));
  await d.cmd("break 4438", 400);
  const bpBg = await page.evaluate(() => getComputedStyle(document.getElementById("insn4438")!).backgroundColor);
  check("Light replaces the site's dark-blue breakpoint row", bpBg === "rgb(214, 228, 255)", bpBg);
  await page.evaluate(() => localStorage.setItem("mcplus.notes.Test", JSON.stringify({ comments: { "4400": "x" } })));
  await page.locator(".mcplus-settings button", { hasText: "Clear all Microcorruption+ data" }).click();
  await page.waitForTimeout(400);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  check(
    "clear all removes only this script's data",
    !keys.some((k) => k.startsWith("mcplus.") && k !== "mcplus.layout") && keys.includes("cpuid"),
    keys,
  );
  check("…and restores the dark theme", (await bg()) === darkBg, await bg());
  check("…and turns features back on", (await hl("mc-mnemonic")) > 0 && (await page.locator("#asmbox > svg").count()) === 1);
  await page.keyboard.press("Escape");
  check("Escape closes it", (await page.locator(".mcplus-settings").count()) === 0);
}

// ---- layout uses the most columns that fit all the text
{
  const layout = () =>
    page.evaluate(() => ({
      label: document.querySelector(".mcplus-layout-toggle")?.textContent ?? "",
      asm: document.getElementById("asmboxwrap")!.getBoundingClientRect(),
      mem: document.querySelector(".gold-box:has(#memorybox)")!.getBoundingClientRect(),
      cut: [...document.querySelectorAll("#asmbox, #memorybox, #registers, #memorywatch, .replresponsesouter")]
        .filter((e) => e.scrollWidth > e.clientWidth)
        .map((e) => e.id || e.className),
    }));
  const size = page.viewportSize()!;
  const at = async (width: number) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(300);
    return layout();
  };
  let l = await at(1750);
  check("1750px: 3 columns, no text cut off", l.label.includes("3 col") && l.cut.length === 0, l);
  l = await at(1400);
  check("1400px: 2 columns, memory beside the disassembly, no text cut off", l.label.includes("2 col") && l.mem.left > l.asm.right && l.cut.length === 0, l);
  l = await at(960);
  check("960px: 1 column, memory below a fixed-height disassembly", l.label.includes("1 col") && l.mem.top > l.asm.bottom && l.asm.height < 700, l);
  await page.setViewportSize(size);
  await page.waitForTimeout(300);
}

check("no page errors", d.errors.length === 0, d.errors);
await d.close();
console.log(failures ? `SMOKE FAILED (${failures})` : "SMOKE OK");
process.exit(failures ? 1 : 0);
