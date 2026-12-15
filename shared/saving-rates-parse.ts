// Where a saver's money can wait, as read from keyless public endpoints. Pure: the same parsers
// turn the raw evidence into the bundled snapshot (scripts/build-saving-rates.ts) and turn a live
// read into the same shape on the server (server/services/rates.ts). Upstream JSON is untrusted:
// every field is checked, and anything missing or malformed becomes null, which the app shows
// as "Can't tell". A null is never turned into 0.
//
// This file must not import the snapshot: the build script uses it to write that snapshot.

export const KAMINO_MAIN_MARKET = "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF";
export const KAMINO_USDC_RESERVE = "D6q6wuQSrifJKZYpR1M8R4YawnLDtDsMmWM1NbBmgJ59";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export const SOURCE_URLS = {
  kamino: `https://api.kamino.finance/kamino-market/${KAMINO_MAIN_MARKET}/reserves/metrics?env=mainnet-beta`,
  kaminoHistory: (start: string, end: string) =>
    `https://api.kamino.finance/kamino-market/${KAMINO_MAIN_MARKET}/reserves/${KAMINO_USDC_RESERVE}/metrics/history?env=mainnet-beta&start=${start}&end=${end}&frequency=day`,
  jupiter: "https://lite-api.jup.ag/lend/v1/earn/tokens",
  jito: "https://kobe.mainnet.jito.network/api/v1/stake_pool_stats",
} as const;

/** The body the Jito stats endpoint needs (POST): daily buckets over a date range. */
export function jitoRequestBody(start: string, end: string): string {
  return JSON.stringify({
    bucket_type: "Daily",
    range_filter: { start, end },
    sort_by: { field: "BlockTime", order: "Asc" },
  });
}

export interface KaminoDay {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  supplyApyPct: number | null;
  /** null where the API sent no rewards field (the first 30 days of the 6 Dec read). */
  rewardsApyPct: number | null;
  /** Borrowed ÷ supplied, both from the same row. */
  lentOutPct: number | null;
  /** What could be taken out that day (actualAvailableLiquidityUsd). */
  withdrawableUsd: number | null;
  protocolTakePct: number | null;
}

export interface KaminoUsdc {
  name: string;
  reserve: string;
  sourceUrl: string;
  fetchedAt: string;
  interestApyPct: number | null;
  /** The reserve endpoint has no rewards field; this is the latest history day's value. */
  rewardsApyPct: number | null;
  rewardsAsOf: string | null;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  lentOutPct: number | null;
  /** From the latest history day, so it carries that day. */
  withdrawableUsd: number | null;
  withdrawableAsOf: string | null;
  protocolTakePct: number | null;
  history: { sourceUrl: string; fetchedAt: string; start: string; end: string; days: KaminoDay[] };
}

export interface JupiterLendUsdc {
  name: string;
  sourceUrl: string;
  fetchedAt: string;
  interestApyPct: number | null;
  rewardsApyPct: number | null;
  totalApyPct: number | null;
  totalAssetsUsdc: number | null;
  withdrawableUsdc: number | null;
  /** Not in the response. Kept so the screen can say "Can't tell" rather than skip the row. */
  lentOutPct: null;
}

export interface JitoDay {
  day: string;
  apyPct: number | null;
}

export interface JitoSol {
  name: string;
  sourceUrl: string;
  fetchedAt: string;
  apyPct: number | null;
  apyAsOf: string | null;
  tvlSol: number | null;
  history: JitoDay[];
}

export interface SavingRates {
  dataset: "kobby-saving-rates";
  builtAt: string;
  fetchedAt: string;
  notes: string;
  kamino: KaminoUsdc;
  jupiter: JupiterLendUsdc;
  jito: JitoSol;
}

// ---- field readers ------------------------------------------------------------------------

function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function pct(fraction: number | null): number | null {
  return fraction === null ? null : fraction * 100;
}

function ratioPct(part: number | null, whole: number | null): number | null {
  if (part === null || whole === null || whole <= 0) return null;
  return (part / whole) * 100;
}

function dayOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})T/.exec(value);
  return match ? match[1] : null;
}

// ---- parsers ------------------------------------------------------------------------------

export type KaminoReserveNow = Pick<KaminoUsdc, "interestApyPct" | "suppliedUsd" | "borrowedUsd" | "lentOutPct">;

/** One reserve from `/kamino-market/{market}/reserves/metrics`. */
export function parseKaminoReserve(raw: unknown, reserve: string): KaminoReserveNow {
  const rows = Array.isArray(raw) ? raw : [];
  const row = rows.map(obj).find((r) => r?.reserve === reserve) ?? null;
  const supplied = num(row?.totalSupply);
  const borrowed = num(row?.totalBorrow);
  return {
    interestApyPct: pct(num(row?.supplyApy)),
    suppliedUsd: num(row?.totalSupplyUsd),
    borrowedUsd: num(row?.totalBorrowUsd),
    lentOutPct: ratioPct(borrowed, supplied),
  };
}

