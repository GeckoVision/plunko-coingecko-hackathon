import poolGuideData from "./data/seeker-pool-guide.json";
import lookalikeData from "./data/seeker-lookalikes.json";
import learnData from "./data/seeker-learn-examples.json";
import { hasUnusualLetters, symbolSkeleton } from "./confusables";
import { issuerAuthoritySentence, KNOWN_ISSUERS, knownIssuerForMint } from "./knownIssuers";
import type { Tr } from "./i18n/catalog";

/**
 * Every threshold a flag or a "can't tell" depends on, in one place, so a
 * label and the rule behind it cannot drift apart.
 */
export const THRESHOLDS = {
  /** Top-10 holders above this share of supply raise a concentration flag. */
  top10ConcentrationPct: 50,
  /** A CoinGecko trust score below this raises a flag. */
  lowTrustScore: 75,
  /** Pool liquidity above this is treated as a pricing error, not a fact. */
  implausibleLiquidityUsd: 5_000_000_000,
  /** Liquidity more than this many times 24h volume is treated as a pricing error. */
  implausibleLiquidityToVolume: 10_000,
} as const;

export type Protocol = "DLMM" | "DAMM v2";
export type Tone = "good" | "watch" | "unknown" | "info";
export type AuthorityState = "none" | "set" | "unknown";

export type SourceEntry = {
  source: string;
  fetched_at: string;
  status?: string;
};

export type SourceRef = {
  label: string;
  url?: string;
  fetchedAt?: string | null;
  status?: string | null;
};

export type TokenGuide = {
  side: "a" | "b";
  mint: string;
  symbol: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  tokenProgram: string | null;
  extensions: string | null;
  listed: boolean | null;
  trustScore: number | null;
  top10Pct: number | null;
  lookalikeCount: number | null;
};

export type PoolGuide = {
  address: string;
  protocol: Protocol;
  pair: string;
  tokenA: TokenGuide;
  tokenB: TokenGuide;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  binStep: number | null;
  baseFeePct: number | null;
  sources: Record<string, SourceEntry>;
  builtAt: string;
};

export type Flag = {
  key: string;
  label: string;
  detail: string;
  tone: Tone;
};

export type Verdict = {
  label: string;
  detail: string;
  tone: Tone;
};

export type LookalikeToken = {
  symbol: string;
  searchedSymbol: string;
  mint: string;
  name: string;
  rank: number | null;
  coingeckoCoinId: string | null;
  topPoolLiquidityUsd: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  tokenProgram: string | null;
  extensions: string | null;
  listed: boolean | null;
  trustScore: number | null;
  top10Pct: number | null;
  sameSymbolCount: number | null;
  sources: Record<string, SourceEntry>;
};

export type LearnCandle = {
  example: string;
  poolAddress: string;
  poolName: string;
  side: "a" | "b";
  tokenMint: string;
  day: string;
  // null means the source had no value for that day; never read it as zero.
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  symbol: string;
  sources: Record<string, SourceEntry>;
};

export type LearnSeries = {
  id: string;
  poolAddress: string;
  poolName: string;
  side: "a" | "b";
  tokenMint: string;
  symbol: string;
  candles: LearnCandle[];
  builtAt: string;
  sources: Record<string, SourceEntry>;
};

type RawRow = Record<string, string | null> & {
  _sources?: Record<string, SourceEntry>;
};

type RawDataset = {
  dataset: string;
  description: string;
  built_at: string;
  publisher: string;
  notes: string;
  row_count: number;
  rows: RawRow[];
};

const poolGuide = poolGuideData as unknown as RawDataset;
const lookalike = lookalikeData as unknown as RawDataset;
const learn = learnData as unknown as RawDataset;

