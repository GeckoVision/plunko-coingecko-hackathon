// The public landing page (www.plunko.app): pt-BR at /, English at /en, Spanish at /es.
// Founder, 12 Dec 2026: three sections, non-technical hero, no scripts, no third-party assets,
// no local payment partner promised, the fee written as the number the app charges today.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PLUNKO_EARNINGS_FEE_PCT } from "../shared/earnings-fee";
import { VOICE_BANNED } from "./helpers/copy-rules";

const site = join(__dirname, "..", "site");
const read = (file: string) => readFileSync(join(site, file), "utf8");

const PAGES = [
  { file: "index.html", lang: "pt-BR", h1: "Seus dólares, nas suas mãos. <span class=\"accent\">Rendendo.</span>" },
  { file: "en/index.html", lang: "en", h1: "Your dollars, in your hands. <span class=\"accent\">Earning.</span>" },
  { file: "es/index.html", lang: "es", h1: "Tus dólares, en tus manos. <span class=\"accent\">Rindiendo.</span>" },
] as const;

/** Visible text: no comments, no tags, no attribute values. */
const visible = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head>[\s\S]*?<\/head>/, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

/** The hero section's visible text only. */
const hero = (html: string) => visible(html.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0] ?? "");

describe("landing pages", () => {
  for (const page of PAGES) {
    describe(page.file, () => {
      const html = read(page.file);

      it("declares its language, one h1, and the three sections", () => {
        expect(html).toContain(`<html lang="${page.lang}">`);
        expect(html.match(/<h1\b/g)).toHaveLength(1);
        expect(html).toContain(page.h1);
        expect(html.match(/<section\b/g)).toHaveLength(3);
        expect(html.match(/<details>/g)?.length).toBeGreaterThanOrEqual(5);
        expect(html.match(/<details>/g)?.length).toBeLessThanOrEqual(7);
      });

      it("loads one script, Vercel Web Analytics from our own origin, and no third-party asset", () => {
        // The only script: Vercel's page-view counter, served by our host under /_vercel (no
        // cookies). Nothing inline, nothing from another origin.
        const scripts = [...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map((m) => m[0]);
        expect(scripts).toEqual(['<script defer src="/_vercel/insights/script.js"></script>']);
        expect(html).not.toMatch(/\son[a-z]+=/i);
        expect(html).not.toMatch(/\sstyle=/i);
        expect(html).not.toMatch(/(src|srcset)="https?:/);
        expect(html).not.toMatch(/<link[^>]+rel="(stylesheet|preload|icon)"[^>]+href="https?:/);
        for (const ref of html.matchAll(/(?:src|srcset)="(\/[^"]+)"|<link[^>]+rel="(?:stylesheet|preload|icon|apple-touch-icon)"[^>]+href="(\/[^"]+)"/g)) {
          const path = ref[1] ?? ref[2];
          if (path.startsWith("/_vercel/")) continue; // served by Vercel at the edge, not a file
          expect(existsSync(join(site, path)), `${path} is missing`).toBe(true);
        }
      });

      it("sends Get started to the web app and keeps the dApp Store link", () => {
        expect(html).toMatch(/<a class="button" href="https:\/\/plunkoai\.vercel\.app">/);
        expect(html).toContain("solanadappstore://details?id=app.plunko");
      });

      it("links the three languages, marking this one", () => {
        for (const href of ["/", "/en", "/es"]) expect(html).toContain(`<a href="${href}" `);
        expect(html).toMatch(new RegExp(`hreflang="${page.lang}" aria-label="[^"]+" aria-current="page"`));
        for (const alt of ['hreflang="pt-BR" href="https://www.plunko.app/"', 'hreflang="en" href="https://www.plunko.app/en"', 'hreflang="es" href="https://www.plunko.app/es"']) {
          expect(html).toContain(alt);
        }
      });

      it("has title, description and an OG image that ships with the site", () => {
        expect(html).toMatch(/<title>Plunko: [^<]+<\/title>/);
        expect(html).toMatch(/<meta name="description" content="[^"]{50,170}" \/>/);
        const og = html.match(/<meta property="og:image" content="https:\/\/www\.plunko\.app(\/[^"]+)"/)?.[1];
        expect(og).toBeDefined();
        expect(existsSync(join(site, og as string))).toBe(true);
      });

      it("keeps the hero plain: no crypto words", () => {
        expect(hero(html)).not.toMatch(/crypto|cripto|blockchain|defi|wallet|carteira|billetera|USDC|Solana/i);
      });

      it("keeps the copy rules and pins no number but the fee and the 90-day window", () => {
        const text = visible(html);
        for (const rule of VOICE_BANNED) expect(text, String(rule)).not.toMatch(rule);
        expect(text).not.toMatch(/—/);
        // The only percentages: Plunko's earnings fee and the fee example's dated
        // 90-day rate, which the page footnotes as past, changing daily and not a promise.
        const allowed = [String(PLUNKO_EARNINGS_FEE_PCT), "4,6", "4.6"];
        const percents = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s?%/g)].map((m) => m[1]);
        for (const pct of percents) expect(allowed, pct).toContain(pct);
        expect(percents).toContain(String(PLUNKO_EARNINGS_FEE_PCT));
      });

      it("credits CoinGecko and links Privacy and Terms", () => {
        expect(html).toContain('<a href="https://www.coingecko.com">CoinGecko</a>');
        expect(html).toContain('href="/privacy"');
        expect(html).toContain('href="/terms"');
      });
    });
  }

  it("names no local payment partner on any page", () => {
    for (const file of ["index.html", "en/index.html", "es/index.html"]) expect(visible(read(file)), file).not.toMatch(/\bPix\b/);
  });
});

