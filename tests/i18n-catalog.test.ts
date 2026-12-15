import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CATALOGS, copyFor } from "../shared/i18n/catalog";
import { en } from "../shared/i18n/en";
import { currencySymbol, formatAmount, formatMoney, formatNumber, formatPercent, formatTime } from "../shared/i18n/format";
import { DATE_WORDS, dayLabel, monthLabel, stampLabel } from "../shared/goals";
import { LANGUAGE_NAMES, LOCALES, isLocale, localeForCountry, localeFromTag, resolveLocale } from "../shared/i18n/locale";
import { VOICE_BANNED_BY_LOCALE } from "./helpers/i18n-voice";
import { PART2B_FIXTURES, PART2B_SAME_AS_ENGLISH } from "./i18n-fixtures";
import { LOGIN_COPY, loginHeadline } from "../shared/login-copy";
import { goalProgress } from "../shared/plan";
import { HOW_IT_WORKS, ONBOARDING_COPY, goalNamedLine } from "../shared/onboarding";
import { INITIAL_STATE, parseStoredState } from "../lib/state/kobby-state";

type Leaf = { path: string; value: unknown };

/** Every leaf of a catalog (strings, functions), with its dotted path; arrays index as numbers. */
function leaves(node: unknown, path = ""): Leaf[] {
  if (typeof node === "string" || typeof node === "function") return [{ path, value: node }];
  if (Array.isArray(node)) return node.flatMap((item, i) => leaves(item, `${path}.${i}`));
  if (node && typeof node === "object") return Object.entries(node).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key));
  return [{ path, value: node }];
}

