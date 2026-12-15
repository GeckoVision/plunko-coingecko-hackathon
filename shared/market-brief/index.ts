// Every weekly brief Plunko ships. Add next week's file here; the server serves the newest week_of.
import { BRIEF_2026_12_12 } from "./2026-12-12";
import type { MarketBrief } from "./types";

export type { BriefSource, BriefTopic, MarketBrief } from "./types";

export const MARKET_BRIEFS: readonly MarketBrief[] = [BRIEF_2026_12_12];