export const DATASET_META = {
  publisher: poolGuide.publisher,
  builtAt: poolGuide.built_at,
  poolGuideDescription: poolGuide.description,
  lookalikeDescription: lookalike.description,
  learnDescription: learn.description,
  notes: poolGuide.notes,
  poolCount: poolGuide.row_count,
  lookalikeCount: lookalike.row_count,
  learnRowCount: learn.row_count,
  coinGeckoAttribution:
    "On-chain data provided by GeckoTerminal: the pool, token, trust-score, holder-concentration and chart snapshots, bundled by Plunko.",
};

export function parseNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseBoolean(value: string | null | undefined): boolean | null {
  if (value === "yes" || value === "true") return true;
  if (value === "no" || value === "false") return false;
  return null;
}

export function authorityState(value: string | null | undefined): AuthorityState {
  if (!value) return "unknown";
  const normalized = value.trim().toLowerCase();
  if (normalized === "none" || normalized === "disabled" || normalized === "null") return "none";
  return "set";
}

function tokenGuide(row: RawRow, side: "a" | "b"): TokenGuide {
  const prefix = `${side}_`;
  return {
    side,
    mint: row[`token_${prefix}mint`] ?? row[`${prefix}token_mint`] ?? "",
    symbol: row[`token_${prefix}symbol`] ?? row[`${prefix}token_symbol`] ?? "Unknown",
    mintAuthority: row[`${prefix}mint_authority`] ?? null,
    freezeAuthority: row[`${prefix}freeze_authority`] ?? null,
    tokenProgram: row[`${prefix}token_program`] ?? null,
    extensions: row[`${prefix}token_2022_extensions`] ?? null,
    listed: parseBoolean(row[`${prefix}coingecko_listed`]),
    trustScore: parseNumber(row[`${prefix}coingecko_trust_score`]),
    top10Pct: parseNumber(row[`${prefix}top10_holder_pct`]),
    lookalikeCount: parseNumber(row[`${prefix}lookalike_count`]),
  };
}

export const POOLS: PoolGuide[] = poolGuide.rows.map((row) => ({
  address: row.pool_address ?? "",
  protocol: row.pool_type === "DAMM v2" ? "DAMM v2" : "DLMM",
  pair: row.pair_name ?? "Unknown pair",
  tokenA: tokenGuide(row, "a"),
  tokenB: tokenGuide(row, "b"),
  liquidityUsd: parseNumber(row.liquidity_usd),
  volume24hUsd: parseNumber(row.volume_24h_usd),
  binStep: parseNumber(row.bin_step),
  baseFeePct: parseNumber(row.base_fee_pct),
  sources: row._sources ?? {},
  builtAt: poolGuide.built_at,
}));

export const POOL_BY_ADDRESS = new Map(POOLS.map((pool) => [pool.address, pool]));

export const LOOKALIKES: LookalikeToken[] = lookalike.rows.map((row) => ({
  symbol: row.symbol ?? "Unknown",
  searchedSymbol: row.searched_symbol ?? "Unknown",
  mint: row.mint ?? "",
  name: row.name ?? "Unknown token",
  rank: parseNumber(row.rank),
  coingeckoCoinId: row.coingecko_coin_id,
  topPoolLiquidityUsd: parseNumber(row.top_pool_liquidity_usd),
  mintAuthority: row.mint_authority ?? null,
  freezeAuthority: row.freeze_authority ?? null,
  tokenProgram: row.token_program ?? null,
  extensions: row.token_2022_extensions ?? null,
  listed: parseBoolean(row.coingecko_listed),
  trustScore: parseNumber(row.coingecko_trust_score),
  top10Pct: parseNumber(row.top10_holder_pct),
  sameSymbolCount: parseNumber(row.same_symbol_count),
  sources: row._sources ?? {},
}));

export const LOOKALIKE_SYMBOLS = Array.from(
  new Set(LOOKALIKES.map((token) => token.searchedSymbol)),
).sort();

