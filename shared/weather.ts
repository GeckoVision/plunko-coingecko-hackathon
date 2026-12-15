import type { Weather } from "@/shared/jar";

export interface WeatherInfo {
  id: Weather;
  label: string;
  icon: "sunny-outline" | "partly-sunny-outline" | "thunderstorm-outline";
  headline: string;
  body: string;
}

export const WEATHER: Record<Weather, WeatherInfo> = {
  sunny: {
    id: "sunny",
    label: "Sunny",
    icon: "sunny-outline",
    headline: "Calm seas",
    body: "Prices moved gently over the last 30 days. In calm months like this, pools in the simulations mostly stayed in range.",
  },
  breezy: {
    id: "breezy",
    label: "Breezy",
    icon: "partly-sunny-outline",
    headline: "A little wind",
    body: "Prices drifted over the last 30 days. In months like this, some pools in the simulations slipped out of range.",
  },
  stormy: {
    id: "stormy",
    label: "Stormy",
    icon: "thunderstorm-outline",
    headline: "Rough water",
    body: "Prices swung a lot over the last 30 days. In months like this, pools in the simulations often ended up holding mostly one coin.",
  },
};

export const WEATHER_NOTE = "A description of the last 30 days, not a forecast.";

/**
 * Maps a 30-day price swing (percent) onto a mood. Returns null when we can't tell.
 * Show it as a mood only: never pick or highlight a strategy from today's weather.
 */
export function weatherFromSwing(swingPct: number | null): Weather | null {
  if (swingPct === null || !Number.isFinite(swingPct)) return null;
  const a = Math.abs(swingPct);
  if (a < 8) return "sunny";
  if (a < 20) return "breezy";
  return "stormy";
}

/** How many daily returns the weather reads: the last 30 days. */
export const WEATHER_WINDOW_DAYS = 30;

/**
 * The thresholds, stated once so the endpoint, the tests and any copy agree.
 * Realized volatility is the sample standard deviation of daily log returns, annualized with
 * sqrt(365) (SOL trades every day). The 30-day move can only make the weather rougher.
 *   sunny:  volatility < 50% a year and |move| < 15%
 *   breezy: volatility 50% to < 80% a year, or |move| 15% to < 30%
 *   stormy: volatility >= 80% a year, or |move| >= 30%
 */
export const WEATHER_THRESHOLDS = {
  breezyVolPct: 50,
  stormyVolPct: 80,
  breezyMovePct: 15,
  stormyMovePct: 30,
} as const;

export interface WeatherReading {
  state: Weather;
  /** Annualized realized volatility of daily log returns, percent, 1 decimal. */
  volatilityPct: number;
  /** Change from the first to the last close in the window, percent, 1 decimal. */
  movePct: number;
  /** Daily returns used (30 when the series is long enough). */
  days: number;
}

// `|| 0` turns -0 into 0.
const round1 = (value: number) => Math.round(value * 10) / 10 || 0;

/**
 * Daily closes (oldest first) -> the weather over the last 30 days. Uses the last 31 closes;
 * returns null with fewer than 11 closes or any close that is not a positive number.
 */
export function weatherFromSeries(closes: readonly number[]): WeatherReading | null {
  const window = closes.slice(-(WEATHER_WINDOW_DAYS + 1));
  if (window.length < 11 || window.some((close) => !Number.isFinite(close) || close <= 0)) return null;
  const returns: number[] = [];
  for (let index = 1; index < window.length; index++) returns.push(Math.log(window[index] / window[index - 1]));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  const volatilityPct = Math.sqrt(variance) * Math.sqrt(365) * 100;
  const movePct = (window[window.length - 1] / window[0] - 1) * 100;
  const move = Math.abs(movePct);
  const t = WEATHER_THRESHOLDS;
  const state: Weather =
    volatilityPct >= t.stormyVolPct || move >= t.stormyMovePct
      ? "stormy"
      : volatilityPct >= t.breezyVolPct || move >= t.breezyMovePct
        ? "breezy"
        : "sunny";
  return { state, volatilityPct: round1(volatilityPct), movePct: round1(movePct), days: returns.length };
}