/** `/reserves/{reserve}/metrics/history?frequency=day`, oldest day first. */
export function parseKaminoHistory(raw: unknown): KaminoDay[] {
  const list = obj(raw)?.history;
  if (!Array.isArray(list)) return [];
  const byDay = new Map<string, KaminoDay>();
  for (const entry of list) {
    const row = obj(entry);
    const day = dayOf(row?.timestamp);
    const m = obj(row?.metrics);
    if (!day || !m) continue;
    byDay.set(day, {
      day,
      supplyApyPct: pct(num(m.supplyInterestAPY)),
      rewardsApyPct: "supplyRewardsApy" in m ? pct(num(m.supplyRewardsApy)) : null,
      lentOutPct: ratioPct(num(m.totalBorrows), num(m.totalSupply)),
      withdrawableUsd: num(m.actualAvailableLiquidityUsd),
      protocolTakePct: pct(num(m.protocolTakeRate)),
    });
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** jlUSDC from `lite-api.jup.ag/lend/v1/earn/tokens`. Rates arrive in basis points (302 = 3.02%). */
export function parseJupiterLendUsdc(raw: unknown): Omit<JupiterLendUsdc, "name" | "sourceUrl" | "fetchedAt"> {
  const rows = Array.isArray(raw) ? raw.map(obj) : [];
  const row = rows.find((r) => r?.symbol === "jlUSDC" && obj(r?.asset)?.address === USDC_MINT) ?? null;
  const decimals = num(row?.decimals);
  const scale = decimals === null ? null : 10 ** decimals;
  const units = (value: unknown) => {
    const n = num(value);
    return n === null || scale === null ? null : n / scale;
  };
  const bps = (value: unknown) => {
    const n = num(value);
    return n === null ? null : n / 100;
  };
  return {
    interestApyPct: bps(row?.supplyRate),
    rewardsApyPct: bps(row?.rewardsRate),
    totalApyPct: bps(row?.totalRate),
    totalAssetsUsdc: units(row?.totalAssets),
    withdrawableUsdc: units(obj(row?.liquiditySupplyData)?.withdrawable),
    lentOutPct: null,
  };
}

const LAMPORTS_PER_SOL = 1_000_000_000;

/** The Jito stake pool stats (POST, daily buckets). */
export function parseJitoStats(raw: unknown): Pick<JitoSol, "apyPct" | "apyAsOf" | "tvlSol" | "history"> {
  const root = obj(raw);
  const series = (key: string) => (Array.isArray(root?.[key]) ? (root?.[key] as unknown[]).map(obj) : []);
  const history: JitoDay[] = [];
  for (const point of series("apy")) {
    const day = dayOf(point?.date);
    if (day) history.push({ day, apyPct: pct(num(point?.data)) });
  }
  history.sort((a, b) => a.day.localeCompare(b.day));
  const last = history[history.length - 1] ?? null;
  const tvl = series("tvl");
  const lastTvl = num(tvl[tvl.length - 1]?.data);
  return {
    apyPct: last?.apyPct ?? null,
    apyAsOf: last?.day ?? null,
    tvlSol: lastTvl === null ? null : lastTvl / LAMPORTS_PER_SOL,
    history,
  };
}

// ---- assembly -----------------------------------------------------------------------------

export interface RawRates {
  kaminoReserves: unknown;
  kaminoHistory: unknown;
  jupiterTokens: unknown;
  jitoStats: unknown;
}

/** The 90 days that end at (and exclude) `end`, as the ISO strings the history URL takes. */
export function historyWindow(end: Date): { start: string; end: string } {
  const endDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  const startDay = new Date(endDay.getTime() - 90 * 86_400_000);
  const iso = (d: Date) => d.toISOString().replace(".000Z", "Z");
  return { start: iso(startDay), end: iso(endDay) };
}

export function buildKamino(
  reserves: unknown,
  history: unknown,
  fetchedAt: string,
  window: { start: string; end: string },
): KaminoUsdc {
  const now = parseKaminoReserve(reserves, KAMINO_USDC_RESERVE);
  const days = parseKaminoHistory(history);
  const last = days[days.length - 1] ?? null;
  return {
    name: "Kamino Lend USDC, main market",
    reserve: KAMINO_USDC_RESERVE,
    sourceUrl: SOURCE_URLS.kamino,
    fetchedAt,
    ...now,
    rewardsApyPct: last?.rewardsApyPct ?? null,
    rewardsAsOf: last && last.rewardsApyPct !== null ? last.day : null,
    withdrawableUsd: last?.withdrawableUsd ?? null,
    withdrawableAsOf: last && last.withdrawableUsd !== null ? last.day : null,
    protocolTakePct: last?.protocolTakePct ?? null,
    history: {
      sourceUrl: SOURCE_URLS.kaminoHistory(window.start, window.end),
      fetchedAt,
      start: window.start,
      end: window.end,
      days,
    },
  };
}

export function buildJupiter(tokens: unknown, fetchedAt: string): JupiterLendUsdc {
  return { name: "Jupiter Lend jlUSDC", sourceUrl: SOURCE_URLS.jupiter, fetchedAt, ...parseJupiterLendUsdc(tokens) };
}

export function buildJito(stats: unknown, fetchedAt: string): JitoSol {
  return { name: "JitoSOL", sourceUrl: SOURCE_URLS.jito, fetchedAt, ...parseJitoStats(stats) };
}

// ---- reading the series -------------------------------------------------------------------

/** The day the largest share of the pool was lent out: when taking money out is hardest. */
export function peakLentOut(days: KaminoDay[]): KaminoDay | null {
  let peak: KaminoDay | null = null;
  for (const d of days) {
    if (d.lentOutPct === null) continue;
    if (!peak || (peak.lentOutPct ?? -1) < d.lentOutPct) peak = d;
  }
  return peak;
}

export function seriesRange(values: (number | null)[]): { min: number; max: number } | null {
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return null;
  return { min: Math.min(...known), max: Math.max(...known) };
}
