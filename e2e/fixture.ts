/**
 * Downloads a copy of the microcorruption.com front end into e2e/.site/ so the
 * smoke test can run against a fixed, local version of the site.
 * The copy is NCC Group's code: it is for local testing only and is gitignored.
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

if (import.meta.main) {
  console.log(`mirroring ${ORIGIN} -> ${SITE_DIR}`);
  const index = await get("/debugger/Novosibirsk");
  await save("/index.html", index);
  const html = new TextDecoder().decode(index);

  // Assets referenced from the page: importmap entries plus src/href attributes.
  const paths = new Set<string>();
  const importmap = html.match(/<script type=importmap>(.*?)<\/script>/s);
  if (importmap) for (const p of Object.values<string>(JSON.parse(importmap[1]).imports)) paths.add(p);
  for (const m of html.matchAll(/(?:src|href)=["']?(\/[^"' >]+)/g)) paths.add(m[1]);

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
