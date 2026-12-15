// Types for kobby.backtest, shared by the server and (later) the plan screens.
// A backtest buys each part once on the start day and holds it: no rebalancing.

/** keep = USDC held; kvault:<pubkey> = a Kamino Earn vault; coingecko:<coin-id> = a priced coin. */
export const KVAULT_ID = /^kvault:[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const COINGECKO_ID = /^coingecko:[a-z0-9-]{1,64}$/;
export const MAX_BACKTEST_PARTS = 3;
export const MAX_BACKTEST_USD = 100_000;
/** The furthest back a backtest may start, in days. */
export const MAX_BACKTEST_LOOKBACK_DAYS = 730;
export const MAX_PATH_POINTS = 120;

export type BacktestCurrency = "USD" | "BRL";

export interface BacktestPart {
  id: string;
  /** Whole percent; the parts sum to 100. */
  pct: number;
}

export interface BacktestInput {
  parts: BacktestPart[];
  amountUsd: number;
  /** YYYY-MM-DD, UTC. */
  start: string;
  /** YYYY-MM-DD, UTC. Defaults to today. */
  end?: string;
  currency: BacktestCurrency;
  /**
   * A dollar run only: also work out the "in reais" lines (the plan valued at Banco Central's
   * PTAX on the same dates, a 100% CDI CDB after income tax, and the dollar's range).
   */
  reais?: boolean;
}

/** A dollar backtest seen from Brazil. Every number is a past result on the run's own dates. */
export interface BacktestReais {
  /** The plan's return in reais: its dollar values converted at PTAX on the first and last day. */
  planReturnPct: number;
  /** A CDB at 100% of CDI over the same days, after income tax; null when the CDI series did not answer. */
  cdbNetReturnPct: number | null;
  /** The income-tax rate that hold length pays, in percent (22.5, 20, 17.5 or 15). */
  cdbTaxRatePct: number;
  /** PTAX (reais per dollar) on the first and last day, and its lowest and highest in between. */
  usdBrlStart: number;
  usdBrlEnd: number;
  usdBrlLow: number;
  usdBrlHigh: number;
  /** Reais per USDC at CoinGecko's price on the first and last day, when its BRL series answered. */
  usdcBrlStart?: number;
  usdcBrlEnd?: number;
  /** Whose rate planReturnPct used: CoinGecko's USDC in reais, or PTAX when CoinGecko did not answer. */
  fxSource?: "CoinGecko" | "Banco Central do Brasil";
}

export interface PathPoint {
  day: string;
  value: number;
}

export interface BacktestGap {
  source: string;
  /** First and last missing day. */
  from: string;
  to: string;
  days: number;
  /** true: carried forward from the last value; false: those days were left out. */
  filled: boolean;
}

export interface BacktestSource {
  label: string;
  url: string;
  fetchedAt: string;
}

export interface BacktestResult {
  start: string;
  end: string;
  /** Calendar days from start to end. */
  days: number;
  currency: BacktestCurrency;
  startValue: number;
  endValue: number;
  returnPct: number;
  /** The bottom of the largest fall from a previous high. */
  worst: { value: number; day: string; drawdownPct: number };
  path: PathPoint[];
  /** The same money held as USDC at CoinGecko's daily price, on the same days as `path`. */
  kept?: PathPoint[];
  parts: { id: string; pct: number; startValue: number; endValue: number; returnPct: number }[];
  /** BRL only: a CDB paying 100% of CDI, value after income tax if redeemed that day. */
  cdb?: { endValue: number; returnPct: number; path: PathPoint[] };
  /** USD runs asked with `reais: true`, when Banco Central's PTAX answered. */
  reais?: BacktestReais;
  sources: BacktestSource[];
  gaps: BacktestGap[];
  notes: string[];
  mode: "live" | "snapshot";
}