const seriesMap = new Map<string, LearnCandle[]>();
for (const row of learn.rows) {
  const candle: LearnCandle = {
    example: row.example ?? "",
    poolAddress: row.pool_address ?? "",
    poolName: row.pool_name ?? "",
    side: row.side === "b" ? "b" : "a",
    tokenMint: row.token_mint ?? "",
    day: row.day ?? "",
    open: parseNumber(row.open_usd),
    high: parseNumber(row.high_usd),
    low: parseNumber(row.low_usd),
    close: parseNumber(row.close_usd),
    volume: parseNumber(row.volume_usd),
    symbol: row.token_symbol ?? "",
    sources: row._sources ?? {},
  };
  const key = `${candle.example}:${candle.side}`;
  const list = seriesMap.get(key) ?? [];
  list.push(candle);
  seriesMap.set(key, list);
}

export const LEARN_SERIES: LearnSeries[] = Array.from(seriesMap.entries()).map(
  ([key, candles]) => ({
    id: candles[0]?.example ?? key,
    poolAddress: candles[0]?.poolAddress ?? "",
    poolName: candles[0]?.poolName ?? "Unknown pool",
    side: candles[0]?.side ?? "a",
    tokenMint: candles[0]?.tokenMint ?? "",
    symbol: candles[0]?.symbol ?? "",
    candles: candles.sort((a, b) => a.day.localeCompare(b.day)),
    builtAt: learn.built_at,
    sources: candles[0]?.sources ?? {},
  }),
);

export const SOL_USDC_SERIES =
  LEARN_SERIES.find((series) => series.id === "sol-usdc-learn" && series.side === "a") ??
  LEARN_SERIES[0];

const MINUS = "\u2212";

/** The one place a money sign is written: U+2212, then $, then the absolute value. */
function signedMoney(value: number, body: string, plusForPositive = false): string {
  if (value < 0) return `${MINUS}$${body}`;
  if (plusForPositive && value > 0) return `+$${body}`;
  return `$${body}`;
}

const COMPACT_STEPS: [number, string][] = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "k"],
];

function usdBody(abs: number, compact: boolean): string {
  if (compact) {
    for (const [step, suffix] of COMPACT_STEPS) {
      if (abs >= step) return `${(abs / step).toFixed(1)}${suffix}`;
    }
  }
  return abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatUsd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Can't tell";
  return signedMoney(value, usdBody(Math.abs(value), compact));
}

/** Like formatUsd, with a "+" on gains: for differences, never for balances. */
export function formatSignedUsd(value: number | null | undefined, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Can't tell";
  return signedMoney(value, usdBody(Math.abs(value), compact), true);
}

export function formatAmount(value: number | null | undefined, maxDigits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Can't tell";
  if (value === 0) return "0";
  if (Math.abs(value) >= 1000) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  return value.toLocaleString("en-US", { maximumFractionDigits: maxDigits });
}

export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Can't tell";
  if (value === 0) return "$0";
  const abs = Math.abs(value);
  const digits = abs < 0.01 ? 6 : abs < 1 ? 4 : 2;
  return signedMoney(value, abs.toLocaleString("en-US", { maximumFractionDigits: digits }));
}

