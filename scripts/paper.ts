/**
 * Makes PDFs of levels for solving away from the debugger:
 *   bun run paper Vladivostok            one level (or several; quote names with spaces)
 *   bun run paper --all                  every level
 * Writes print/<number>-<level>-print.pdf, tablet/<number>-<level>-tablet.pdf and msp430-reference.pdf to level-pdfs/.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { mirrorSite, missingFiles } from "../e2e/fixture";
import { serveOffline } from "./offline";
import { findLevel, levelNames, numbered, readLevel, type Level } from "./paper/level";
import { levelHtml, type Version } from "./paper/pages";
import { referenceHtml } from "./paper/reference";

export const PAPER_DIR = join(import.meta.dir, "../level-pdfs");
export const fileName = (level: Pick<Level, "number" | "name">, version: Version) => `${version}/${numbered(level).replace(/['.]/g, "").replace(/[^A-Za-z0-9]+/g, "-")}-${version}.pdf`;

/** Print HTML made of one <section> per page; throws rather than write a page with something cut off. */
async function writePdf(page: Page, html: string, file: string): Promise<number> {
  await page.setContent(html);
  const { sections, clipped } = await page.evaluate(() => {
    const clipped: string[] = [];
    const inside = (el: Element, box: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const [a, b] = [range.getBoundingClientRect(), box.getBoundingClientRect()];
      if (a.width && (a.right > b.right + 0.5 || a.bottom > b.bottom + 0.5)) clipped.push(el.textContent!.trim().slice(0, 80));
    };
    for (const line of document.querySelectorAll(".line")) inside(line, line.parentElement!);
    for (const s of document.querySelectorAll("section")) for (const el of s.querySelectorAll("table, .box")) inside(el, s);
    return { sections: document.querySelectorAll("section").length, clipped };
  });
  if (clipped.length) throw new Error(`${file}: text doesn't fit: ${clipped[0]}`);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
  await Bun.write(file, pdf);
  return sections;
}

/** Runs `use` with a browser tab on the offline site; nothing reaches the internet. */
export async function withSite<T>(use: (page: Page, origin: string) => Promise<T>): Promise<T> {
  const server = serveOffline(0);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    });
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await context.newPage();
    page.on("dialog", (d) => d.accept()); // the site's license prompt (educational use); the repo owner agreed
    await page.route((u) => u.hostname !== "localhost", (r) => r.abort());
    // The PDFs show the plain site, without Microcorruption+'s panels.
    await page.route("**/microcorruption-plus.user.js", (r) => r.fulfill({ body: "", contentType: "text/javascript" }));
    return await use(page, `http://localhost:${server.port}`);
  } finally {
    await browser?.close();
    server.stop(true);
  }
}

export async function writeLevel(out: Page, level: Level, dir = PAPER_DIR): Promise<string> {
  const counts: string[] = [];
  for (const version of ["print", "tablet"] as const) {
    const file = fileName(level, version);
    counts.push(`${file} (${await writePdf(out, levelHtml(level, version), join(dir, file))} pages)`);
  }
  return counts.join(", ");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (!args.length) {
    console.error('Usage: bun run paper <level> ["another level" ...]   or   bun run paper --all');
    process.exit(1);
  }
  if ((await missingFiles()).length) await mirrorSite();
  await mkdir(PAPER_DIR, { recursive: true });
  const ok = await withSite(async (page, origin) => {
    const names = await levelNames(page, origin);
    const wanted = args.includes("--all") ? names : args.map((a) => findLevel(a, names));
    const unknown = args.filter((_, i) => !wanted[i] && !args.includes("--all"));
    if (unknown.length) {
      console.error(`No level called ${unknown.join(", ")}. Levels: ${names.join(", ")}`);
      return false;
    }
    const out = await page.context().newPage();
    for (const name of wanted) console.log(await writeLevel(out, await readLevel(page, origin, name!, names.indexOf(name!))));
    await writePdf(out, referenceHtml(), join(PAPER_DIR, "msp430-reference.pdf"));
    console.log("msp430-reference.pdf (print once, for every level)");
    console.log(`Saved in ${PAPER_DIR}`);
    return true;
  });
  if (!ok) process.exit(1);
}
