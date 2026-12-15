// The World economy section: the weekly brief Plunko writes from a Gecko data run, served from the
// bundle (shared/market-brief), hidden once stale, and its topics held to their own rules.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BRIEF_2026_12_12 } from "../shared/market-brief/2026-12-12";
import { MARKET_BRIEFS, type BriefTopic, type MarketBrief } from "../shared/market-brief";
import { LOCALES } from "../shared/i18n/locale";
import { BRIEF_MAX_AGE_MS, freshBrief, marketBriefSource, newestBrief } from "../server/services/market-brief";
import { getNews, pickBriefTopics, resetNewsCache, type NewsSection } from "../server/services/news";
import type { FetchLike } from "../server/services/trade-price";

const WEEK_OF = Date.parse("2026-12-12T00:00:00Z");
const DAY = 86_400_000;
// Every upstream down: only the brief, read from the bundle, can show.
const offline: FetchLike = async () => ({ ok: false, status: 500, json: async () => ({}) });
const deps = (now: number) => ({ fetch: offline, env: {}, now: () => now });

const topic = (id: string, sources: BriefTopic["sources"]): BriefTopic => ({
  id,
  title: { en: `${id} title`, "pt-BR": `${id} título`, es: `${id} título` },
  summary: { en: "Oil fell this week.", "pt-BR": "O petróleo caiu na semana.", es: "El petróleo cayó en la semana." },
  sources,
});
const good = { title: "Oil price falls to lowest since August", publisher: "BBC", date: "2026-12-11", url: "https://www.bbc.com/news/x" };

function world(sections: NewsSection[]) {
  const section = sections.find((s) => s.kind === "world");
  return section && section.kind === "world" ? section : null;
}

describe("World economy: the weekly brief", () => {
  beforeEach(() => {
    resetNewsCache();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the newest brief while fresh, all three topics, even with sources older than 7 days", async () => {
    // Nine days after week_of, the oldest source (8 Dec) is 13 days old: the 7-day item rule would drop it.
    for (const now of [WEEK_OF + 22 * 3_600_000, WEEK_OF + 9 * DAY]) {
      resetNewsCache();
      const section = world((await getNews(deps(now), [marketBriefSource()])).sections);
      expect(section, new Date(now).toISOString()).toMatchObject({ source: "Gecko", weekOf: "2026-12-12", readAt: "2026-12-12T22:13:21Z" });
      expect(section!.topics.map((t) => t.id)).toEqual(["quantum-scare", "solana-post-quantum", "oil"]);
      expect(section!.topics.every((t) => t.sources.length === 3)).toBe(true);
    }
  });

  it("hides itself once week_of is more than 10 days old", async () => {
    const stale = WEEK_OF + BRIEF_MAX_AGE_MS + 1;
    expect(await marketBriefSource().read(deps(stale), stale)).toBeNull();
    const news = await getNews(deps(stale), [marketBriefSource()]);
    expect(world(news.sections)).toBeNull();
    expect(freshBrief(BRIEF_2026_12_12, WEEK_OF + BRIEF_MAX_AGE_MS)).not.toBeNull();
  });

  it("the newest week_of wins", () => {
    const older: MarketBrief = { ...BRIEF_2026_12_12, week_of: "2026-12-05" };
    const newer: MarketBrief = { ...BRIEF_2026_12_12, week_of: "2026-12-19" };
    expect(newestBrief([older, newer, BRIEF_2026_12_12])?.week_of).toBe("2026-12-19");
    expect(newestBrief([])).toBeNull();
    expect(newestBrief(MARKET_BRIEFS)?.week_of).toBe("2026-12-12");
  });

  it("drops a topic with a non-https or advice-worded source, or with no source; keeps the sound ones", () => {
    const kept = pickBriefTopics([
      topic("ok", [good, { ...good, date: null, url: "https://www.bbc.com/news/y" }]),
      topic("plain-http", [good, { ...good, url: "http://www.bbc.com/news/z" }]),
      topic("advice", [{ ...good, title: "Why you should buy oil stocks now" }]),
      topic("no-sources", []),
      { ...topic("advice-summary", [good]), summary: { en: "Time to sell your coins.", "pt-BR": "Venda.", es: "Vende." } },
      { ...topic("sell-off-is-news", [good]), summary: { en: "A sharp sell-off.", "pt-BR": "Uma forte queda.", es: "Una fuerte caída." } },
      { ...topic("missing-language", [good]), title: { en: "Oil", "pt-BR": "", es: "Petróleo" } },
    ]);
    expect(kept.map((t) => t.id)).toEqual(["ok", "sell-off-is-news"]);
  });

  it("the shipped brief passes every rule as given: three topics, each language present", () => {
    expect(pickBriefTopics(BRIEF_2026_12_12.topics)).toHaveLength(3);
    for (const t of BRIEF_2026_12_12.topics) {
      expect(Object.keys(t.title).sort()).toEqual([...LOCALES].sort());
      expect(Object.keys(t.summary).sort()).toEqual([...LOCALES].sort());
      for (const locale of LOCALES) expect(t.summary[locale].length).toBeGreaterThan(40);
      for (const s of t.sources) expect(s.url).toMatch(/^https:\/\//);
    }
  });
});

describe("World economy: the screen", () => {
  const screen = readFileSync(new URL("../app/news.tsx", import.meta.url), "utf8");
  const worldBlock = screen.slice(screen.indexOf('section.kind === "world"'), screen.indexOf("const credits ="));
  const pricesBlock = screen.slice(screen.indexOf('section.kind === "prices"'), screen.indexOf('section.kind === "world"'));

  it("shows source titles as published, never through the catalog", () => {
    // A source has one title, not one per language, and the screen renders it as is.
    for (const t of BRIEF_2026_12_12.topics) for (const s of t.sources) expect(typeof s.title).toBe("string");
    expect(screen).toMatch(/\{source\.title\}/);
    expect(screen).toMatch(/topic\.summary\[t\.locale\]/);
    expect(screen).toMatch(/topic\.title\[t\.locale\]/);
    expect(worldBlock).toMatch(/NEWS\.worldOriginal/);
  });

  it("opens sources through openPublisher; no CoinGecko credit on this section, the prices keep theirs", () => {
    expect(screen).toMatch(/openPublisher\(source\.url\)/);
    expect(worldBlock).not.toMatch(/<CoinGeckoAttribution|COINGECKO_LOGO|"coingecko"/);
    expect(worldBlock).toMatch(/NEWS\.worldCredit\(stampLabel\(section\.readAt, t\.copy\.dates\)\)/);
    expect(pricesBlock).toMatch(/<CoinGeckoAttribution/);
  });
});
