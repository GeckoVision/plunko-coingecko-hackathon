// The plan screens and the Me tab in the reader's language (founder, 12 Dec 2026: the web plan
// screen still showed "PLUNKO'S SUGGESTION", "At that rate:", "Rates read … UTC" in pt-BR, and Me
// showed "Words you'll see"). A screen here writes no English inline, reads no English-only copy
// constant, and reads its words through useCopy() or useT().
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dreamLine } from "../shared/dream";
import { copyFor } from "../shared/i18n/catalog";
import type { Locale } from "../shared/i18n/locale";
import { englishCopyImports, englishInlineText, englishJsxLiterals } from "./helpers/english-jsx";

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const tr = (locale: Locale) => ({ locale, copy: copyFor(locale) });

const PLAN_SCREENS = readdirSync(new URL("../app/plan", import.meta.url))
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => `app/plan/${file}`);

const SCREENS = [
  ...PLAN_SCREENS,
  "app/(tabs)/me.tsx",
  // What the plan screen and Me render that held English: the suggestion card, the link card, the hint.
  "components/kobby/suggestion-card.tsx",
  "components/kobby/link-sign-in.tsx",
  "components/kobby/last-method-hint.tsx",
];

describe("the plan screens and the Me tab read the catalog", () => {
  it("covers every screen under app/plan", () => {
    expect(PLAN_SCREENS).toEqual(expect.arrayContaining(["app/plan/index.tsx", "app/plan/sign.tsx", "app/plan/track.tsx", "app/plan/higher.tsx"]));
  });

  for (const file of SCREENS) {
    it(`${file} writes no English inline`, () => {
      const code = read(file);
      expect(englishJsxLiterals(code), file).toEqual([]);
      expect(englishInlineText(code), file).toEqual([]);
    });

    it(`${file} reads no English-only copy constant`, () => {
      expect(englishCopyImports(read(file)), file).toEqual([]);
    });
  }

  it("each screen with words reads them through useCopy() or useT()", () => {
    for (const file of SCREENS) {
      const code = read(file);
      // backtest.tsx and check.tsx only redirect.
      if (/<Text|label=/.test(code)) expect(code, file).toMatch(/useCopy\(\)|useT\(\)/);
    }
  });

  it("the guard catches the shapes the old suggestion card had", () => {
    const old = `<Text>At that rate: {card.atGoal}</Text>{card.rate ?? (p ? "Reading Kamino's rate…" : "x")}<Answer q="Who pays you?" />`;
    expect(englishInlineText(old)).toEqual(["At that rate:", "Reading Kamino's rate…", "Who pays you?"]);
    expect(englishCopyImports(`import { SUGGESTION_COPY, type SuggestionCard } from "@/shared/plan-suggestion";\nimport { PAST_RATES_LABEL } from "@/shared/profiles";`)).toEqual([
      "SUGGESTION_COPY",
      "PAST_RATES_LABEL",
    ]);
  });
});

describe("the words the founder saw in English", () => {
  it("are translated in pt-BR and es", () => {
    for (const locale of ["pt-BR", "es"] as const) {
      const copy = copyFor(locale);
      expect(copy.plan.suggestion.eyebrow).not.toBe(copyFor("en").plan.suggestion.eyebrow);
      expect(copy.plan.suggestion.what).not.toMatch(/conservative dollar lending fund/);
      expect(copy.planCard.atThatRate("x")).not.toMatch(/At that rate/);
      expect(copy.plan.suggestion.out).not.toBe("Usually out the same day");
      expect(copy.plan.suggestion.lose).not.toBe("Can lose money");
      expect(copy.planCard.pastRates).not.toBe("Past rates, not a promise");
      expect(copy.home.profileChart.ratesRead("x")).not.toMatch(/rates read/);
      expect(copy.glossary.link).not.toBe("Words you'll see");
    }
  });

  it("keeps the English cards' words byte for byte", () => {
    const en = copyFor("en");
    expect(en.plan.suggestion.eyebrow).toBe("Plunko's suggestion");
    expect(en.planCard.atThatRate("$1,040 by March 2027")).toBe("At that rate: $1,040 by March 2027");
    expect(en.planCard.pastRates).toBe("Past rates, not a promise");
    expect(en.planCard.partTitle.steady).toBe("Steakhouse USDC vault (Kamino)");
  });

  it("says Track's goal line in the reader's language, English unchanged", () => {
    const input = { kind: "trip" as const, name: null, monthly: 84, currency: "USD" as const, goalBy: "2027-06" };
    expect(dreamLine(input)).toBe("$84 a month gets you to your trip by June 2027.");
    expect(dreamLine(input, tr("en"))).toBe("$84 a month gets you to your trip by June 2027.");
    expect(dreamLine(input, tr("pt-BR"))).toBe("US$ 84 por mês: a sua viagem até junho de 2027.");
    expect(dreamLine({ ...input, name: "Lisboa" }, tr("es"))).toBe("US$ 84 al mes: Lisboa para junio de 2027.");
  });
});
