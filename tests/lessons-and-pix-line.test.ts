// Founder, 12 Dec 2026: four "Crypto from zero" lessons a beginner saver needs come back, on the
// saving track, right after "What is a stablecoin?": who holds your money, transfers, exchanges,
// and scams. Bitcoin, the other intro lessons and their badges stay gone. The exchange lesson keeps
// its stored id ("exchanges-pix") so a saver's finished lessons still count.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ASK_QUESTIONS } from "../shared/ask";
import { CATALOGS, copyFor } from "../shared/i18n/catalog";
import { LOCALES } from "../shared/i18n/locale";
import { BADGES, LESSONS, getLesson, lessonsFor } from "../shared/lessons";
import { LOGIN_COPY } from "../shared/login-copy";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

const RESTORED = ["who-holds", "transfers", "exchanges-pix", "scams"] as const;

describe("the saving track gets the four beginner lessons back", () => {
  it("puts them right after the stablecoin lesson, numbered in order", () => {
    const save = LESSONS.filter((l) => l.track === "save").map((l) => l.id);
    expect(save).toEqual(["what-stablecoin", ...RESTORED, "what-lending", "rate-moves", "rate-risk", "who-can-freeze"]);
    LESSONS.forEach((l, i) => expect(l.number, l.id).toBe(i + 1));
  });

  it("keeps Bitcoin, the other intro lessons and the removed badges out", () => {
    for (const id of ["what-crypto", "how-it-started", "what-bitcoin", "coins-tokens", "what-defi"]) expect(getLesson(id), id).toBeUndefined();
    for (const l of LESSONS.filter((x) => x.track === "save")) expect(`${l.title} ${l.read ?? ""}`, l.id).not.toMatch(/bitcoin|\bBTC\b|\bpool|\bSOL\b/i);
    const badges = BADGES.map((b) => b.id);
    expect(badges).not.toContain("first-steps");
    expect(badges).not.toContain("first-words");
  });

  it("has every restored lesson in English, Portuguese and Spanish, in that language", () => {
    for (const locale of LOCALES) {
      const words = CATALOGS[locale].learn.lessons;
      for (const id of RESTORED) expect(words[id], `${locale} ${id}`).toBeDefined();
    }
    const tr = (locale: "pt-BR" | "es") => ({ locale, copy: copyFor(locale) }) as Parameters<typeof lessonsFor>[0];
    for (const locale of ["pt-BR", "es"] as const) {
      const lessons = lessonsFor(tr(locale));
      for (const id of RESTORED) {
        const en = getLesson(id)!;
        const local = lessons.find((l) => l.id === id)!;
        expect(local.title, `${locale} ${id}`).not.toBe(en.title);
        expect(local.read, `${locale} ${id}`).not.toBe(en.read);
      }
    }
  });

  it("never pushes trading", () => {
    for (const locale of LOCALES) {
      for (const id of RESTORED) {
        const text = JSON.stringify(CATALOGS[locale].learn.lessons[id]);
        expect(text, `${locale} ${id}`).not.toMatch(/\btrad(e|er|ing)\b|negocia|operar|trader|buy (more )?coins|comprar moedas|comprar monedas/i);
      }
    }
  });

  it("keeps the scams lesson's link to Check a token, and every Ask lesson link opens a lesson", () => {
    expect(getLesson("scams")?.link?.href).toBe("/advanced/check");
    for (const q of ASK_QUESTIONS) {
      const m = /^\/lesson\/(.+)$/.exec(q.action.href);
      if (m) expect(getLesson(m[1]), q.id).toBeDefined();
    }
  });
});

type Leaf = { path: string; text: string };

/** Every string in a catalog, functions called with stand-in arguments, so their words are read too. */
function texts(node: unknown, path = ""): Leaf[] {
  if (typeof node === "string") return [{ path, text: node }];
  if (typeof node === "function") {
    try {
      return [{ path, text: String((node as (...a: unknown[]) => unknown)("X", true, "Y")) }];
    } catch {
      return [];
    }
  }
  if (Array.isArray(node)) return node.flatMap((item, i) => texts(item, `${path}.${i}`));
  if (node && typeof node === "object") return Object.entries(node).flatMap(([k, v]) => texts(v, path ? `${path}.${k}` : k));
  return [];
}

describe("the catalogs offer no local payment partner", () => {
  it("the first screen's value line is the plain one", () => {
    expect(LOGIN_COPY.lead).toBe("Save in dollars for a date that matters. Your money stays in your name.");
  });

  it("no catalog line, in any language, names Pix or a payment partner", () => {
    for (const locale of LOCALES) {
      for (const leaf of texts(CATALOGS[locale])) expect(leaf.text, `${locale} ${leaf.path}`).not.toMatch(/\bPix\b|pago local/i);
    }
  });
});
