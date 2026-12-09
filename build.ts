/**
 * Builds dist/microcorruption-plus.user.js.
 *   bun run build.ts            one-off build
 *   bun run build.ts --watch    rebuild on change
 *   bun run build.ts --serve    also serve dist/ on http://localhost:8787
 *                               (open the .user.js URL to install/update)
 */
import { watch } from "node:fs";
import pkg from "./package.json";

const OUT = "microcorruption-plus.user.js";
const PORT = 8787;
const args = new Set(process.argv.slice(2));
const serve = args.has("--serve");

const header = `// ==UserScript==
// @name         Microcorruption+
// @namespace    https://github.com/leroux/microcorruption-userscripts
// @version      ${pkg.version}
// @description  Debugger upgrades for microcorruption.com: execution history / time travel, change highlighting, and more.
// @match        https://microcorruption.com/*
// @run-at       document-start
// @grant        none
// @inject-into  page
// @downloadURL  https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/${OUT}
// @updateURL    https://raw.githubusercontent.com/leroux/microcorruption-userscripts/main/dist/${OUT}
// ==/UserScript==
`;

async function build() {
  const t = performance.now();
  const res = await Bun.build({
    entrypoints: ["src/main.ts"],
    target: "browser",
    format: "iife",
    minify: false,
    banner: header,
  });
  if (!res.success) {
    for (const log of res.logs) console.error(log);
    return false;
  }
  await Bun.write(`dist/${OUT}`, await res.outputs[0].text());
  console.log(`built dist/${OUT} in ${(performance.now() - t).toFixed(0)}ms`);
  return true;
}

const ok = await build();

if (args.has("--watch")) {
  let timer: Timer | undefined;
  watch("src", { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(build, 50);
  });
  console.log("watching src/ ...");
} else if (!ok) {
  process.exit(1);
}

if (serve) {
  Bun.serve({
    port: PORT,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === `/${OUT}`) return new Response(Bun.file(`dist/${OUT}`), { headers: { "content-type": "text/javascript" } });
      return new Response(`Install: http://localhost:${PORT}/${OUT}`);
    },
  });
  console.log(`serving http://localhost:${PORT}/${OUT}`);
}
