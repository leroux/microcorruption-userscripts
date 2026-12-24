/**
 * Downloads a copy of the microcorruption.com front end into e2e/.site/, for the
 * browser tests and for playing offline (scripts/offline.ts).
 * The copy is NCC Group's code: it is for local use only and is gitignored.
 *
 *   bun e2e/fixture.ts           download (or refresh) the copy
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const ORIGIN = "https://microcorruption.com";
export const SITE_DIR = join(import.meta.dir, ".site");

async function get(path: string): Promise<Uint8Array> {
  const res = await fetch(ORIGIN + path); // fetch handles brotli for us
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function save(path: string, body: Uint8Array) {
  const file = join(SITE_DIR, path);
  await mkdir(dirname(file), { recursive: true });
  await Bun.write(file, body);
  console.log(`  ${path} (${body.length} bytes)`);
}

/** Files the page names directly: importmap entries, src/href attributes, and the linked manual. */
function pageAssets(html: string): Set<string> {
  const paths = new Set<string>(["/public/manual.pdf"]);
  const importmap = html.match(/<script type=importmap>(.*?)<\/script>/s);
  if (importmap) for (const p of Object.values<string>(JSON.parse(importmap[1]).imports)) paths.add(p);
  for (const m of html.matchAll(/(?:src|href)=["']?(\/[^"' >]+)/g)) paths.add(m[1]);
  return paths;
}

/** Files the local copy still lacks; empty when it is complete. */
export async function missingFiles(): Promise<string[]> {
  const index = Bun.file(join(SITE_DIR, "index.html"));
  if (!(await index.exists())) return ["/index.html"];
  const missing: string[] = [];
  for (const p of pageAssets(await index.text())) if (!(await Bun.file(join(SITE_DIR, p)).exists())) missing.push(p);
  return missing;
}

/** Download (or refresh) the copy. */
export async function mirrorSite() {
  console.log(`mirroring ${ORIGIN} -> ${SITE_DIR}`);
  const index = await get("/debugger/Novosibirsk");
  await save("/index.html", index);
  const paths = pageAssets(new TextDecoder().decode(index));

  // JS/CSS can reference more hashed assets (/name.hash.ext); follow them one level deep.
  const queue = [...paths];
  for (const p of queue) {
    try {
      const body = await get(p);
      await save(p, body);
      if (/\.(js|css|webmanifest)$/.test(p)) {
        const text = new TextDecoder().decode(body);
        for (const m of text.matchAll(/["'(](\/[\w-]+\.[0-9a-f]{8}\.\w+)["')]/g)) {
          if (!paths.has(m[1])) {
            paths.add(m[1]);
            queue.push(m[1]);
          }
        }
      }
    } catch (err) {
      console.warn(`  skipped ${p}: ${(err as Error).message}`);
    }
  }
  console.log(`done: ${paths.size} files`);
}

if (import.meta.main) await mirrorSite();

/** Serve the mirrored site; unknown paths fall back to index.html (SPA routes). */
export function serveSite(port = 0) {
  return Bun.serve({
    port,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      // Don't let the real service worker cache the mirror between runs.
      if (path === "/service-worker.js") return new Response("", { headers: { "content-type": "text/javascript" } });
      const file = Bun.file(join(SITE_DIR, path));
      if (path !== "/" && (await file.exists())) return new Response(file);
      return new Response(Bun.file(join(SITE_DIR, "index.html")), { headers: { "content-type": "text/html" } });
    },
  });
}
