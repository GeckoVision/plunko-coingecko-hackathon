// kobby.backtest: buy each part on the start day, hold it, and value it every day on real
// series. Three fixed hosts only (Kamino, CoinGecko, BCB); nothing from the client becomes a
// host, and the only client text that reaches a URL path is an id that matched an allowlist.
// Every price is CoinGecko's (founder, 9 Dec 2026): USDC held and the vaults are valued at
// USDC's daily CoinGecko price in dollars (a vault = Kamino's USDC per share x that price), and a
// run in reais uses CoinGecko's USDC price in reais. Kamino is still credited for the vault
// growth, Banco Central for CDI and for PTAX, which stays the official reference (and the
// fallback when CoinGecko's BRL series does not answer). CoinGecko reads go through the shared
// client (coingecko-client.ts): the key travels in a header, never in a URL, a log line or a result.
import { z } from "zod";

import {
  COINGECKO_ID,
  KVAULT_ID,
  MAX_BACKTEST_LOOKBACK_DAYS,
  MAX_BACKTEST_PARTS,
  MAX_BACKTEST_USD,
  type BacktestInput,
  type BacktestReais,
  type BacktestResult,
  type BacktestSource,
  type PathPoint,
} from "../../shared/backtest";
import { DROP } from "../../shared/drop-replays";
import { redactForLog, UserFacingError } from "../_core/errors";
import { base58ByteLength } from "../routers/validation";
import {
  alignDaily,
  buyAndHold,
  cdbIncomeTaxRate,
  cdbNetReturnPct,
  cdbPath,
  dayFromIndex,
  dayIndex,
  daysBetween,
  downsample,
  fxRange,
  maxDrawdown,
  reaisReturnPct,
  returnPct,
  roundMoney,
  roundPct,
  sumColumns,
  toDaily,
  valueOnOrBefore,
  type SeriesInput,
} from "./backtest-math";
import { cached } from "./cache";
import { coinGeckoGet } from "./coingecko-client";
import type { FetchLike } from "./trade-price";

export class BacktestError extends UserFacingError {}
class UpstreamError extends Error {}

export interface BacktestDeps {
  fetch: FetchLike;
  env: Readonly<Record<string, string | undefined>>;
  now: Date;
}

const KAMINO = "https://api.kamino.finance";
const BCB = "https://api.bcb.gov.br";
const ALLOWED_HOSTS = new Set(["api.kamino.finance", "api.bcb.gov.br"]);
const TIMEOUT_MS = 15_000;
export const BACKTEST_TTL_MS = 60 * 60_000;
/** Crypto series: up to 3 missing days in a row are carried forward. */
const MAX_GAP_DAYS = 3;
/** BCB series skip weekends and holidays (Carnival makes 4). */
const MAX_BCB_GAP_DAYS = 4;
/** Fetch a few days before the start so its first days can carry a value forward. */
const LEAD_DAYS = 5;

// ---------- input ----------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (value: string) => DATE.test(value) && dayFromIndex(dayIndex(value)) === value;

const partId = z
  .string()
  .max(64)
  .refine(
    (id) =>
      id === "keep" ||
      COINGECKO_ID.test(id) ||
      (KVAULT_ID.test(id) && base58ByteLength(id.slice("kvault:".length)) === 32),
    { message: "Unknown part. Use keep, kvault:<vault address> or coingecko:<coin id>." },
  );

