// Live saving rates from the same keyless public endpoints the bundled snapshot was built
// from. Fixed URLs only (nothing from the client reaches a URL), a short timeout, a 10-minute
// cache, and a per-venue fallback to the dated snapshot. Upstream text never reaches the
// client: it is logged without URLs, and the client gets one generic sentence.
import {
  SAVING_RATES,
  SOURCE_URLS,
  buildJito,
  buildJupiter,
  buildKamino,
  historyWindow,
  jitoRequestBody,
  type SavingRates,
} from "../../shared/saving-rates";
import { redactForLog } from "../_core/errors";
import { cached } from "./cache";

export const RATES_TTL_MS = 10 * 60_000;
const TIMEOUT_MS = 10_000;

export type Venue = "kamino" | "jupiter" | "jito";

export interface RatesResult {
  /** live: every venue read now; mixed: some fell back; snapshot: none read now. */
  mode: "live" | "mixed" | "snapshot";
  rates: SavingRates;
  fallback: Venue[];
  /** Safe to show. Never carries upstream text. */
  note: string | null;
}

/** KOBBY_LIVE_RATES is on unless set to 0, false, off or no. */
export function liveRatesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.KOBBY_LIVE_RATES?.trim().toLowerCase();
  return !(value === "0" || value === "false" || value === "off" || value === "no");
}

class RatesUpstreamError extends Error {}

async function getJson(fetcher: typeof fetch, url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetcher(url, {
    ...init,
    headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new RatesUpstreamError(`upstream status ${response.status}`);
  return response.json();
}

function stamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

const SNAPSHOT_DAY = SAVING_RATES.fetchedAt.slice(0, 10);

function snapshotResult(note: string | null): RatesResult {
  return { mode: "snapshot", rates: SAVING_RATES, fallback: ["kamino", "jupiter", "jito"], note };
}

export async function readLiveRates(fetcher: typeof fetch = fetch, now: Date = new Date()): Promise<RatesResult> {
  const fetchedAt = stamp(now);
  const window = historyWindow(now);
  const [reserves, history, tokens, jito] = await Promise.allSettled([
    getJson(fetcher, SOURCE_URLS.kamino),
    getJson(fetcher, SOURCE_URLS.kaminoHistory(window.start, window.end)),
    getJson(fetcher, SOURCE_URLS.jupiter),
    getJson(fetcher, SOURCE_URLS.jito, { method: "POST", body: jitoRequestBody(window.start, stamp(now)) }),
  ]);

  const fallback: Venue[] = [];
  const failed = (venue: Venue, reason: unknown) => {
    fallback.push(venue);
    const detail = reason instanceof Error ? reason.message : String(reason);
    console.warn(`[kobby] live rates: ${venue} fell back to the snapshot: ${redactForLog(detail)}`);
  };

  let kamino = SAVING_RATES.kamino;
  if (reserves.status === "fulfilled") {
    const live = buildKamino(reserves.value, history.status === "fulfilled" ? history.value : null, fetchedAt, window);
    if (live.interestApyPct === null) failed("kamino", "no supply rate in the response");
    else {
      // Today's numbers are live; a failed or empty history keeps the snapshot's dated chart.
      kamino = live.history.days.length > 0 ? live : { ...live, history: SAVING_RATES.kamino.history };
      if (live.history.days.length === 0) {
        console.warn(
          `[kobby] live rates: kamino history kept the snapshot: ${history.status === "rejected" ? redactForLog(String(history.reason)) : "empty"}`,
        );
      }
    }
  } else failed("kamino", reserves.reason);

  let jupiter = SAVING_RATES.jupiter;
  if (tokens.status === "fulfilled") {
    const live = buildJupiter(tokens.value, fetchedAt);
    if (live.totalApyPct === null) failed("jupiter", "no jlUSDC rate in the response");
    else jupiter = live;
  } else failed("jupiter", tokens.reason);

  let jitoSol = SAVING_RATES.jito;
  if (jito.status === "fulfilled") {
    const live = buildJito(jito.value, fetchedAt);
    if (live.apyPct === null) failed("jito", "no APY in the response");
    else jitoSol = live;
  } else failed("jito", jito.reason);

  if (fallback.length === 3) {
    return snapshotResult(`Live rates could not be read just now. Showing the snapshot from ${SNAPSHOT_DAY}.`);
  }
  return {
    mode: fallback.length === 0 ? "live" : "mixed",
    rates: { ...SAVING_RATES, builtAt: fetchedAt, fetchedAt, kamino, jupiter, jito: jitoSol },
    fallback,
    note:
      fallback.length === 0
        ? null
        : `Some live rates could not be read just now. Those show the snapshot from ${SNAPSHOT_DAY}, with its date.`,
  };
}

/** What the app shows: the live read (cached 10 min) or, when switched off, the snapshot. */
export async function getSavingRates(fetcher: typeof fetch = fetch): Promise<RatesResult> {
  if (!liveRatesEnabled()) return snapshotResult(null);
  return cached("rates:v1", RATES_TTL_MS, () => readLiveRates(fetcher));
}
