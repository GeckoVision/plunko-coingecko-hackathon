import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_NATIVE_API_BASE } from "../lib/_core/api-base";
import { resolveSiteUrl } from "../lib/site";
import { copyLegal } from "../scripts/copy-legal.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(root, "site");
const read = (path: string) => readFileSync(path, "utf8");

let out: string | null = null;
afterEach(() => {
  if (out) rmSync(out, { recursive: true, force: true });
  out = null;
});

/** A stand-in for `expo export`: an output folder with the SPA's index.html. */
function fakeExport(): string {
  out = mkdtempSync(join(tmpdir(), "legal-"));
  writeFileSync(join(out, "index.html"), "<!doctype html><div id=root></div>");
  return out;
}

/** Every same-origin file a page or the stylesheet points at must ship next to it. */
function localRefs(html: string, css: string): string[] {
  const fromHtml = [...html.matchAll(/(?:href|src)="(\/[^"#?]+)"/g)].map((m) => m[1]);
  const fromCss = [...css.matchAll(/url\(["']?(\/[^"')]+)["']?\)/g)].map((m) => m[1]);
  return [...fromHtml, ...fromCss].filter((ref) => ref !== "/" && ref !== "/privacy" && ref !== "/terms");
}

describe("copy-legal: the app deployment serves /privacy and /terms", () => {
  it("puts both pages, with real text, and everything they load into the export", () => {
    const dir = fakeExport();
    copyLegal(site, dir);
    const privacy = read(join(dir, "privacy/index.html"));
    const terms = read(join(dir, "terms/index.html"));
    expect(privacy).toContain("<h1>Privacy Policy</h1>");
    expect(privacy).toContain("Plunko AI");
    expect(terms).toContain("<h1>Terms of Use</h1>");
    expect(terms).toContain("guidance, not a guarantee");
    const css = read(join(dir, "styles.css"));
    for (const ref of [...localRefs(privacy, css), ...localRefs(terms, css)]) {
      expect(existsSync(join(dir, ref)), `${ref} is missing from the export`).toBe(true);
    }
    // The SPA's own index.html is left alone.
    expect(read(join(dir, "index.html"))).toContain("id=root");
  });

  it("refuses to run before expo export, and refuses to overwrite a different file", () => {
    out = mkdtempSync(join(tmpdir(), "legal-"));
    expect(() => copyLegal(site, out as string)).toThrow(/expo export/);
    writeFileSync(join(out, "index.html"), "x");
    writeFileSync(join(out, "styles.css"), "body{}");
    expect(() => copyLegal(site, out as string)).toThrow(/different content/);
  });

  it("runs as part of export:web, which is the Vercel build", () => {
    const pkg = JSON.parse(read(join(root, "package.json"))) as { scripts: Record<string, string> };
    expect(pkg.scripts["export:web"]).toMatch(
      /^expo export -p web --output-dir web-dist && node scripts\/copy-legal\.mjs web-dist$/,
    );
    const vercel = JSON.parse(read(join(root, "vercel.json"))) as {
      buildCommand: string;
      outputDirectory: string;
      rewrites: { source: string; destination: string }[];
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    expect(vercel.buildCommand).toBe("pnpm export:web");
    expect(vercel.outputDirectory).toBe("web-dist");
    const sources = vercel.rewrites.map((r) => r.source);
    const catchAll = sources.indexOf("/(.*)");
    expect(catchAll).toBe(sources.length - 1);
    for (const page of ["privacy", "terms"]) {
      const index = sources.indexOf(`/${page}`);
      expect(index, `/${page} has no rewrite`).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(catchAll);
      expect(vercel.rewrites[index].destination).toBe(`/${page}/index.html`);
    }
    const legalHeaders = vercel.headers.find((h) => new RegExp(`^${h.source}$`).test("/privacy"));
    expect(legalHeaders?.headers.find((h) => h.key === "Content-Security-Policy")?.value).toContain(
      "script-src 'none'",
    );
    expect(new RegExp(`^${legalHeaders?.source}$`).test("/terms")).toBe(true);
    expect(new RegExp(`^${legalHeaders?.source}$`).test("/")).toBe(false);
  });

  it("finds the pages in web-dist after pnpm export:web", () => {
    const dist = join(root, "web-dist");
    if (!existsSync(join(dist, "index.html"))) return; // export not run in this checkout
    expect(read(join(dist, "privacy/index.html"))).toContain("<h1>Privacy Policy</h1>");
    expect(read(join(dist, "terms/index.html"))).toContain("<h1>Terms of Use</h1>");
  });
});

describe("policy text", () => {
  it("leaves only the placeholders the founder must fill", () => {
    const brackets = [read(join(site, "privacy/index.html")), read(join(site, "terms/index.html"))].flatMap((html) =>
      [...html.matchAll(/\[[^\]]*to be confirmed[^\]]*\]/g)].map((m) => m[0]),
    );
    // The legal entity is now LEGAL_ENTITY (shared/legal.ts), pending the founder's confirmation.
    expect(brackets).toEqual(["[liability cap amount: to be confirmed by Gecko]"]);
  });

  it("carries each page's effective date (the terms changed on 14 December 2026: the savings total)", () => {
    expect(read(join(site, "privacy/index.html"))).toContain("Effective date: 15 December 2026");
    expect(read(join(site, "terms/index.html"))).toContain("Effective date: 14 December 2026");
  });
});

describe("resolveSiteUrl", () => {
  it("defaults to the app's own deployment, so the links always render", () => {
    expect(resolveSiteUrl(undefined)).toBe(DEFAULT_NATIVE_API_BASE);
    expect(resolveSiteUrl("")).toBe(DEFAULT_NATIVE_API_BASE);
    expect(resolveSiteUrl("http://insecure.test")).toBe(DEFAULT_NATIVE_API_BASE);
  });

  it("uses a configured https site without a trailing slash", () => {
    expect(resolveSiteUrl(" https://plunko.example/ ")).toBe("https://plunko.example");
  });
});

describe("policy text, 11 Dec 2026", () => {
  const privacy = readFileSync(join(__dirname, "..", "site/privacy/index.html"), "utf8");
  it("names who sees data today: Coinbase sign-in, the fee service, the stored records and Elfa", () => {
    for (const name of ["Coinbase", "Kora", "Upstash", "Elfa"]) expect(privacy).toContain(name);
  });
  it("the app opens Privacy and Terms on www.plunko.app", () => {
    const eas = readFileSync(join(__dirname, "..", "eas.json"), "utf8");
    expect(eas).not.toContain('"EXPO_PUBLIC_SITE_URL": "https://plunkoai.vercel.app"');
    expect(eas).toContain('"EXPO_PUBLIC_SITE_URL": "https://www.plunko.app"');
  });
});
