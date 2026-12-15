import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { INITIAL_STATE, parseStoredState } from "../lib/state/kobby-state";
import { FX_FEED_URL, readUsdcRate, resetUsdcRateCache, type UsdcRateDeps } from "../server/services/usdc-rate";
import {
  COUNTRIES,
  combineRate,
  feedDay,
  officialRateNote,
  countryCurrency,
  entryChoices,
  formatIn,
  fromDollars,
  monthlyHeadline,
  monthlyLocalLine,
  rateCodeFor,
  rateLine,
  toDollars,
  type UsdcRate,
} from "../shared/country";
import { EMPTY_DRAFT, GOAL_CARD_LINE, HOW_IT_WORKS, ONBOARDING_COPY, previousStage, sanitizeDraft } from "../shared/onboarding";
import { GOAL_KINDS } from "../shared/goals";
import { PLAN_SCREEN_COPY, planIntro } from "../shared/profiles";

const read = (path: string) => readFileSync(path, "utf8");
const brl: UsdcRate = { ok: true, vs: "brl", rate: 5.4321, readAt: "2026-12-11T14:02:00Z", stale: false, source: "CoinGecko" };

describe("O1 welcome (Figma, 11 Dec 2026)", () => {
  it("has three cards with the wireframe titles and the issuer line, never 'nobody can freeze'", () => {
    expect(HOW_IT_WORKS).toHaveLength(3);
    expect(HOW_IT_WORKS[2].body).toBe("Rates change every day, and you can lose money. The company behind a digital dollar can block one account on a court order; Plunko can't.");
    for (const card of HOW_IT_WORKS) expect(`${card.line} ${card.body}`).not.toMatch(/nobody can freeze|low risk/i);
    expect([ONBOARDING_COPY.next, ONBOARDING_COPY.skip, ONBOARDING_COPY.start]).toEqual(["Next", "Skip", "Get started"]);
  });

  it("shows Skip only before the last card, and one primary button", () => {
    const code = read("app/onboarding.tsx");
    expect(code).toMatch(/\{last \? null : <Button label=\{COPY\.skip\} variant="ghost" onPress=\{onStart\} \/>\}/);
    expect(code).toMatch(/<Mascot size=\{96\} \/>/);
  });
});

describe("O2 country", () => {
  it("maps each country to its currency", () => {
    expect(COUNTRIES.map((c) => [c.id, c.currency])).toEqual([
      ["BO", "BOB"],
      ["PY", "PYG"],
      ["AR", "ARS"],
      ["BR", "BRL"],
      ["other", "USD"],
    ]);
    expect(countryCurrency(null)).toBe("USD");
    expect(ONBOARDING_COPY.countryIntro).toBe("This sets your currency, how you add money, and which bank we compare with.");
  });

  it("keeps the country on the phone, and drops a value it cannot hold", () => {
    expect(INITIAL_STATE.country).toBeNull();
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, country: "BO" })).state.country).toBe("BO");
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, country: "XX" })).state.country).toBeNull();
    // A record saved before the field reads null.
    const { country: _drop, ...old } = INITIAL_STATE;
    expect(parseStoredState(JSON.stringify(old)).state.country).toBeNull();
  });

});

describe("O3 goal cards", () => {
  it("has a line for every goal card", () => {
    for (const k of GOAL_KINDS) expect(GOAL_CARD_LINE[k.id], k.id).toMatch(/\.$/);
    expect(read("app/onboarding.tsx")).toMatch(/`\$\{COPY\.suggested\}: \$\{formatAmount\(preset\.target, GOAL_CURRENCY, t\.locale\)\} \$\{COPY\.by\.toLowerCase\(\)\} \$\{monthLabel\(addMonths\(now, preset\.months\), t\.copy\.dates\)\}`/);
  });

  it("steps back one screen at a time", () => {
    expect([previousStage(0), previousStage(1), previousStage(2), previousStage(3)]).toEqual([0, 0, 1, 2]);
  });
});

