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
    define: { __VERSION__: JSON.stringify(pkg.version) },
    banner: header,
  });
  if (!res.success) {
    for (const log of res.logs) console.error(log);
    return false;
  }
  // The script must run in the page's own JS world to wrap window.msp430_*.
  // With @grant none, Tampermonkey/Violentmonkey usually do that; if a
  // manager runs us in an isolated sandbox instead (some Firefox setups),
  // inject the code into the page with a <script> tag (the site's CSP allows it).
  const stamp = args.has("--watch") ? `dev build ${new Date().toLocaleTimeString()}` : "";
  const bundle = (await res.outputs[0].text()).replace(/^\/\/ ==UserScript==[\s\S]*?==\/UserScript==\n/, "");
  const wrapped = `${header}(function () {
  function main() {
    // Two installed copies (say, one from GitHub and one from the dev server)
    // would hook the emulator twice and fight; the first one to run wins.
    if (window.__mcplusLoaded) {
      console.warn("[mc+] another copy (" + window.__mcplusLoaded + ") is already running; this one (${pkg.version}" + (${JSON.stringify(stamp)} ? ", " + ${JSON.stringify(stamp)} : "") + ") is disabled. Keep only one Microcorruption+ enabled in your userscript manager.");
      return;
    }
    window.__mcplusLoaded = "${pkg.version}" + (${JSON.stringify(stamp)} ? ", " + ${JSON.stringify(stamp)} : "");
${bundle}
  }
  var sandboxed =
    (typeof unsafeWindow !== "undefined" && unsafeWindow !== window) ||
    typeof window.wrappedJSObject !== "undefined";
  if (!sandboxed) return main();
  function inject() {
    var s = document.createElement("script");
    s.textContent = "(" + main.toString() + ")();";
    (document.head || document.documentElement).appendChild(s);
    s.remove();
  }
  // At document-start there may be no root element yet to attach to.
  if (document.documentElement) inject();
  else
    new MutationObserver(function (_, o) {
      if (document.documentElement) {
        o.disconnect();
        inject();
      }
    }).observe(document, { childList: true });
})();
`;
  await Bun.write(`dist/${OUT}`, wrapped);
  console.log(`built dist/${OUT} in ${(performance.now() - t).toFixed(0)}ms`);
  return true;
}

const ok = await build();

if (args.has("--watch")) {
  let timer: Timer | undefined;
  watch("src", { recursive: true }, () => {
    clearTimeout(timer);
    // a broken build (say, a half-written import) is logged; keep watching
    timer = setTimeout(() => build().catch((e) => console.error(String(e))), 50);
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