/** Arguments to call each function entry with. Anything not listed takes one name. */
const FIXTURE_ARGS: Record<string, unknown[]> = {
  "onboarding.named": ["Lisboa", true],
  "onboarding.counter": [2, 3],
  "onboarding.cardA11y": [2, 3],
  "onboarding.monthsButton": [18],
  "onboarding.example": ["600"],
  "onboarding.rate.monthlyLocal": ["R$ 120", 18],
  "onboarding.rate.official": ["BCB", "12 Dec"],
  "onboarding.dream.interest": ["4.2%", "12 Dec", "$50"],
  "onboarding.amountGate.noRate": ["Bs", "USD"],
  "dates.monthYear": ["March", 2027],
  "dates.dayMonth": [12, "March"],
  "dates.dayMonthYear": [12, "March", 2027],
  "me.lessonStreak": [4],
  "me.badges": [3, 12],
  "me.showAllBadges": [12],
  "me.country.alsoIn": ["Brasil", "R$"],
  "plan.step": [2, 3, "Plan"],
  "plan.subStep": [2, 3],
  "plan.firstStepToward": ["$50", "$1,000", "Up to $100."],
  "plan.firstStepNotWhole": ["$50", "Up to $100."],
  "plan.goesTo": ["$50", "Steady"],
  "plan.staysAs": ["$50", "Keep"],
  "plan.heldFor": ["$50", "Higher"],
  "plan.home.addMonth": ["March", "$50"],
  "plan.profiles.lump": ["$500", 18, "$540"],
  "plan.profiles.monthly": ["$50", "$940", "by March"],
  "plan.profiles.inMonths": [18],
  "higher.lent": [87],
  "higher.inMonths": [5],
  "sign.amountHint": ["$0", "$100"],
  "sign.stepOf": [1, 2, "Steady"],
  "sign.deposit": ["$50", "Steakhouse"],
  "sign.solAbout": ["0.3", "$50"],
  "sign.feeSolDetail": ["0.01", true],
  "sign.holds": ["12 USDC", "0.1 SOL"],
  "sign.shortUsdc": ["50 USDC", "38 USDC"],
  "sign.shortSol": ["0.01 SOL", "0.009 SOL"],
  "sign.steps": [3],
  "sign.promiseThenOne": ["2 steps", "the swap"],
  "sign.promiseThenMany": ["3 steps", 2],
  "sign.oneMoves": ["1 step", "the deposit"],
  "sign.approveDeposit": ["$50", "Steady", "your wallet"],
  "sign.approveSwap": ["$50", "your wallet"],
  "sign.approveKeep": ["$50", "your wallet"],
  "sign.count": [1, 3],
  "sign.detailNetwork": ["0.0001", "0.002"],
  "sign.detailVaults": ["Steakhouse USDC", "Allez USDC"],
  "commitment.signedBy": ["4Nd1…mBq9", "12 Dec"],
  "who.plunkoFee": [2],
  ...PART2B_FIXTURES,
  "ask.stopA11y": [3, "What is a stablecoin?", "next"],
  "ask.progressOf": [28],
  "ask.progressA11y": [4, 28],
  "learn.drop.weekly.note": ["11 Dec 26"],
  "learn.drop.weekly.source": ["11 Dec 26"],
  "learn.drop.borrow.liquidated": ["3 Mar 26"],
  "learn.drop.borrow.belowLabel": [9, 12],
  "learn.drop.borrow.belowFeedback": [2],
  "learn.drop.borrow.feedback": [33, 41],
  "learn.drop.borrow.source": ["11 Dec 26"],
  "learn.drop.pool.move24": [7],
  "learn.drop.pool.move6": [19],
  "learn.drop.pool.keep": ["$100"],
  "learn.drop.pool.note": ["5rCf…a9Qx", 10],
  "learn.drop.pool.source": ["11 Dec 26"],
  "learn.drop.bidask.note": ["11 Dec 26"],
  "learn.drop.bidask.source": ["11 Dec 26"],
  "learn.drop.rates.about": ["8.1%"],
  "learn.drop.rates.source": ["11 Dec 26"],
  "simulate.period": [3],
  "simulate.yearsChip": [5],
  "simulate.spanMany": [3],
  "simulate.noFx": ["The CDB came out ahead.", "the last 3 years"],
  "simulate.reaisWon": ["the last year", "the CDB", "Dollars protected you."],
  "simulate.dollarsWon": ["the last 3 years", "Steady dollars"],
  "simulate.amountA11y": ["reais"],
  "simulate.putInLine": ["R$ 3.600", "1 year"],
  "simulate.rowA11y": ["Steady dollars", "R$ 3.700", "Dollars lent out.", "At the rate"],
  "baskets.rowA11y": ["Steady dollars", "About 4.4% a year", "Usually out the same day"],
  "baskets.page.example": ["$1,000", 12, "$44"],
  "baskets.page.months": [12],
  "baskets.page.chartA11y": ["$1,000", 12, "4.4%", "Past rates, not a promise"],
  "baskets.page.cdbGross": ["14.2%", "Dec 2025 to Nov 2026"],
  "fx.chartA11y": ["R$1,000", "reais"],
  "freeze.readAt": ["14:02"],
  "backtest.putInOn": ["$1,000", "12 Dec 2025"],
  "backtest.overDays": ["+4.20%", 365],
  "backtest.chartA11y": ["12 Dec 2025", "12 Dec 2026", "$1,000", "$1,042", "a cdb"],
  "backtest.worst": ["$980", "3 Mar 2026", "2.1%"],
  "backtest.cdbHalf": ["A CDB", "$1,120"],
  "backtest.solAlone": ["$100", "$70", "-30.0%"],
  "backtest.part": ["60%", "Steady dollars", "$600", "$625", "4.20%"],
  "backtest.gap": ["Kamino", 2, "3 Mar", "5 Mar", true],
  "backtest.sourceRead": ["Kamino API", "12 Dec 14:02"],
  "dollarToday.targetUsd": ["$600", "R$ 3.240"],
  "dollarToday.targetLocal": ["R$ 3.000", "$555"],
  "dollarToday.up": ["3.1%", "2 Nov", "against the real"],
  "dollarToday.down": ["3.1%", "2 Nov", "against the real"],
  "dollarToday.flat": ["2 Nov", "against the real"],
};

