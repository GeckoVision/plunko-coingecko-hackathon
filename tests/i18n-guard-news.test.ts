// The News screen reads its words from the catalog (en.news), so a phone in Portuguese or Spanish
// shows no English chrome; headlines stay as published and the screen says so.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { en } from "../shared/i18n/en";
import { VOICE_BANNED_BY_LOCALE } from "./helpers/i18n-voice";
import { englishInlineText, englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const FILES = ["app/news.tsx", "components/kobby/this-week.tsx"];

describe("News screen: no English left in the chrome", () => {
  it("writes no capitalised English JSX text or visible prop outside the catalog", () => {
    for (const file of FILES) expect(englishJsxLiterals(read(file)), file).toEqual([]);
  });

  it("the World economy section writes no English sentence inline either", () => {
    expect(englishInlineText(read("app/news.tsx"))).toEqual([]);
  });

  it("reads its words through useT() and formats with the screen's locale", () => {
    const screen = read("app/news.tsx");
    expect(screen).toMatch(/useT\(\)/);
    expect(screen).not.toMatch(/"en-US"/);
    expect(screen).toMatch(/NEWS\.original/);
  });

  it("every language has the screen's words, in its own voice", () => {
    expect(en.news.original).toBe("Headlines in their original language.");
    for (const locale of ["pt-BR", "es"] as const) {
      const words = copyFor(locale).news;
      expect(Object.keys(words).sort()).toEqual(Object.keys(en.news).sort());
      const texts = [...Object.values(words).filter((v): v is string => typeof v === "string"), words.sparkLabel("BTC"), words.worldCredit("12 dez. 2026")];
      for (const text of texts) for (const banned of VOICE_BANNED_BY_LOCALE[locale]) expect(text, `${locale}: ${text}`).not.toMatch(banned);
      expect(words.title).not.toBe(en.news.title);
      // The World economy words are translated, not copied from English.
      for (const key of ["worldTitle", "worldLead", "worldOriginal"] as const) expect(words[key], `${locale}.${key}`).not.toBe(en.news[key]);
      expect(words.worldCredit("X")).not.toMatch(/Summary|gathered|Read/);
      expect(words.worldCredit("X")).toMatch(/Plunko.*Gecko.*X/);
    }
    expect(copyFor("pt-BR").news.worldCredit("X")).not.toMatch(/\b(tu|teu|tua)\b/i);
    expect(JSON.stringify(copyFor("es").news)).not.toMatch(/Pix/);
  });
});
