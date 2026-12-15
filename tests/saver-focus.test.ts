// Roast 1.0.7 (items 2, 8, 9; founder 12 Dec 2026): CoinGecko's "dollars vs your currency" up
// front on Home and on the country step, and the off-target pieces for a beginner saver gone: the
// "Crypto from zero" course and the pool-basics badge. The SOL line and SOL news are pinned in
// week-news.test.ts, the comparison in fx-compare.test.ts.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ASK_QUESTIONS } from "../shared/ask";
import { BADGES, LESSONS, SAVER_TRACKS, TRACKS, badgesFor, nextLessonId } from "../shared/lessons";
import { CATALOGS } from "../shared/i18n/catalog";
import { LOCALES } from "../shared/i18n/locale";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

describe("CoinGecko up front", () => {
  it("Home shows dollars vs your currency right under the balance, before quick start, the goal card and the money buttons", () => {
    const home = read("app/(tabs)/index.tsx");
    const money = home.indexOf("<MoneyHeader");
    const fx = home.indexOf("<DollarsVsLocalCard");
    expect(money).toBeGreaterThan(-1);
    expect(fx).toBeGreaterThan(money);
    // Seen on a Seeker (12 Dec 2026): below quick start it landed on the third screen.
    expect(fx).toBeLessThan(home.indexOf("<QuickStartCard"));
    expect(fx).toBeLessThan(home.indexOf("<GoalCard"));
    expect(fx).toBeLessThan(home.indexOf("<Button label={primary.label}"));
    expect(fx).toBeLessThan(home.indexOf("<SharedPotsCard"));
    expect(fx).toBeLessThan(home.indexOf("<ThisWeek"));
    // With a goal it sits under the balance; with none, under the dream preview, as before.
    expect(home).toMatch(/\{state\.goal \? <MoneyHeader country=\{state\.country\} \/> : null\}\s*(\{\/\*[^]*?\*\/\}\s*)?\{state\.goal \? <DollarsVsLocalCard country=\{state\.country\} \/> : null\}/);
    const noGoal = home.indexOf("<DreamPreviewCard");
    const second = home.indexOf("<DollarsVsLocalCard", fx + 1);
    expect(second).toBeGreaterThan(noGoal);
    expect(home.slice(noGoal, second)).not.toMatch(/<GoalCard/);
  });

  it("the country step shows the compact version for the picked country, through the same server route", () => {
    const step = read("app/onboarding.tsx");
    expect(step).toMatch(/<DollarsVsLocalCompact vs=\{fxCurrencyFor\(selected\)\} \/>/);
    const card = read("components/kobby/dollars-vs-local.tsx");
    expect(card.match(/trpc\.kobby\.\w+\.useQuery/g)).toEqual(["trpc.kobby.fxHistory.useQuery"]);
    // CoinGecko's credit with when it was read, on both versions; nothing shown on a failed read.
    expect(card.match(/<CoinGeckoAttribution detail=\{readLine\(data, t\)\} \/>/g)).toHaveLength(2);
    expect(card).toMatch(/if \(!result \|\| vs === null\) return null;/);
    expect(card).toMatch(/if \(vs === null \|\| \(!result && !pending\)\) return null;/);
  });
});

describe("off-target content for a beginner saver is gone", () => {
  it("no Crypto from zero course: no Start here track, no Bitcoin lessons", () => {
    expect(TRACKS.map((t) => t.id)).not.toContain("start");
    expect(SAVER_TRACKS).toEqual(["save"]);
    for (const id of ["what-crypto", "how-it-started", "what-bitcoin", "coins-tokens", "what-defi"]) expect(LESSONS.some((l) => l.id === id), id).toBe(false);
    expect(existsSync(join(root, "shared/lessons-start.ts"))).toBe(false);
    for (const locale of LOCALES) {
      const learn = JSON.stringify(Object.keys(CATALOGS[locale].learn.lessons)) + JSON.stringify(CATALOGS[locale].learn.tracks);
      expect(learn, locale).not.toMatch(/what-bitcoin|Crypto from zero|Cripto do zero|Cripto desde cero/i);
    }
  });

  it("the stablecoin lesson Ask links to is kept, first on the saver's path", () => {
    const link = ASK_QUESTIONS.find((q) => q.id === "what-usdc")?.action?.href;
    expect(link).toBe("/lesson/what-stablecoin");
    expect(nextLessonId([])).toBe("what-stablecoin");
    expect(LESSONS[0]).toMatchObject({ id: "what-stablecoin", number: 1, track: "save" });
  });

  it("no pool-basics badge, and no badge for the removed track", () => {
    const ids = BADGES.map((b) => b.id);
    expect(ids).not.toContain("first-words");
    expect(ids).not.toContain("first-steps");
    expect(badgesFor(LESSONS.map((l) => l.id))).toEqual(ids);
    for (const locale of LOCALES) expect(Object.keys(CATALOGS[locale].learn.badges).sort(), locale).toEqual([...ids].sort());
  });
});