/** Rendered text per path: strings as they are, functions called with their fixture arguments. */
function rendered(locale: (typeof LOCALES)[number]): Map<string, string> {
  const out = new Map<string, string>();
  for (const { path, value } of leaves(CATALOGS[locale])) {
    if (typeof value === "function") out.set(path, String((value as (...args: unknown[]) => unknown)(...(FIXTURE_ARGS[path] ?? ["Phantom"]))));
    else out.set(path, String(value));
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Paths whose translation may equal the English: country names spelled the same in Spanish. */
/** Brand names in the glossary read the same in every language (Circle, SOL, ...). */
const SAME_BRANDS = [
  "goalProgress.currencyNames.EUR",
  "glossary.terms.usdc.precise",
  "glossary.terms.circle.plain",
  "glossary.terms.coinbase.plain",
  "glossary.terms.kamino.plain",
  "glossary.terms.solana.plain",
  "glossary.terms.solana.precise",
  "glossary.terms.sol.plain",
];
const SAME_AS_ENGLISH: Record<string, readonly string[]> = {
  "pt-BR": ["country.AR.label", "currencyName.BRL", "currencyName.EUR", "currencyName.BOB", "goalProgress.currencyNames.BRL", "goalEdit.currency.BRL", "goalEdit.currency.EUR", "simulate.strong.names.eur", ...SAME_BRANDS, ...PART2B_SAME_AS_ENGLISH["pt-BR"]],
  es: [
    "country.AR.label",
    "country.BO.label",
    "country.PY.label",
    "currencyName.EUR",
    "goalEdit.currency.EUR",
    "currencyName.BOB",
    "currencyName.PYG",
    "plan.stages.Plan",
    "simulate.strong.names.eur",
    "learn.lessons.what-lending.interaction.choices.b.label",
    ...SAME_BRANDS,
    ...PART2B_SAME_AS_ENGLISH.es,
  ],
};

describe("i18n catalog", () => {
  const english = rendered("en");

  it("English is the existing copy, so the old exports and the catalog cannot drift", () => {
    expect(en.login.headline).toBe(LOGIN_COPY.headline);
    expect(en.login.social).toBe(LOGIN_COPY.social);
    expect(en.onboarding.finish).toBe(ONBOARDING_COPY.finish);
    expect(en.onboarding.howItWorks.map((c) => c.line)).toEqual(HOW_IT_WORKS.map((c) => c.line));
    expect(loginHeadline("Lisbon")).toBe("Sign in to save for Lisbon");
    expect(loginHeadline("Lisbon", copyFor("pt-BR").login)).toBe("Entre para guardar para Lisbon");
    expect(loginHeadline(" ", copyFor("es").login)).toBe(copyFor("es").login.headline);
    expect(goalNamedLine("Lisbon", true)).toBe("Lisbon. Now it has a name and a date.");
    expect(goalNamedLine(" Lisboa ", false, copyFor("pt-BR").onboarding.named)).toBe("Lisboa. Agora tem um nome.");
  });

  for (const locale of LOCALES) {
    describe(locale, () => {
      const text = rendered(locale);

      it("has exactly the English keys", () => {
        expect([...text.keys()].sort()).toEqual([...english.keys()].sort());
      });

      it("has no empty entry, and every function entry returns text that holds its name argument", () => {
        for (const { path, value } of leaves(CATALOGS[locale])) {
          expect(typeof value === "string" || typeof value === "function", path).toBe(true);
          const shown = text.get(path) ?? "";
          expect(shown.trim().length, path).toBeGreaterThan(0);
          if (typeof value === "function") {
            for (const arg of FIXTURE_ARGS[path] ?? ["Phantom"]) if (typeof arg === "string") expect(shown, path).toContain(arg);
            for (const arg of FIXTURE_ARGS[path] ?? []) if (typeof arg === "number") expect(shown, path).toContain(String(arg));
          }
        }
      });

      it("keeps the same {placeholders} as English", () => {
        for (const [path, shown] of text) expect(placeholders(shown), path).toEqual(placeholders(english.get(path) ?? ""));
      });

      if (locale !== "en") {
        it("is translated, not English left behind", () => {
          const allowed = SAME_AS_ENGLISH[locale] ?? [];
          for (const [path, shown] of text) {
            if (allowed.includes(path)) continue;
            expect(shown, path).not.toBe(english.get(path));
          }
        });

        it("says none of the words Plunko does not say", () => {
          const banned = VOICE_BANNED_BY_LOCALE[locale];
          for (const [path, shown] of text) for (const rule of banned) expect(shown, `${path}: ${rule}`).not.toMatch(rule);
        });

        it("keeps the brand and product names as they are", () => {
          const all = [...text.values()].join("\n");
          for (const name of ["Plunko", "CDB", "Solana", "Phantom", "Solflare", "Seeker", "USDC", "Google", "Apple", "Kamino", "Steakhouse"]) expect(all).toContain(name);
          expect(all).not.toMatch(/kobby/i);
          expect(all).not.toMatch(/\bPix\b/);
        });
      }

      it("keeps the three welcome cards", () => {
        expect(CATALOGS[locale].onboarding.howItWorks).toHaveLength(HOW_IT_WORKS.length);
      });
    });
  }

  it("the Goal ring says Not counted, and its amounts, in the reader's language", () => {
    const base = { currency: "USD" as const, target: 1000, owner: "w", saved: 0 };
    const pt = { locale: "pt-BR" as const, copy: copyFor("pt-BR") };
    const es = { locale: "es" as const, copy: copyFor("es") };
    expect(goalProgress({ ...base, reading: "error" }, pt)).toMatchObject({ label: "Não contado", detail: "O Plunko não conseguiu ler a sua carteira agora." });
    expect(goalProgress({ ...base, reading: "error" }, es).label).toBe("Sin contar");
    expect(goalProgress({ ...base, reading: "ok", saved: 420 }, pt).detail).toBe("US$ 420 de US$ 1.000 contados.");
    expect(goalProgress({ ...base, reading: "error" }).label).toBe("Not counted");
  });

  it("Portuguese calls a shared pot a caixinha, never a pote (founder, 12 Dec 2026)", () => {
    const shown = [...rendered("pt-BR").values()].join("\n");
    expect(shown).not.toMatch(/\bpotes?\b/i);
    expect(shown).toMatch(/\bcaixinhas?\b/i);
  });

  it("Portuguese says você and Spanish says tú, never the formal forms", () => {
    const pt = [...rendered("pt-BR").values()].join("\n");
    const es = [...rendered("es").values()].join("\n");
    expect(pt).toMatch(/\b[Vv]ocê/);
    expect(pt).not.toMatch(/\bo senhor\b|\ba senhora\b/i);
    expect(es).not.toMatch(/\busted\b|\bsu cuenta\b/i);
    expect(es).toMatch(/\btu\b/);
  });

  it("uses the glossary: conta / cuenta for the Plunko wallet, dólar digital for USDC", () => {
    expect(copyFor("pt-BR").login.email.creatingWallet).toMatch(/conta/);
    expect(copyFor("es").login.email.creatingWallet).toMatch(/cuenta/);
    expect(copyFor("pt-BR").onboarding.savingsInDollars).toMatch(/dólares digitais \(USDC\)/);
    expect(copyFor("es").onboarding.savingsInDollars).toMatch(/dólares digitales \(USDC\)/);
  });

  it("uses the glossary in the plan and sign words: cofre / bóveda, taxa da rede / comisión de red, carteira / billetera", () => {
    const pt = copyFor("pt-BR");
    const es = copyFor("es");
    expect(pt.higher.most).toMatch(/cofre/);
    expect(es.higher.most).toMatch(/bóveda/);
    expect(pt.sign.relayFeeLine).toMatch(/[Tt]axa da rede/);
    expect(es.sign.relayFeeLine).toMatch(/[Cc]omisión de red/);
    expect(pt.me.signInWallet).toMatch(/carteira/);
    expect(es.me.signInWallet).toMatch(/billetera/);
    expect(es.login.lead).not.toMatch(/Pix/);
    expect(es.country.BR.line).not.toMatch(/Pix/);
  });

  it("writes each language's months and dates", () => {
    expect(monthLabel("2027-03")).toBe("March 2027");
    expect(monthLabel("2027-03", copyFor("pt-BR").dates)).toBe("março de 2027");
    expect(monthLabel("2027-03", copyFor("es").dates)).toBe("marzo de 2027");
    expect(monthLabel(null, copyFor("es").dates)).toBe(copyFor("es").dates.noDate);
    expect(dayLabel("2026-12-12", true, DATE_WORDS)).toBe(dayLabel("2026-12-12", true));
    expect(dayLabel("2026-12-12", true, copyFor("pt-BR").dates)).toBe("12 de dez de 2026");
    expect(dayLabel("2026-12-12", false, copyFor("es").dates)).toBe("12 de dic");
    expect(stampLabel("not a date", copyFor("pt-BR").dates)).toBe(copyFor("pt-BR").dates.timeUnknown);
    for (const locale of LOCALES) {
      expect(CATALOGS[locale].dates.months).toHaveLength(12);
      expect(CATALOGS[locale].dates.monthsShort).toHaveLength(12);
    }
  });
});

describe("resolveLocale", () => {
  it("the user's choice wins over everything", () => {
    expect(resolveLocale({ choice: "es", country: "BR", device: ["pt-BR"] })).toBe("es");
    expect(resolveLocale({ choice: "en", country: "BO", device: ["es-BO"] })).toBe("en");
  });

  it("then the onboarding country: Brazil reads Portuguese, Bolivia, Paraguay and Argentina read Spanish", () => {
    expect(resolveLocale({ choice: null, country: "BR", device: ["en-US"] })).toBe("pt-BR");
    for (const country of ["BO", "PY", "AR"] as const) expect(resolveLocale({ country, device: ["en-US"] })).toBe("es");
    expect(localeForCountry("other")).toBeNull();
    expect(localeForCountry(null)).toBeNull();
  });

  it("then the first device language Plunko speaks, then English", () => {
    expect(resolveLocale({ country: "other", device: ["fr-FR", "es-AR", "pt-BR"] })).toBe("es");
    expect(resolveLocale({ device: ["pt-PT"] })).toBe("pt-BR");
    expect(resolveLocale({ device: ["de-DE", "fr"] })).toBe("en");
    expect(resolveLocale({})).toBe("en");
  });

  it("reads tags loosely and refuses anything that is not one of its languages", () => {
    expect(localeFromTag("es_419")).toBe("es");
    expect(localeFromTag("PT")).toBe("pt-BR");
    expect(localeFromTag("en-GB")).toBe("en");
    expect(localeFromTag("")).toBeNull();
    expect(localeFromTag(undefined)).toBeNull();
    expect(isLocale("pt")).toBe(false);
    expect(isLocale("pt-BR")).toBe(true);
    expect(resolveLocale({ choice: "fr" as never, device: ["es"] })).toBe("es");
  });

  it("names each language in itself", () => {
    expect(LANGUAGE_NAMES).toEqual({ en: "English", "pt-BR": "Português", es: "Español" });
  });
});

describe("the stored language", () => {
  it("starts null and survives a reload; a value it cannot be reads null", () => {
    expect(INITIAL_STATE.language).toBeNull();
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, language: "pt-BR" })).state.language).toBe("pt-BR");
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, language: "klingon" })).state.language).toBeNull();
    const { language: _language, ...older } = INITIAL_STATE;
    expect(parseStoredState(JSON.stringify(older)).state.language).toBeNull();
  });
});

