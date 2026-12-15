// Roast 1.0.7 (12 Dec 2026, Seeker, Portuguese): the loading card of "…", English words in the
// Portuguese UI, a truncated tab label, a "1.5" amount, a chip with no currency, an English
// headline with no label, and onboarding's Continue pushed off-screen when the language changes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CATALOGS } from "../shared/i18n/catalog";
import { amountInputText } from "../shared/i18n/format";
import { LOCALES } from "../shared/i18n/locale";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const parseAmount = (text: string) => {
  const cleaned = text.replace(",", ".").trim();
  return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : Number.NaN;
};

describe("Earnings first paint", () => {
  it("shows a sentence while it reads, never a card holding only an ellipsis", () => {
    const screen = read("app/(tabs)/earnings.tsx");
    expect(screen).not.toMatch(/>…<\/Text>/);
    expect(screen).toMatch(/EARNINGS_COPY\.loading/);
  });

  it("the loading line exists in every language and is each language's own", () => {
    const lines = LOCALES.map((l) => CATALOGS[l].home.earnings.loading);
    for (const line of lines) expect(line.length).toBeGreaterThan(5);
    expect(new Set(lines).size).toBe(LOCALES.length);
    expect(CATALOGS["pt-BR"].home.earnings.loading).toBe("Lendo a sua conta…");
  });

  it("the idle-money card waits for the totals, so the order never jumps", () => {
    expect(read("app/(tabs)/earnings.tsx")).toMatch(/on && !loading && summary\.idleUsd !== null/);
  });
});

describe("words and numbers in Portuguese and Spanish", () => {
  it("chart low and high are in the screen's language", () => {
    expect(CATALOGS["pt-BR"].home.chartRange.low("Juros", "+US$ 0")).toBe("Juros: mínimo +US$ 0");
    expect(CATALOGS.es.home.chartRange.high("Dólares", "R$ 1.097")).toBe("Dólares: máximo R$ 1.097");
    expect(CATALOGS.en.home.chartRange.low("Plan", "$990")).toBe("Plan low $990");
    expect(read("components/kobby/price-chart.tsx")).not.toMatch(/\{rangeLabel\} (low|high)/);
  });

  it("every chart that prints a low and a high passes the screen's words", () => {
    for (const file of ["components/kobby/profile-ui.tsx", "components/kobby/dollars-vs-local.tsx", "components/kobby/backtest-card.tsx"]) {
      expect(read(file), file).toMatch(/rangeWords=\{t?r?\.copy\.home\.chartRange\}/);
    }
    // The backtest chart used the English default "Plan".
    expect(read("components/kobby/backtest-card.tsx")).toMatch(/rangeLabel=\{tr\.copy\.home\.goal\.plan\}/);
  });

  it("tab labels are short enough for the bar (Rendimentos was cut to Rendiment…)", () => {
    for (const locale of LOCALES) {
      for (const [name, tab] of Object.entries(CATALOGS[locale].tabs)) {
        expect(tab.title.length, `${locale} ${name}: ${tab.title}`).toBeLessThanOrEqual(10);
      }
    }
  });

  it("an amount typed into a field is written the way the screen writes money", () => {
    expect(amountInputText(1.5, "pt-BR")).toBe("1,50");
    expect(amountInputText(1.5, "es")).toBe("1,50");
    expect(amountInputText(1.5, "en")).toBe("1.50");
    expect(amountInputText(50, "pt-BR")).toBe("50");
    expect(amountInputText(1234.5, "pt-BR")).toBe("1234,50");
    expect(parseAmount(amountInputText(1.5, "pt-BR"))).toBe(1.5);
    expect(parseAmount(amountInputText(1234.5, "pt-BR"))).toBe(1234.5);
  });

  it("Sign fills its amount field with the screen's decimal comma, not String(1.5)", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).not.toMatch(/setTotalText\(String\(/);
    expect(sign).not.toMatch(/useState\(\(\) => String\(firstStepUsd/);
    expect(sign).toMatch(/amountInputText\(/);
  });

  it("the Simulate field carries its currency, like the chips beside it", () => {
    const ui = read("components/kobby/profile-ui.tsx");
    expect(ui).toMatch(/currencySymbol\("USD", t\.locale\)/);
  });

  it("English headlines are labelled as English sources in Portuguese and Spanish, never translated", () => {
    expect(CATALOGS["pt-BR"].news.original).toMatch(/inglês/);
    expect(CATALOGS.es.news.original).toMatch(/inglés/);
    const week = read("components/kobby/this-week.tsx");
    expect(week).toMatch(/t\.locale !== "en"/);
    expect(week).toMatch(/t\.copy\.news\.original/);
  });
});

describe("onboarding step 1 when the language changes", () => {
  it("Continue sits in a footer outside the scroll, so it is always on screen", () => {
    const screen = read("app/onboarding.tsx");
    const countryStep = screen.slice(screen.indexOf("function CountryStep"), screen.indexOf("function GoalCards"));
    expect(countryStep).not.toMatch(/<Button/);
    expect(screen).toMatch(/stage === 1 \? \(\s*<View[^>]*testID="country-continue"/);
  });

  it("the country cards and the heading reserve their lines, so a language change does not move the tapped row", () => {
    const screen = read("app/onboarding.tsx");
    expect(screen).toMatch(/reserveLines=\{2\}/);
    expect(read("components/kobby/option-card.tsx")).toMatch(/reserveLines/);
  });
});
