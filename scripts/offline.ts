/**
 * Play Microcorruption without internet, with Microcorruption+ built in:
 *   bun run offline              start it and open the browser
 *   bun run offline --no-open    start it only
 * The first run downloads a copy of the site (about 6 MB) into e2e/.site;
 * later runs need no connection.
 */
import { join } from "node:path";
import { mirrorSite, missingFiles, SITE_DIR } from "../e2e/fixture";

// Fixed, because the browser keeps progress and comments per address, port included.
const PORT = 4400;
const SCRIPT = "/microcorruption-plus.user.js";
const SCRIPT_FILE = join(import.meta.dir, "../dist", SCRIPT);

// On a first visit the site asks its server for a CPU id, and the debugger fails
// if it renders before the answer. Create the id up front, in the format the site
// itself falls back to when it can't reach the server.
const CPU_ID = `if (!localStorage.getItem("cpuid"))
  localStorage.setItem("cpuid", "msp." + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))));`;

export function serveOffline(port = PORT) {
  return Bun.serve({
    port,
    hostname: "127.0.0.1", // this computer only ("localhost" would let a second copy start on IPv6)
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === SCRIPT) return new Response(Bun.file(SCRIPT_FILE));
      // The site's own service worker would keep serving old copies of the page.
      if (path === "/service-worker.js") return new Response("", { headers: { "content-type": "text/javascript" } });
      const file = Bun.file(join(SITE_DIR, path));
      if (path !== "/" && path !== "/index.html" && (await file.exists())) return new Response(file);
      // Any other path is one of the site's pages, all drawn by index.html.
      const html = await Bun.file(join(SITE_DIR, "index.html")).text();
      const page = html.replace("<html lang=en>", (tag) => `${tag}<script>${CPU_ID}</script><script src=${SCRIPT}></script>`);
      return new Response(page, { headers: { "content-type": "text/html" } });
    },
  });
}

if (import.meta.main) {
  if ((await missingFiles()).length) {
    try {
      await mirrorSite();
    } catch (err) {
      console.error(`Could not download the site: ${(err as Error).message}`);
    }
    const missing = await missingFiles();
    if (missing.length) {
      console.error(`The local copy is incomplete (missing ${missing.join(", ")}). Connect to the internet and run this again.`);
      process.exit(1);
    }
  }

  const url = `http://localhost:${PORT}/map`;
  try {
    serveOffline();
    console.log(`Microcorruption is running at ${url} (Ctrl+C to stop)`);
  } catch (err) {
    if ((err as { code?: string }).code !== "EADDRINUSE") throw err;
    const page = await fetch(url).then((r) => r.text(), () => "");
    if (!page.includes("<title>Microcorruption</title>")) {
      console.error(`Another program is using port ${PORT}. Stop it and run this again.`);
      process.exit(1);
    }
    console.log(`Microcorruption is already running at ${url}`);
  }
  if (!process.argv.includes("--no-open")) {
    const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
    try {
      Bun.spawn([opener, url]);
    } catch {
      console.log("Open that address in your browser.");
    }
  }
}
