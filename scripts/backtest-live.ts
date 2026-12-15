/**
 * Opt-in live smoke for kobby.backtest (not part of `pnpm test`): 70% Steakhouse USDC
 * (Kamino Earn) + 30% JitoSOL over the last 90 days, in USD and in BRL.
 *
 *   pnpm tsx scripts/backtest-live.ts
 *
 * Uses COINGECKO_API_KEY / COINGECKO_PRO_API_KEY from the environment or .env when set
 * (never printed), else CoinGecko's keyless public endpoint.
 */
import "./load-env.js";

import { backtestDeps, runBacktest } from "../server/services/backtest";

const STEAKHOUSE_USDC = "HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E";

async function main() {
  const start = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  for (const currency of ["USD", "BRL"] as const) {
    const result = await runBacktest(
      {
        parts: [
          { id: `kvault:${STEAKHOUSE_USDC}`, pct: 70 },
          { id: "coingecko:jito-staked-sol", pct: 30 },
        ],
        amountUsd: 1000,
        start,
        currency,
      },
      backtestDeps(),
    );
    const { path, cdb, ...summary } = result;
    const cdbSummary = cdb ? { cdb: { endValue: cdb.endValue, returnPct: cdb.returnPct, pathPoints: cdb.path.length } } : {};
    console.log(JSON.stringify({ ...summary, pathPoints: path.length, ...cdbSummary }, null, 2));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