/** The zod schema for kobby.backtest. `now` is read per request so "2 years ago" moves with it. */
export function backtestInputSchema(now: () => Date = () => new Date()) {
  return z
    .object({
      parts: z
        .array(z.object({ id: partId, pct: z.number().int().min(1).max(100) }).strict())
        .min(1)
        .max(MAX_BACKTEST_PARTS),
      amountUsd: z.number().min(1).max(MAX_BACKTEST_USD),
      start: z.string().refine(validDay, { message: "Start must be a date like 2026-01-31." }),
      end: z.string().refine(validDay, { message: "End must be a date like 2026-01-31." }).optional(),
      currency: z.enum(["USD", "BRL"]),
      reais: z.boolean().optional(),
    })
    .strict()
    .superRefine((input, ctx) => {
      const total = input.parts.reduce((sum, part) => sum + part.pct, 0);
      if (total !== 100) ctx.addIssue({ code: "custom", path: ["parts"], message: "The parts must add up to 100%." });
      if (new Set(input.parts.map((part) => part.id)).size !== input.parts.length) {
        ctx.addIssue({ code: "custom", path: ["parts"], message: "Each part may appear once." });
      }
      if (!validDay(input.start) || (input.end && !validDay(input.end))) return;
      const today = dayIndex(now().toISOString().slice(0, 10));
      const start = dayIndex(input.start);
      const end = input.end ? dayIndex(input.end) : today;
      if (start < today - MAX_BACKTEST_LOOKBACK_DAYS) {
        ctx.addIssue({ code: "custom", path: ["start"], message: "A backtest can start at most 2 years ago." });
      }
      if (end > today) ctx.addIssue({ code: "custom", path: ["end"], message: "End can't be in the future." });
      if (start >= end) ctx.addIssue({ code: "custom", path: ["start"], message: "Start must be before end." });
    });
}

// ---------- sources ----------

interface Series {
  points: PathPoint[];
  source: BacktestSource;
  snapshot: boolean;
  /** Said in the notes when this series stood in for one that did not answer. */
  fallbackNote?: string;
}

async function getJson(deps: BacktestDeps, url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) throw new UpstreamError("host not allowed");
  const response = await deps.fetch(url, {
    headers: { accept: "application/json", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new UpstreamError(`upstream status ${response.status}`);
  return response.json();
}

const stamp = (deps: BacktestDeps) => deps.now.toISOString().replace(/\.\d{3}Z$/, "Z");
const shift = (day: string, by: number) => dayFromIndex(dayIndex(day) + by);

async function kaminoVault(deps: BacktestDeps, vault: string, start: string, end: string): Promise<Series> {
  const url = `${KAMINO}/kvaults/vaults/${vault}/metrics/history?start=${shift(start, -LEAD_DAYS)}&end=${shift(end, 1)}`;
  const rows = await getJson(deps, url);
  if (!Array.isArray(rows)) throw new UpstreamError("vault history is not a list");
  // tokensPerShare is USDC per share, so the vault is valued like "keep": 1 USDC = $1.
  // sharePrice is the same in USD and carries USDC's own price noise.
  const points = toDaily(
    rows.map((row: { timestamp?: unknown; tokensPerShare?: unknown }) => ({
      t: Date.parse(String(row?.timestamp)),
      value: Number(row?.tokensPerShare),
    })),
  );
  if (points.length === 0) throw new BacktestError("backtestNoVaultHistory");
  return {
    points,
    source: { label: `Kamino Earn vault ${vault.slice(0, 4)}…${vault.slice(-4)} (USDC per share)`, url, fetchedAt: stamp(deps) },
    snapshot: false,
  };
}

/** A coin's daily CoinGecko price in dollars or reais (market_chart/range), through the shared client. */
async function coinGecko(deps: BacktestDeps, coin: string, start: string, end: string, vs: "usd" | "brl" = "usd"): Promise<Series> {
  const from = dayIndex(shift(start, -LEAD_DAYS)) * 86_400;
  const to = dayIndex(shift(end, 1)) * 86_400;
  let body: { prices?: unknown };
  try {
    body = (await coinGeckoGet(deps, `/coins/${coin}/market_chart/range`, { vs_currency: vs, from: String(from), to: String(to) }, TIMEOUT_MS)) as { prices?: unknown };
  } catch (error) {
    throw new UpstreamError(error instanceof Error ? error.message : "CoinGecko failed");
  }
  if (!Array.isArray(body?.prices)) throw new UpstreamError("no prices in the response");
  const points = toDaily(body.prices.map((row: unknown) => ({ t: Number((row as unknown[])?.[0]), value: Number((row as unknown[])?.[1]) })));
  if (points.length === 0) throw new UpstreamError("empty price history");
  return {
    points,
    source: { label: `CoinGecko ${coin} daily price (${vs.toUpperCase()})`, url: `https://www.coingecko.com/en/coins/${coin}`, fetchedAt: stamp(deps) },
    snapshot: false,
  };
}

/**
 * When CoinGecko's USDC series does not answer, USDC is valued at $1, the way it was before, and
 * the notes say so. It is never credited to CoinGecko (no source, no read time).
 */
function usdcAtOneDollar(start: string, end: string): Series {
  return { ...flat(start, end), snapshot: true, fallbackNote: "CoinGecko's USDC price didn't answer, so USDC is valued at $1 in this run." };
}

const brDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

async function bcbSeries(deps: BacktestDeps, code: 1 | 12, start: string, end: string): Promise<Series> {
  const url = `${BCB}/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${brDate(shift(start, -LEAD_DAYS))}&dataFinal=${brDate(end)}`;
  const rows = await getJson(deps, url);
  if (!Array.isArray(rows)) throw new UpstreamError("BCB answer is not a list");
  const points: PathPoint[] = [];
  for (const row of rows as { data?: unknown; valor?: unknown }[]) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(row?.data));
    const value = Number(row?.valor);
    if (match && Number.isFinite(value)) points.push({ day: `${match[3]}-${match[2]}-${match[1]}`, value });
  }
  if (points.length === 0) throw new UpstreamError("empty BCB series");
  const label = code === 1 ? "BCB PTAX USD/BRL (SGS 1)" : "BCB CDI daily rate (SGS 12)";
  return { points, source: { label, url, fetchedAt: stamp(deps) }, snapshot: false };
}