describe("the hackathon line and the language redirect", () => {
  it("names Long Tail and CoinGecko near the top, outside the crypto-word rule", () => {
    const lines: Record<string, RegExp> = {
      "index.html": /Feito para o Long Tail com a API da <a href="https:\/\/www\.coingecko\.com">CoinGecko<\/a>/,
      "en/index.html": /Built for Long Tail with the <a href="https:\/\/www\.coingecko\.com">CoinGecko<\/a> API/,
      "es/index.html": /Hecho para Long Tail con la API de <a href="https:\/\/www\.coingecko\.com">CoinGecko<\/a>/,
    };
    for (const [file, line] of Object.entries(lines)) expect(read(file)).toMatch(line);
  });

  // Emulates Vercel's has/missing header matching for the one "/" redirect (a header that is
  // absent never matches `has`; every `missing` entry must fail to match).
  type Cond = { type: string; key: string; value?: { re: string } };
  type Redirect = { source: string; destination: string; permanent: boolean; has?: Cond[]; missing?: Cond[] };
  const config = JSON.parse(read("vercel.json")) as { redirects: Redirect[] };
  const root = config.redirects.find((r) => r.source === "/");
  const matches = (cond: Cond, headers: Record<string, string>) => {
    const value = headers[cond.key];
    if (value === undefined) return false;
    return cond.value ? new RegExp(cond.value.re).test(value) : true;
  };
  const target = (headers: Record<string, string>) =>
    root && (root.has ?? []).every((c) => matches(c, headers)) && !(root.missing ?? []).some((c) => matches(c, headers)) ? root.destination : null;
  const chrome = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";

  it("sends an English (or other) browser at / to /en, temporarily", () => {
    expect(root?.permanent).toBe(false);
    expect(target({ "accept-language": "en-US,en;q=0.9", "user-agent": chrome })).toBe("/en");
    expect(target({ "accept-language": "en-US,en;q=0.9,pt;q=0.8", "user-agent": chrome })).toBe("/en");
    expect(target({ "accept-language": "fr-FR", "user-agent": chrome })).toBe("/en");
  });

  it("keeps pt-BR at / for Portuguese and Spanish browsers, crawlers, no header, and the language switch", () => {
    expect(target({ "accept-language": "pt-BR,pt;q=0.9,en;q=0.8", "user-agent": chrome })).toBeNull();
    expect(target({ "accept-language": "pt", "user-agent": chrome })).toBeNull();
    expect(target({ "accept-language": "es-AR,es;q=0.9", "user-agent": chrome })).toBeNull();
    expect(target({ "user-agent": chrome })).toBeNull();
    expect(target({ "accept-language": "en-US", "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" })).toBeNull();
    expect(target({ "accept-language": "en-US", "user-agent": "Mozilla/5.0 (compatible; bingbot/2.0)" })).toBeNull();
    expect(target({ "accept-language": "en-US", "user-agent": chrome, referer: "https://www.plunko.app/en" })).toBeNull();
  });
});