describe("format", () => {
  it("groups digits the way each language writes them", () => {
    expect(formatNumber(1234.56, "en", { decimals: 2 })).toBe("1,234.56");
    expect(formatNumber(1234.56, "pt-BR", { decimals: 2 })).toBe("1.234,56");
    expect(formatNumber(1234.56, "es", { decimals: 2 })).toBe("1.234,56");
    expect(formatNumber(1234567, "pt-BR")).toBe("1.234.567");
    expect(formatNumber(Number.NaN, "en")).toBe("0");
  });

  it("writes dollars as US$ in Portuguese and Spanish, $ in English", () => {
    expect(currencySymbol("USD", "en")).toBe("$");
    expect(currencySymbol("USD", "pt-BR")).toBe("US$");
    expect(currencySymbol("USD", "es")).toBe("US$");
    expect(formatMoney(1234.56, "USD", "en", { decimals: 2 })).toBe("$1,234.56");
    expect(formatMoney(1234.56, "USD", "pt-BR", { decimals: 2 })).toBe("US$ 1.234,56");
    expect(formatMoney(1234.56, "USD", "es", { decimals: 2 })).toBe("US$ 1.234,56");
  });

  it("keeps Plunko's own symbols for the other currencies", () => {
    expect(formatMoney(5430, "BRL", "en")).toBe("R$5,430");
    expect(formatMoney(5430, "BRL", "pt-BR")).toBe("R$ 5.430");
    expect(formatMoney(6000, "BOB", "en")).toBe("Bs 6,000");
    expect(formatMoney(6000, "BOB", "es")).toBe("Bs 6.000");
    expect(formatMoney(150000, "PYG", "es")).toBe("₲ 150.000");
    expect(formatMoney(-12.5, "USD", "pt-BR", { decimals: 2 })).toBe("−US$ 12,50");
  });

  it("writes percents with each language's decimal mark", () => {
    expect(formatPercent(4.2, "en")).toBe("4.2%");
    expect(formatPercent(4.2, "pt-BR")).toBe("4,2%");
    expect(formatPercent(4.2, "es")).toBe("4,2%");
    expect(formatPercent(12.345, "pt-BR", 2)).toBe("12,35%");
  });

  it("drops the cents on whole amounts and keeps them otherwise", () => {
    expect(formatAmount(1000, "USD", "en")).toBe("$1,000");
    expect(formatAmount(1000, "USD", "pt-BR")).toBe("US$ 1.000");
    expect(formatAmount(12.5, "USD", "es")).toBe("US$ 12,50");
    expect(formatAmount(5430, "BRL", "pt-BR")).toBe("R$ 5.430");
  });

  it("writes a clock time as HH:MM", () => {
    expect(formatTime(new Date(2026, 11, 12, 9, 5))).toBe("09:05");
  });
});