function flat(start: string, end: string): Series {
  const points: PathPoint[] = [];
  for (let index = dayIndex(start) - LEAD_DAYS; index <= dayIndex(end); index++) points.push({ day: dayFromIndex(index), value: 1 });
  return { points, source: { label: "USDC held (valued at $1)", url: "https://www.circle.com/usdc", fetchedAt: "" }, snapshot: false };
}

/** The bundled 6 Dec CoinGecko snapshot: SOL in USD, and the BRL/USD rate implied by its two closes. */
function snapshot(kind: "solana" | "fx"): Series | null {
  const { t, usd, brl } = DROP.solDaily;
  const points = t.map((day, index) => ({ day, value: kind === "solana" ? usd[index] : brl[index] / usd[index] }));
  const label =
    kind === "solana"
      ? `CoinGecko solana daily price (USD), bundled snapshot of ${DROP.fetchedAt.slice(0, 10)}`
      : `USD/BRL implied by CoinGecko SOL closes, bundled snapshot of ${DROP.fetchedAt.slice(0, 10)}`;
  return { points, source: { label, url: "https://www.coingecko.com/en/coins/solana", fetchedAt: DROP.fetchedAt }, snapshot: true };
}

async function live(name: string, key: string, load: () => Promise<Series>, fallback: Series | null): Promise<Series> {
  try {
    return await cached(`backtest:${key}`, BACKTEST_TTL_MS, load);
  } catch (error) {
    if (error instanceof BacktestError) throw error;
    console.warn(`[kobby] backtest: ${name} failed: ${redactForLog(error instanceof Error ? error.message : String(error))}`);
    if (fallback) return fallback;
    throw new BacktestError("backtestHistoryUnread", { name });
  }
}

function loadPart(deps: BacktestDeps, id: string, start: string, end: string): Promise<Series> {
  if (id === "keep") return Promise.resolve(flat(start, end));
  const [kind, ref] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  const range = `${start}:${end}`;
  if (kind === "kvault") return live(`vault ${ref.slice(0, 4)}…`, `${id}:${range}`, () => kaminoVault(deps, ref, start, end), null);
  return live(ref, `${id}:${range}`, () => coinGecko(deps, ref, start, end), ref === "solana" ? snapshot("solana") : null);
}

// ---------- the backtest ----------