export function formatPercent(
  value: number | null | undefined,
  digits = 1,
  includeSign = false,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Can't tell";
  const sign = includeSign && value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

export function truncateAddress(address: string | null | undefined, size = 4): string {
  if (!address) return "Can't tell";
  if (address.length <= size * 2 + 3) return address;
  return `${address.slice(0, size)}…${address.slice(-size)}`;
}

export function formatDateTime(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "Can't tell";
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return "Can't tell";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** timeAgo's words in English (collected as en.sources.ago). */
export const AGO_WORDS = {
  justNow: "just now",
  minutes: (minutes: number) => `${minutes} min ago`,
  hours: (hours: number) => `${hours} hr ago`,
  days: (days: number) => `${days} days ago`,
  unknown: "time unknown",
};

export function timeAgo(value: string | number | null | undefined, t?: Tr): string {
  const words = t?.copy.sources.ago ?? AGO_WORDS;
  if (value === null || value === undefined) return words.unknown;
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return words.unknown;
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return words.justNow;
  if (seconds < 3600) return words.minutes(Math.floor(seconds / 60));
  if (seconds < 86400) return words.hours(Math.floor(seconds / 3600));
  return words.days(Math.floor(seconds / 86400));
}

export function sourceSummary(sources: Record<string, SourceEntry>): {
  sources: SourceRef[];
  oldest: string | null;
  newest: string | null;
} {
  const unique = new Map<string, SourceRef>();
  const times: string[] = [];
  for (const entry of Object.values(sources)) {
    if (!entry?.source) continue;
    if (entry.fetched_at) times.push(entry.fetched_at);
    if (!unique.has(entry.source)) {
      unique.set(entry.source, {
        label: entry.source,
        fetchedAt: entry.fetched_at,
        status: entry.status,
      });
    }
  }
  const sorted = times.sort();
  return {
    sources: Array.from(unique.values()),
    oldest: sorted[0] ?? null,
    newest: sorted[sorted.length - 1] ?? null,
  };
}

/** The facts a token check is built from, whether read live or from the snapshot. */
export type TokenFacts = {
  mint: string;
  symbol: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string | null;
  listed: boolean | null;
  trustScore: number | null;
  top10Pct: number | null;
  lookalikeCount: number | null;
};

export type TokenFlagOptions = {
  /** When the snapshot facts were built; labels say "as of" this date. */
  snapshotBuiltAt?: string;
  /** True when the authorities came from a live read rather than the snapshot. */
  authoritiesLive?: boolean;
  /** Keeps React keys unique when both sides of a pool share a symbol. */
  keyPrefix?: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "as of Dec 5, 2026", in UTC so every device prints the same date. */
export function asOfLabel(iso: string | null | undefined): string {
  if (!iso) return "date unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "date unknown";
  return `as of ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

type CanonicalToken = { symbol: string; mint: string };

/**
 * The original mint for a well-known ticker: the checked issuer list first,
 * then CoinGecko's top-ranked, listed row for each searched symbol.
 */
const CANONICAL_BY_SKELETON: Map<string, CanonicalToken> = (() => {
  const map = new Map<string, CanonicalToken>();
  for (const entry of KNOWN_ISSUERS) {
    map.set(symbolSkeleton(entry.symbol), { symbol: entry.symbol, mint: entry.mint });
  }
  for (const row of LOOKALIKES) {
    if (row.rank !== 1 || row.listed !== true || !row.mint) continue;
    const key = symbolSkeleton(row.searchedSymbol);
    if (!map.has(key)) map.set(key, { symbol: row.searchedSymbol, mint: row.mint });
  }
  return map;
})();

export function canonicalForSymbol(symbol: string): CanonicalToken | undefined {
  return CANONICAL_BY_SKELETON.get(symbolSkeleton(symbol));
}

export function isCanonicalMint(mint: string): boolean {
  if (knownIssuerForMint(mint)) return true;
  for (const entry of CANONICAL_BY_SKELETON.values()) if (entry.mint === mint) return true;
  return false;
}

/** Token-2022 extensions that change what a holder can do, with one plain line each. */
const RISKY_EXTENSIONS: Record<string, { label: string; detail: string }> = {
  permanentDelegate: {
    label: "has a permanent delegate",
    detail: "One key can move or burn this token out of any holder's account, without asking.",
  },
  transferHook: {
    label: "runs a program on every transfer",
    detail: "Each transfer calls a program the token's owner chose. That program can block a transfer.",
  },
  pausableConfig: {
    label: "can be paused",
    detail: "A key can pause every transfer of this token, so you could not sell or move it.",
  },
  transferFeeConfig: {
    label: "charges a fee on every transfer",
    detail: "Part of each transfer is held back as a fee, so the receiver gets less than was sent.",
  },
  nonTransferable: {
    label: "cannot be transferred",
    detail: "This token cannot be moved to another wallet once you hold it.",
  },
  defaultAccountState: {
    label: "starts new accounts frozen",
    detail: "A new account for this token can start frozen until its owner unfreezes it.",
  },
};

/** Extensions that only describe the token (name, logo); they change nothing for a holder. */
const QUIET_EXTENSIONS = new Set(["metadataPointer", "tokenMetadata"]);

export function parseExtensions(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "" && item.toLowerCase() !== "none");
}

/**
 * The one rule set for a token. The pool page, the token page and both
 * verdicts read from here, so a row and its verdict cannot disagree.
 */
export function tokenFlags(token: TokenFacts, options: TokenFlagOptions = {}): Flag[] {
  const flags: Flag[] = [];
  const symbol = token.symbol;
  const key = `${options.keyPrefix ?? ""}${symbol}`;
  const asOf = asOfLabel(options.snapshotBuiltAt ?? DATASET_META.builtAt);
  const authorityAsOf = options.authoritiesLive ? "" : ` (${asOf})`;
  const mint = authorityState(token.mintAuthority);
  const freeze = authorityState(token.freezeAuthority);
  const issuer = knownIssuerForMint(token.mint);
  const issuerSentence = issuer
    ? issuerAuthoritySentence(issuer, mint === "set", freeze === "set")
    : null;
  const mintExplained = Boolean(issuerSentence && issuer?.expectsMintAuthority);
  const freezeExplained = Boolean(issuerSentence && issuer?.expectsFreezeAuthority);
  const canonical = issuer !== undefined || isCanonicalMint(token.mint);

  const lookalike = canonicalForSymbol(symbol);
  const looksAltered = symbolSkeleton(symbol) !== symbol.toUpperCase() || hasUnusualLetters(symbol);
  if (lookalike && lookalike.mint !== token.mint && looksAltered) {
    flags.push({
      key: `${key}-impersonation`,
      label: `This is not ${lookalike.symbol}. Its name uses look-alike letters. Real ${lookalike.symbol} is ${truncateAddress(lookalike.mint, 4)}.`,
      detail: `The ticker is spelled with letters from another alphabet so it reads as ${lookalike.symbol}. The mint address is different from the real one.`,
      tone: "watch",
    });
  } else if (hasUnusualLetters(symbol)) {
    flags.push({
      key: `${key}-unusual`,
      label: "This name uses unusual letters",
      detail:
        "The ticker holds letters outside the plain Latin alphabet. Some can pass for a familiar ticker. Compare the mint address.",
      tone: "watch",
    });
  }

  if (issuerSentence) {
    flags.push({
      key: `${key}-issuer`,
      label: `${issuer?.issuer} holds the ${mintExplained && freezeExplained ? "mint and freeze keys" : mintExplained ? "mint key" : "freeze key"}${authorityAsOf}`,
      detail: issuerSentence,
      tone: "info",
    });
  }
  if (mint === "set" && !mintExplained) {
    flags.push({
      key: `${key}-mint`,
      label: `${symbol} can still be minted${authorityAsOf}`,
      detail: "The mint authority is still switched on. Someone with that key can create more tokens.",
      tone: "watch",
    });
  }
  if (freeze === "set" && !freezeExplained) {
    flags.push({
      key: `${key}-freeze`,
      label: `${symbol} can still be frozen${authorityAsOf}`,
      detail:
        "The freeze authority is still switched on. Someone with that key can freeze token accounts.",
      tone: "watch",
    });
  }
  if (token.top10Pct !== null && token.top10Pct > THRESHOLDS.top10ConcentrationPct) {
    const note = issuer?.concentrationNote;
    flags.push({
      key: `${key}-concentration`,
      label: `Top 10 hold ${formatPercent(token.top10Pct, 0)} of ${symbol} (${asOf})`,
      detail:
        note ??
        "A concentrated supply can move the price quickly if large holders buy or sell. It is a fact to understand, not proof of wrongdoing.",
      tone: note ? "info" : "watch",
    });
  }
  if (token.trustScore !== null && token.trustScore < THRESHOLDS.lowTrustScore) {
    flags.push({
      key: `${key}-trust`,
      label: `CoinGecko trust score ${formatPercent(token.trustScore, 1).replace("%", "")} / 100 (${asOf})`,
      detail:
        "CoinGecko gives this token a lower trust score. Treat the pool as something to research, not a shortcut.",
      tone: "watch",
    });
  }
  if (token.lookalikeCount !== null && token.lookalikeCount > 0) {
    const count = token.lookalikeCount;
    flags.push({
      key: `${key}-lookalike`,
      label: `${count} same-symbol token${count === 1 ? "" : "s"} found (${asOf})`,
      detail: canonical
        ? "Other tokens copy this ticker; this is the original mint."
        : "A familiar ticker does not prove it is the familiar token. Check the mint address before you swap or deposit.",
      tone: canonical ? "info" : "watch",
    });
  }
  if (token.listed === false) {
    flags.push({
      key: `${key}-unlisted`,
      label: `${symbol} is not CoinGecko-listed (${asOf})`,
      detail: "This token was not on CoinGecko's listed-token list when the snapshot was read.",
      tone: "info",
    });
  }
  const extensions = parseExtensions(token.extensions);
  const other: string[] = [];
  for (const extension of extensions) {
    const risky = RISKY_EXTENSIONS[extension];
    if (risky) {
      flags.push({
        key: `${key}-ext-${extension}`,
        label: `${symbol} ${risky.label}`,
        detail: `Token-2022 extension ${extension}. ${risky.detail}`,
        tone: "watch",
      });
    } else if (!QUIET_EXTENSIONS.has(extension)) {
      other.push(extension);
    }
  }
  if (other.length > 0) {
    flags.push({
      key: `${key}-extensions-other`,
      label: `${symbol} has other Token-2022 extensions`,
      detail: `Extensions found: ${other.join(", ")}. Read what they do before depositing.`,
      tone: "info",
    });
  }
  if (mint === "unknown" || freeze === "unknown" || token.top10Pct === null) {
    flags.push({
      key: `${key}-unknown`,
      label: `Some ${symbol} checks can't tell`,
      detail:
        "The snapshot is missing at least one authority or holder value. Plunko leaves it blank rather than pretending it is zero.",
      tone: "unknown",
    });
  }
  return flags;
}

