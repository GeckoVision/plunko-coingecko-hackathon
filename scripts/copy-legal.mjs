// Copies the static Privacy and Terms pages (site/) into the web export,
// so the app's own deployment serves /privacy and /terms. site/ stays the one source; this runs after
// `expo export` (see the export:web script). vercel.json routes the two paths to these files
// before its catch-all to the app's index.html.
import { cpSync, existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** What the two pages need: the pages, their stylesheet, fonts, mascot and icons. */
export const LEGAL_ENTRIES = [
  "privacy/index.html",
  "terms/index.html",
  "styles.css",
  "fonts",
  "img",
  "favicon.png",
  "apple-touch-icon.png",
];

function sameFile(a, b) {
  return statSync(a).isFile() && statSync(b).isFile() && readFileSync(a).equals(readFileSync(b));
}

/** Refuses to replace a different file the export already wrote: two owners of one path is a bug. */
function guardCollision(from, to) {
  if (!existsSync(to)) return;
  if (statSync(from).isDirectory()) {
    if (!statSync(to).isDirectory()) throw new Error(`copy-legal: ${to} exists and is not a directory.`);
    return;
  }
  if (!sameFile(from, to)) throw new Error(`copy-legal: ${to} already exists in the export with different content.`);
}

export function copyLegal(siteDir, outDir) {
  if (!existsSync(join(outDir, "index.html"))) {
    throw new Error(`copy-legal: ${outDir} has no index.html; run expo export first.`);
  }
  for (const entry of LEGAL_ENTRIES) {
    const from = join(siteDir, entry);
    const to = join(outDir, entry);
    if (!existsSync(from)) throw new Error(`copy-legal: ${from} is missing.`);
    guardCollision(from, to);
    cpSync(from, to, { recursive: true });
  }
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = resolve(process.argv[2] ?? "web-dist");
  copyLegal(join(here, "..", "site"), outDir);
  console.log(`copy-legal: Privacy and Terms copied into ${outDir}`);
}