describe("O4 amount and date", () => {
  it("offers the local currency first, then reais, dollars and euros, once each", () => {
    expect(entryChoices("BOB")).toEqual(["BOB", "BRL", "USD", "EUR"]);
    expect(entryChoices("BRL")).toEqual(["BRL", "USD", "EUR"]);
    expect(entryChoices("USD")).toEqual(["USD", "BRL", "EUR"]);
  });

  it("converts only with a rate for that currency", () => {
    expect(rateCodeFor("BRL")).toBe("brl");
    expect(rateCodeFor("BOB")).toBe("bob");
    expect(rateCodeFor("PYG")).toBe("pyg");
    expect(rateCodeFor("USD")).toBeNull();
    expect(toDollars(5432.1, "BRL", brl)).toBe(1000);
    expect(toDollars(1000, "USD", null)).toBe(1000);
    expect(toDollars(1000, "BRL", null)).toBeNull();
    expect(toDollars(1000, "ARS", brl)).toBeNull();
    expect(fromDollars(100, "BRL", brl)).toBeCloseTo(543.21);
  });

  it("writes the card lines and the dated rate line", () => {
    expect(monthlyHeadline(299.2)).toBe("Put aside about $300 a month");
    expect(monthlyLocalLine(300, 2, "BRL", brl)).toBe("That's R$1,630 a month, for 2 months.");
    expect(monthlyLocalLine(300, 2, "USD", brl)).toBeNull();
    expect(monthlyLocalLine(300, 2, "BOB", null)).toBeNull();
    expect(formatIn(6000, "BOB")).toBe("Bs 6,000");
    expect(rateLine("BRL", brl)).toMatch(/^1 USDC = R\$5\.43 · CoinGecko, \d{1,2} Dec 2026, \d{2}:\d{2}$/);
    expect(rateLine("BRL", { ...brl, stale: true })).toMatch(/the last rate read/);
    expect(rateLine("BOB", null)).toBe("Shown in dollars only: the rate for bolivianos couldn't be read right now.");
    expect(rateLine("BRL", null, true)).toBe("Reading the rate…");
    expect(rateLine("BRL", { ok: false, vs: "brl", reason: "CoinGecko's USDC price couldn't be read right now." })).toBe(
      "Shown in dollars only: CoinGecko's USDC price couldn't be read right now.",
    );
    expect(rateLine("USD", null)).toBeNull();
  });

  it("keeps the entry currency in the draft and saves the goal in dollars", () => {
    expect(EMPTY_DRAFT.entry).toBe("USD");
    expect(sanitizeDraft({ entry: "BOB" })?.entry).toBe("BOB");
    expect(sanitizeDraft({ entry: "XYZ" })?.entry).toBe("USD");
    const code = read("app/onboarding.tsx");
    expect(code).toMatch(/currency: GOAL_CURRENCY,/);
    expect(code).toMatch(/const GOAL_CURRENCY = "USD" as const;/);
  });
});

describe("O5 Choose a plan", () => {
  it("uses the wireframe words", () => {
    // UX review, 11 Dec 2026: no metaphor before the user knows what waits.
    expect(PLAN_SCREEN_COPY).toEqual({ step: "Choose a plan", heading: "Choose how your money is saved", footer: "Past rates, not a promise." });
    expect(planIntro("March 2027")).toBe("Plunko suggests one plan for your dollars until March 2027. You decide.");
    expect(planIntro(null)).toBe("Plunko suggests one plan for your dollars until your date. You decide.");
    expect(`${PLAN_SCREEN_COPY.heading} ${planIntro(null)}`).not.toMatch(/wait/i);
    expect(ONBOARDING_COPY.finish).toBe("Choose a plan");
  });
});

describe("BOB and PYG from two dated sources", () => {
  const bob: UsdcRate = {
    ok: true,
    vs: "bob",
    rate: 6.96 * 0.9998,
    readAt: "2026-12-11T14:02:00Z",
    stale: false,
    source: "CoinGecko",
    feed: { name: "ExchangeRate-API", usdRate: 6.96, usdcUsd: 0.9998, updatedDay: "2026-12-11" },
  };

  it("multiplies the feed's USD rate by CoinGecko's USDC price, and refuses a half-read rate", () => {
    expect(combineRate(6.96, 1)).toBe(6.96);
    expect(combineRate(6.96, null)).toBeNull();
    expect(combineRate(undefined, 1)).toBeNull();
    expect(combineRate(0, 1)).toBeNull();
    expect(feedDay("Fri, 11 Dec 2026 00:02:31 +0000")).toBe("2026-12-11");
    expect(feedDay("nonsense")).toBeNull();
  });

  it("shows Bs 6,000 and names both sources with the feed's own date", () => {
    expect(formatIn(fromDollars(862.24, "BOB", bob) ?? 0, "BOB")).toBe("Bs 6,000");
    expect(rateLine("BOB", bob)).toMatch(/^1 USDC = Bs 6\.96 · official rate, ExchangeRate-API 11 Dec 2026 · CoinGecko \d{2}:\d{2}$/);
    expect(rateLine("BOB", { ...bob, stale: true })).toMatch(/the last rate read/);
    expect(officialRateNote("BOB", bob)).toBe("Official rate. Street rates in Bolivia can differ.");
    expect(officialRateNote("PYG", { ...bob, vs: "pyg" })).toBeNull();
    expect(officialRateNote("BOB", null)).toBeNull();
    // A feed currency without its feed half is not a rate.
    const { feed: _feed, ...halfRead } = bob;
    expect(rateLine("BOB", halfRead)).toBe("Shown in dollars only: the rate for bolivianos couldn't be read right now.");
  });
});