/** Liquidity the app is willing to show. A figure that cannot be true becomes "Can't tell". */
export function poolLiquidity(pool: { liquidityUsd: number | null; volume24hUsd: number | null }): {
  value: number | null;
  note: string | null;
} {
  const liquidity = pool.liquidityUsd;
  if (liquidity === null) return { value: null, note: null };
  const volume = pool.volume24hUsd;
  const tooLarge = liquidity > THRESHOLDS.implausibleLiquidityUsd;
  const outOfScale =
    volume !== null && volume > 0 && liquidity / volume > THRESHOLDS.implausibleLiquidityToVolume;
  if (tooLarge || outOfScale) return { value: null, note: "the listed value looks wrong" };
  return { value: liquidity, note: null };
}

/** Authorities and extensions from a live mint read, laid over the snapshot when present. */
export type LiveTokenRead = {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string | null;
};

function sideFlags(
  token: TokenGuide,
  live: LiveTokenRead | null | undefined,
  options: TokenFlagOptions,
): Flag[] {
  if (!live) return tokenFlags(token, options);
  return tokenFlags(
    {
      ...token,
      mintAuthority: live.mintAuthority,
      freezeAuthority: live.freezeAuthority,
      extensions: live.extensions,
    },
    { ...options, authoritiesLive: true },
  );
}