export async function runBacktest(input: BacktestInput, deps: BacktestDeps): Promise<BacktestResult> {
  const start = input.start;
  const end = input.end ?? deps.now.toISOString().slice(0, 10);
  const brl = input.currency === "BRL";
  const range = `${start}:${end}`;

  // A dollar run asked for the "in reais" lines reads the same two Banco Central series, but
  // never fails or changes because of them: no snapshot stands in, and a miss only drops the lines.
  const reaisView = !brl && input.reais === true;
  const [parts, usdcUsd, usdcBrl, cdi, ptax] = await Promise.all([
    Promise.all(input.parts.map((part) => loadPart(deps, part.id, start, end))),
    live("USDC", `usdc-usd:${range}`, () => coinGecko(deps, "usd-coin", start, end, "usd"), usdcAtOneDollar(start, end)),
    brl || reaisView ? live("USDC in reais", `usdc-brl:${range}`, () => coinGecko(deps, "usd-coin", start, end, "brl"), null).catch(() => null) : null,
    brl || reaisView ? live("CDI", `bcb12:${range}`, () => bcbSeries(deps, 12, start, end), null).catch(() => null) : null,
    // PTAX: the official reference in the reais view, and the fallback rate for a run in reais.
    reaisView || brl ? live("the dollar rate", `bcb1:${range}`, () => bcbSeries(deps, 1, start, end), null).catch(() => null) : null,
  ]);
  // A run in reais: CoinGecko's USDC in reais per USDC in dollars, else PTAX, else the snapshot.
  const fx: Series | null = brl ? (usdcBrl && !usdcUsd.snapshot ? null : (ptax ?? snapshot("fx"))) : null;
  const cgFx = brl && usdcBrl && !usdcUsd.snapshot;

  const series: SeriesInput[] = input.parts.map((part, index) => ({ label: part.id, points: parts[index].points, maxGap: MAX_GAP_DAYS }));
  series.push({ label: "usdc-usd", points: usdcUsd.points, maxGap: MAX_GAP_DAYS });
  if (cgFx && usdcBrl) series.push({ label: "usdc-brl", points: usdcBrl.points, maxGap: MAX_GAP_DAYS });
  else if (reaisView && usdcBrl && !usdcUsd.snapshot) series.push({ label: "usdc-brl", points: usdcBrl.points, maxGap: MAX_GAP_DAYS, reportFilled: false });
  if (fx) series.push({ label: "usd-brl", points: fx.points, maxGap: MAX_BCB_GAP_DAYS, reportFilled: false });
  const aligned = alignDaily(series, start, end);
  if (aligned.days.length < 2) {
    throw new BacktestError("backtestTooShort");
  }

  const usdc = aligned.values["usdc-usd"];
  const cgRate = aligned.values["usdc-brl"] ? aligned.values["usdc-brl"].map((brlPrice, index) => brlPrice / usdc[index]) : null;
  const rate = cgFx && cgRate ? cgRate : fx ? aligned.values["usd-brl"] : aligned.days.map(() => 1);
  // USDC held and the vaults (USDC per share) are worth USDC's CoinGecko price that day; a coin
  // part is already priced in dollars by CoinGecko.
  const priced = (id: string) => (id === "keep" || id.startsWith("kvault:") ? aligned.values[id].map((units, index) => units * usdc[index]) : aligned.values[id]);
  const columns = input.parts.map((part) =>
    buyAndHold(priced(part.id), (input.amountUsd * part.pct) / 100).map((usd, index) => usd * rate[index]),
  );
  const total = sumColumns(columns);
  const worst = maxDrawdown(total);
  const path = total.map((value, index) => ({ day: aligned.days[index], value: roundMoney(value) }));
  // "Kept as dollars": the same money held as USDC, at CoinGecko's price (a depeg would show).
  const keptFull = buyAndHold(usdc, input.amountUsd).map((usd, index) => ({ day: aligned.days[index], value: roundMoney(usd * rate[index]) }));
  const first = aligned.days[0];
  const last = aligned.days[aligned.days.length - 1];

  const notes: string[] = [];
  if (first !== start) notes.push(`Not every part has data on ${start}; the backtest starts on ${first}.`);
  if (last !== end) notes.push(`Not every part has data on ${end}; the backtest ends on ${last}.`);
  let reais: BacktestReais | undefined;
  if (reaisView) {
    const fxStart = ptax ? valueOnOrBefore(ptax.points, first, MAX_BCB_GAP_DAYS) : null;
    const fxEnd = ptax ? valueOnOrBefore(ptax.points, last, MAX_BCB_GAP_DAYS) : null;
    // The reais the saver sees: USDC at CoinGecko's price in reais. PTAX stays the official reference.
    const cgStart = cgRate ? cgRate[0] : null;
    const cgEnd = cgRate ? cgRate[cgRate.length - 1] : null;
    if (ptax && fxStart !== null && fxEnd !== null) {
      const band = fxRange(ptax.points, first, last, fxStart);
      const useCg = cgStart !== null && cgEnd !== null;
      reais = {
        planReturnPct: roundPct(reaisReturnPct(total[0], total[total.length - 1], useCg ? cgStart : fxStart, useCg ? cgEnd : fxEnd)),
        ...(useCg ? { usdcBrlStart: cgStart, usdcBrlEnd: cgEnd } : {}),
        fxSource: useCg ? "CoinGecko" : "Banco Central do Brasil",
        cdbNetReturnPct: cdi ? roundPct(cdbNetReturnPct(aligned.days, cdi.points)) : null,
        cdbTaxRatePct: cdbIncomeTaxRate(daysBetween(first, last)) * 100,
        usdBrlStart: fxStart,
        usdBrlEnd: fxEnd,
        usdBrlLow: band.low,
        usdBrlHigh: band.high,
      };
      notes.push(
        `In reais: the plan's dollar values at ${useCg ? "USDC's CoinGecko price in reais" : "Banco Central's PTAX"} on the first and last day; PTAX is the official rate. CDB: 100% of CDI, after income tax as if redeemed on the last day; IOF is left out.`,
      );
    } else {
      notes.push("Banco Central's dollar rate didn't answer, so there are no lines in reais this time.");
    }
  }
  const usedBrl = (cgFx || (reais?.fxSource === "CoinGecko")) && usdcBrl ? [usdcBrl] : [];
  const used = [...parts, usdcUsd, ...usedBrl, ...(fx ? [fx] : []), ...(reais && ptax ? [ptax] : []), ...(cdi && (brl || reais) ? [cdi] : [])];
  for (const s of used) if (s.fallbackNote && !notes.includes(s.fallbackNote)) notes.push(s.fallbackNote);
  if (used.some((s) => s.snapshot && !s.fallbackNote)) notes.push("A live source didn't answer, so part of this uses Plunko's bundled snapshot.");

  let cdb: BacktestResult["cdb"];
  if (brl && cdi) {
    const cdbFull = cdbPath(aligned.days, cdi.points, total[0]);
    const cdbEnd = cdbFull[cdbFull.length - 1].value;
    cdb = {
      endValue: roundMoney(cdbEnd),
      returnPct: roundPct(returnPct(total[0], cdbEnd)),
      path: downsample(cdbFull, undefined, [worst.index]).map((p) => ({ day: p.day, value: roundMoney(p.value) })),
    };
    notes.push("CDB line: 100% of CDI, after income tax as if redeemed that day; IOF (first 30 days only) is left out.");
  } else if (brl) {
    notes.push("The CDI series didn't answer, so there is no CDB line this time.");
  }

  const seen = new Set<string>();
  const sources = used
    .map((s) => s.source)
    .filter((s) => s.fetchedAt !== "" && !seen.has(s.label) && seen.add(s.label));

  return {
    start: first,
    end: last,
    days: daysBetween(first, last),
    currency: input.currency,
    startValue: roundMoney(total[0]),
    endValue: roundMoney(total[total.length - 1]),
    returnPct: roundPct(returnPct(total[0], total[total.length - 1])),
    worst: { value: roundMoney(total[worst.index]), day: aligned.days[worst.index], drawdownPct: roundPct(worst.drawdownPct) },
    path: downsample(path, undefined, [worst.index]),
    kept: downsample(keptFull, undefined, [worst.index]),
    parts: input.parts.map((part, index) => {
      const column = columns[index];
      return {
        id: part.id,
        pct: part.pct,
        startValue: roundMoney(column[0]),
        endValue: roundMoney(column[column.length - 1]),
        returnPct: roundPct(returnPct(column[0], column[column.length - 1])),
      };
    }),
    ...(cdb ? { cdb } : {}),
    ...(reais ? { reais } : {}),
    sources,
    gaps: aligned.gaps,
    notes,
    mode: used.some((s) => s.snapshot) ? "snapshot" : "live",
  };
}

/** The server's real dependencies. */
export function backtestDeps(): BacktestDeps {
  return { fetch: fetch as unknown as FetchLike, env: process.env, now: new Date() };
}