describe("where the words are read", () => {
  /** The screens part 2c moved onto the catalog: Ask Plunko, the lessons, the words, Simulate, the baskets, freeze, export. */
  const PART2C_SCREENS = [
    "app/(tabs)/ask.tsx",
    "app/lesson/[id].tsx",
    "app/words.tsx",
    "components/kobby/term.tsx",
    "app/(tabs)/simulate.tsx",
    "app/baskets.tsx",
    "app/basket/[id].tsx",
    "components/kobby/basket-detail.tsx",
    "components/kobby/dollars-vs-local.tsx",
    "components/kobby/backtest-card.tsx",
    "app/freeze.tsx",
    "app/me/export.tsx",
    "components/kobby/secure-export.tsx",
    "components/kobby/secure-export.native.tsx",
    "components/kobby/legal-links.tsx",
  ];
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

  it("the sign-in screen and the country step carry the language switch", () => {
    expect(read("app/login.tsx")).toMatch(/<LanguageSwitch \/>/);
    expect(read("app/onboarding.tsx")).toMatch(/<LanguageSwitch align="start" \/>/);
  });

  it("the translated screens read useCopy(), not the English constants", () => {
    for (const file of [
      "app/login.tsx",
      "app/(tabs)/_layout.tsx",
      "components/kobby/login-options.tsx",
      "components/kobby/login-options.native.tsx",
      "components/kobby/social-sign-in.tsx",
      "components/kobby/email-sign-in.tsx",
      "components/kobby/months-question.tsx",
      "app/(tabs)/me.tsx",
      "app/(tabs)/index.tsx",
      "app/onboarding.tsx",
      "app/plan/index.tsx",
      "app/plan/sign.tsx",
      "app/plan/higher.tsx",
      "app/who.tsx",
      "components/kobby/preview-sign-in.tsx",
      "components/kobby/plan-ui.tsx",
      "components/kobby/sign-cards.tsx",
      "components/kobby/goal-commitment.tsx",
      "components/kobby/who-does-what.tsx",
      "components/kobby/money-header.tsx",
      ...PART2C_SCREENS,
    ]) {
      const code = read(file);
      expect(code, file).toMatch(/useCopy\(\)|useT\(\)/);
      expect(code, file).not.toMatch(/import \{[^}]*\bLOGIN_COPY\b[^}]*\} from "@\/shared\/login-copy"/);
    }
    expect(read("app/(tabs)/_layout.tsx")).not.toMatch(/title: "Home"/);
  });

  it("the part 2c screens carry no English sentence of their own outside the catalog", () => {
    // Capitalised English text between JSX tags, or in a label/title/body/placeholder string.
    const jsxText = />\s*([A-Z][a-z]+(?:[ ,.'’][A-Za-z]+)+)\s*</g;
    const propText = /\b(?:label|title|body|accessibilityLabel|placeholder)="([A-Z][a-z]+[^"]*)"/g;
    for (const file of PART2C_SCREENS) {
      const code = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect([...code.matchAll(jsxText)].map((m) => m[1]), file).toEqual([]);
      expect([...code.matchAll(propText)].map((m) => m[1]), file).toEqual([]);
    }
  });

  it("the Me tab carries the language switch next to Change country", () => {
    const me = read("app/(tabs)/me.tsx");
    expect(me).toMatch(/<LanguageSwitch align="start" \/>/);
    expect(me.indexOf("<LanguageSwitch")).toBeGreaterThan(me.indexOf("label={ME.changeCountry}"));
  });

  it("the touched screens no longer format with en-US", () => {
    for (const file of ["app/plan/index.tsx", "app/plan/sign.tsx", "app/plan/higher.tsx", "app/(tabs)/me.tsx", "shared/plan.ts", "shared/sign-preview.ts", "shared/dream.ts", "shared/profiles.ts"]) {
      expect(read(file), file).not.toMatch(/toLocaleString\("en-US"|Intl\.NumberFormat\("en-US"/);
    }
  });
});