export function poolFlags(
  pool: PoolGuide,
  live: { a?: LiveTokenRead | null; b?: LiveTokenRead | null } = {},
): Flag[] {
  const options = { snapshotBuiltAt: pool.builtAt };
  const sameSymbol = pool.tokenA.symbol === pool.tokenB.symbol;
  const flags = [
    ...sideFlags(pool.tokenA, live.a, { ...options, keyPrefix: sameSymbol ? "a:" : "" }),
    ...sideFlags(pool.tokenB, live.b, { ...options, keyPrefix: sameSymbol ? "b:" : "" }),
  ];
  if (poolLiquidity(pool).note) {
    flags.push({
      key: "pool-liquidity",
      label: "Liquidity: can't tell",
      detail: `The listed liquidity of ${formatUsd(pool.liquidityUsd, true)} looks wrong next to ${formatUsd(pool.volume24hUsd, true)} of daily volume, so Plunko does not show it as a fact.`,
      tone: "unknown",
    });
  }
  return flags;
}

export function verdictFromFlags(flags: Flag[]): Verdict {
  const watch = flags.filter((flag) => flag.tone === "watch").length;
  const unknown = flags.filter((flag) => flag.tone === "unknown").length;
  if (watch > 0) {
    return {
      label: "Worth a closer look",
      detail: `${watch} thing${watch === 1 ? "" : "s"} to understand before you put money in. This is not a recommendation.`,
      tone: "watch",
    };
  }
  if (unknown > 0) {
    return {
      label: "Some checks we can't tell",
      detail: "We found no red flags in the values we have, but some values are missing.",
      tone: "unknown",
    };
  }
  return {
    label: "No red flags found",
    detail: "The checks we can read did not flag a concern. That is not a guarantee or a recommendation.",
    tone: "good",
  };
}

