import { HISTORY_DAYS, HISTORY_DISCLAIMER, HISTORY_WINDOWS, historyRatio, windowMove, type HistoryWindowId } from "./sol-history";
import { FULL_RANGE_DAILY_FEE } from "./strategies";

export type Weather = "sunny" | "breezy" | "stormy";
export type JarAmount = 25 | 100 | 500;

export const JAR_AMOUNTS: JarAmount[] = [25, 100, 500];
export const JAR_DAYS = HISTORY_DAYS;

/**
 * Each weather replays a real 30-day SOL window (CoinGecko daily closes): sunny is the
 * quietest month in the snapshot, breezy a month that dipped about 16% and came back, stormy
 * the steepest fall.
 */
export const JAR_WINDOW: Record<Weather, HistoryWindowId> = {
  sunny: "calm",
  breezy: "whipsaw",
  stormy: "slide",
};

/** The real dates and move behind a weather, e.g. "SOL went from $75.00 to $75.28 (+0.4%), ...". */
export function jarWindowLine(weather: Weather): string {
  return windowMove(HISTORY_WINDOWS[JAR_WINDOW[weather]]);
}

/**
 * Trading volume per weather, on the same scale as the Simulate scenarios: rougher weather
 * brings more swaps, so more tips. Daily tips = FULL_RANGE_DAILY_FEE x volume, about 9% to
 * 26% a year in simple terms. The prices are real; the tips are a teaching estimate.
 */
const VOLUME: Record<Weather, number> = {
  sunny: 0.6,
  breezy: 1.2,
  stormy: 1.8,
};

export interface JarDay {
  day: number;
  /** Price of the volatile coin relative to day 1 (1 = unchanged). */
  priceRatio: number;
  principal: number;
  fees: number;
  /** Change in the coins' value inside the jar, before fees. */
  priceChange: number;
  jarValue: number;
  holdValue: number;
  holdPriceChange: number;
  /** 0..1 visual fill, 40% on day 1 up to 90% on day 30. */
  fill: number;
}

export function priceRatioFor(weather: Weather, day: number): number {
  return historyRatio(JAR_WINDOW[weather], clampDay(day));
}

function clampDay(day: number) {
  return Math.max(1, Math.min(JAR_DAYS, Math.round(day)));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Simulates a 50/50 full-range pool. The jar is worth principal + fees + priceChange
 * where priceChange = pool value (before fees) minus principal. Holding the same two
 * coins is worth principal + holdPriceChange.
 */
export function simulateJar(weather: Weather, amount: JarAmount, dayInput: number): JarDay {
  const day = clampDay(dayInput);
  const r = priceRatioFor(weather, day);
  const poolBeforeFees = amount * Math.sqrt(r);
  const holdValue = (amount * (1 + r)) / 2;
  // Day 1 is the deposit day: no time has passed, so no tips yet.
  const fees = amount * FULL_RANGE_DAILY_FEE * VOLUME[weather] * (day - 1);
  const priceChange = poolBeforeFees - amount;
  return {
    day,
    priceRatio: r,
    principal: amount,
    fees: round2(fees),
    priceChange: round2(priceChange),
    jarValue: round2(amount + fees + priceChange),
    holdValue: round2(holdValue),
    holdPriceChange: round2(holdValue - amount),
    fill: 0.4 + (0.5 * (day - 1)) / (JAR_DAYS - 1),
  };
}

/** Leads with the money result against what was put in, then compares with holding. */
export function jarVerdict(d: JarDay): string {
  const change = round2(d.jarValue - d.principal);
  const lead =
    Math.abs(change) < 0.005
      ? `You'd have $${d.jarValue.toFixed(2)} from $${d.principal}, the same as you put in.`
      : `You'd have $${d.jarValue.toFixed(2)} from $${d.principal}, ${change > 0 ? "up" : "down"} $${Math.abs(change).toFixed(2)}.`;
  const diff = round2(d.jarValue - d.holdValue);
  const hold = `Holding the two coins would have left $${d.holdValue.toFixed(2)}`;
  if (Math.abs(diff) < 0.5) return `${lead} ${hold}, about the same: tips and price moves roughly cancelled out.`;
  if (diff > 0) return `${lead} ${hold}, so the jar is $${diff.toFixed(2)} ahead of holding: tips were bigger than what price moves took away.`;
  return `${lead} ${hold}, so holding is $${Math.abs(diff).toFixed(2)} ahead: price moves took away more than the tips added.`;
}

export const JAR_DISCLAIMER = HISTORY_DISCLAIMER;
