// The World economy section's source: the weekly brief Plunko writes from a Gecko data run
// (shared/market-brief, newest week_of wins). Read from the bundle, no network. A brief whose week
// began more than 10 days ago hides itself, so the screen never shows last month's "this week".
import { MARKET_BRIEFS, type MarketBrief } from "../../shared/market-brief";
import type { MarketBriefSource, WorldBrief } from "./news";

export const BRIEF_MAX_AGE_MS = 10 * 86_400_000;

/** The brief with the latest week_of; null when there is none or none carries a readable week. Pure. */
export function newestBrief(briefs: readonly MarketBrief[]): MarketBrief | null {
  let newest: MarketBrief | null = null;
  for (const brief of briefs) {
    if (!Number.isFinite(Date.parse(brief.week_of))) continue;
    if (!newest || brief.week_of > newest.week_of) newest = brief;
  }
  return newest;
}

/** The brief as the News screen takes it, or null when it is older than 10 days. Pure. */
export function freshBrief(brief: MarketBrief | null, now: number): WorldBrief | null {
  if (!brief) return null;
  const weekOf = Date.parse(`${brief.week_of}T00:00:00Z`);
  if (!Number.isFinite(weekOf) || now - weekOf > BRIEF_MAX_AGE_MS) return null;
  return { weekOf: brief.week_of, readAt: brief.read_at, topics: brief.topics };
}

export function marketBriefSource(briefs: readonly MarketBrief[] = MARKET_BRIEFS): MarketBriefSource {
  return {
    name: "Gecko",
    read: async (_deps, now) => freshBrief(newestBrief(briefs), now),
  };
}