export function poolVerdict(
  pool: PoolGuide,
  live: { a?: LiveTokenRead | null; b?: LiveTokenRead | null } = {},
): Verdict {
  return verdictFromFlags(poolFlags(pool, live));
}

export function tokenVerdict(token: TokenFacts, options: TokenFlagOptions = {}): Verdict {
  return verdictFromFlags(tokenFlags(token, options));
}

/** How an authority row reads. Unknown is never shown as switched off. */
export function authorityDisplay(
  value: string | null | undefined,
  heldByKnownIssuer = false,
): { label: string; tone: Tone } {
  const state = authorityState(value);
  if (state === "none") return { label: "Switched off", tone: "good" };
  if (state === "set") return { label: "Still on", tone: heldByKnownIssuer ? "info" : "watch" };
  return { label: "Can't tell", tone: "unknown" };
}

/**
 * DAMM v2 pools listed here launch with a fee scheduler, so the stored base fee
 * is the starting (cliff) fee, not today's fee.
 */
export function poolFeeLabel(pool: PoolGuide): { label: string; value: string; note: string | null } {
  const value = formatPercent(pool.baseFeePct, 2);
  if (pool.protocol === "DAMM v2") {
    return { label: "Starting fee", value, note: "may lower over time" };
  }
  return { label: "Base fee", value, note: null };
}

/** What tells sibling pools apart: short mints per side, bin step and pool address. */
export function poolSubtitle(pool: PoolGuide): { tokens: string; identity: string } {
  const tokens = `${pool.tokenA.symbol} ${truncateAddress(pool.tokenA.mint, 4)} · ${pool.tokenB.symbol} ${truncateAddress(pool.tokenB.mint, 4)}`;
  const address = `pool ${truncateAddress(pool.address, 4)}`;
  if (pool.protocol !== "DLMM") return { tokens, identity: address };
  const step = pool.binStep === null ? "can't tell" : String(pool.binStep);
  return { tokens, identity: `Bin step ${step} · ${address}` };
}