describe("usdcRate server read", () => {
  beforeEach(() => resetUsdcRateCache());
  type Route = { status?: number; body: unknown };
  const deps = (routes: { coingecko?: Route; feed?: Route }, now = Date.UTC(2026, 11, 11, 14, 2)): UsdcRateDeps & { urls: string[] } => {
    const urls: string[] = [];
    return {
      urls,
      env: {},
      now: () => now,
      fetch: (async (url: string) => {
        urls.push(url);
        const route = url === FX_FEED_URL ? routes.feed : routes.coingecko;
        if (!route) throw new Error("offline");
        const status = route.status ?? 200;
        return { ok: status === 200, status, json: async () => route.body };
      }) as unknown as UsdcRateDeps["fetch"],
    };
  };
  const feedOk = { body: { result: "success", time_last_update_utc: "Fri, 11 Dec 2026 00:02:31 +0000", rates: { BOB: 6.96, PYG: 7300 } } };

  it("reads USDC in the asked currency, with the time it read it", async () => {
    const d = deps({ coingecko: { body: { "usd-coin": { brl: 5.43 } } } });
    const rate = await readUsdcRate("brl", d);
    expect(rate).toEqual({ ok: true, vs: "brl", rate: 5.43, readAt: "2026-12-11T14:02:00.000Z", stale: false, source: "CoinGecko" });
    expect(d.urls[0]).toMatch(/\/simple\/price\?ids=usd-coin&vs_currencies=brl$/);
  });

  it("keeps the last good rate, marked stale, when CoinGecko fails", async () => {
    await readUsdcRate("eur", deps({ coingecko: { body: { "usd-coin": { eur: 0.95 } } } }));
    const later = await readUsdcRate("eur", deps({ coingecko: { status: 500, body: {} } }, Date.UTC(2026, 11, 11, 15)));
    expect(later).toMatchObject({ ok: true, rate: 0.95, stale: true });
    resetUsdcRateCache();
    expect(await readUsdcRate("ars", deps({ coingecko: { body: { "usd-coin": {} } } }))).toEqual({ ok: false, vs: "ars", reason: "CoinGecko's USDC price couldn't be read right now." });
  });

  it("computes BOB and PYG from the feed and CoinGecko, from fixed URLs", async () => {
    const d = deps({ coingecko: { body: { "usd-coin": { usd: 0.9998 } } }, feed: feedOk });
    const bob = await readUsdcRate("bob", d);
    expect(bob).toMatchObject({ ok: true, vs: "bob", stale: false, feed: { name: "ExchangeRate-API", usdRate: 6.96, usdcUsd: 0.9998, updatedDay: "2026-12-11" } });
    expect(bob.ok && bob.rate).toBeCloseTo(6.958608);
    expect(d.urls).toContain(FX_FEED_URL);
    expect(d.urls.some((u) => /vs_currencies=usd$/.test(u))).toBe(true);
    const pyg = await readUsdcRate("pyg", d);
    expect(pyg.ok && pyg.rate).toBeCloseTo(7298.54);
  });

  it("works in dollars only, with the reason, when either source is missing", async () => {
    expect(await readUsdcRate("bob", deps({ coingecko: { body: { "usd-coin": { usd: 1 } } } }))).toEqual({
      ok: false,
      vs: "bob",
      reason: "ExchangeRate-API's official rate couldn't be read right now.",
    });
    resetUsdcRateCache();
    expect(await readUsdcRate("bob", deps({ coingecko: { status: 500, body: {} }, feed: feedOk }))).toMatchObject({ ok: false, vs: "bob" });
    resetUsdcRateCache();
    expect(await readUsdcRate("pyg", deps({ coingecko: { body: { "usd-coin": { usd: 1 } } }, feed: { body: { result: "success", time_last_update_utc: "Fri, 11 Dec 2026 00:02:31 +0000", rates: {} } } }))).toEqual({
      ok: false,
      vs: "pyg",
      reason: "ExchangeRate-API has no official rate for that currency right now.",
    });
  });

  it("marks a BOB rate stale when a source fails after a good read", async () => {
    await readUsdcRate("bob", deps({ coingecko: { body: { "usd-coin": { usd: 1 } } }, feed: feedOk }));
    resetUsdcRateCache();
    // The reset drops everything, so read again, then fail both sources past the ten minutes.
    await readUsdcRate("bob", deps({ coingecko: { body: { "usd-coin": { usd: 1 } } }, feed: feedOk }));
    const later = await readUsdcRate("bob", deps({}, Date.UTC(2026, 11, 11, 16)));
    expect(later).toMatchObject({ ok: true, vs: "bob", rate: 6.96, stale: true });
    expect(rateLine("BOB", later)).toMatch(/the last rate read/);
  });
});