/** The highest-volume pool for a pair name, or undefined when none is listed. */
export function busiestPool(pair: string): PoolGuide | undefined {
  let best: PoolGuide | undefined;
  for (const pool of POOLS) {
    if (pool.pair !== pair || pool.volume24hUsd === null) continue;
    if (!best || pool.volume24hUsd > (best.volume24hUsd ?? -1)) best = pool;
  }
  return best;
}

export function poolSearchText(pool: PoolGuide): string {
  return `${pool.pair} ${pool.protocol} ${pool.address} ${pool.tokenA.symbol} ${pool.tokenB.symbol} ${pool.tokenA.mint} ${pool.tokenB.mint}`.toLowerCase();
}

export function lookalikeForMint(mint: string): LookalikeToken | undefined {
  return LOOKALIKES.find((token) => token.mint === mint);
}

export function lookalikeMatches(query: string): LookalikeToken[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  return LOOKALIKES.filter((token) =>
    `${token.symbol} ${token.name} ${token.mint} ${token.searchedSymbol} ${token.coingeckoCoinId ?? ""}`
      .toLowerCase()
      .includes(normalized),
  );
}

export const TOKEN_PROGRAM_LABELS: Record<string, string> = {
  "classic-spl-token": "Classic SPL Token",
  "token-2022": "Token-2022",
};

export function shortProgram(value: string | null): string {
  if (!value) return "Can't tell";
  return TOKEN_PROGRAM_LABELS[value] ?? value;
}

export type LpVsHoldExample = {
  depositUsd: number;
  startDay: string;
  endDay: string;
  /** Calendar days between the two closes: 30 daily closes span 29 days. */
  daySpan: number;
  startPrice: number;
  endPrice: number;
  tokenAmount: number;
  stableAmount: number;
  holdValueUsd: number;
  lpValueUsd: number;
  differenceUsd: number;
  differencePct: number;
};

function validClose(candle: LearnCandle | undefined): candle is LearnCandle & { close: number } {
  return candle !== undefined && candle.close !== null && Number.isFinite(candle.close) && candle.close > 0;
}

/**
 * A deliberately simple teaching example: a full-range constant-product LP
 * compared with holding the starting 50/50 basket. Fees are excluded, so this
 * shows the price-movement part before fees. It is not a forecast or advice.
 * Returns null when either end of the series has no close, rather than pricing
 * a missing day at zero.
 */
export function lpVsHoldExample(series: LearnSeries, depositUsd = 100): LpVsHoldExample | null {
  const first = series.candles[0];
  const last = series.candles[series.candles.length - 1];
  if (series.candles.length < 2 || !validClose(first) || !validClose(last)) return null;
  const tokenAmount = depositUsd / 2 / first.close;
  const stableAmount = depositUsd / 2;
  const holdValueUsd = tokenAmount * last.close + stableAmount;
  const k = tokenAmount * stableAmount;
  const lpValueUsd = 2 * Math.sqrt(k * last.close);
  const span = Math.round((Date.parse(last.day) - Date.parse(first.day)) / 86_400_000);
  return {
    depositUsd,
    startDay: first.day,
    endDay: last.day,
    daySpan: Number.isFinite(span) ? span : series.candles.length - 1,
    startPrice: first.close,
    endPrice: last.close,
    tokenAmount,
    stableAmount,
    holdValueUsd,
    lpValueUsd,
    differenceUsd: lpValueUsd - holdValueUsd,
    differencePct: ((lpValueUsd - holdValueUsd) / holdValueUsd) * 100,
  };
}

/** The last close in a series that has a value, or null. */
export function lastClose(series: LearnSeries): number | null {
  for (let index = series.candles.length - 1; index >= 0; index -= 1) {
    const candle = series.candles[index];
    if (validClose(candle)) return candle.close;
  }
  return null;
}

/** Closes for a chart, with missing days left out rather than drawn at zero. */
export function chartCloses(series: LearnSeries): number[] {
  return series.candles.filter(validClose).map((candle) => candle.close);
}
