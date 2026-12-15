/**
 * Builds shared/data/welcome-backtest.json: the Welcome screen's example, run once through the
 * same backtest the Backtest screen uses (server/services/backtest.ts) on real Kamino history.
 * The example is Plunko's suggested profile for a dollar goal a year away (Conservative: all in
 * steady dollars), $1,000, the last 12 months.
 *
 *   pnpm tsx scripts/build-welcome-snapshot.ts
 *
 * Both parts are Kamino Earn vaults, valued at USDC's daily CoinGecko price (keyless public
 * endpoint when no key is set). Re-run it
 * to refresh the snapshot; the file carries its own fetch date and sources.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { backtestDeps, runBacktest } from "../server/services/backtest";
import { backtestRequest, utcDay } from "../shared/plan";
import { profileSplit, suggestedProfile } from "../shared/profiles";

async function main() {
  const split = profileSplit(suggestedProfile(12));
  const today = utcDay(new Date());
  const input = backtestRequest(split, { currency: "USD", target: 1000 }, today);
  const deps = backtestDeps();
  const result = await runBacktest(input, deps);
  if (result.mode !== "live") throw new Error("A source fell back to a snapshot; run again later.");
  const out = {
    dataset: "plunko-welcome-backtest",
    fetchedAt: deps.now.toISOString().replace(/\.\d{3}Z$/, "Z"),
    goal: { kind: "trip", target: 1000, currency: "USD", months: 12, feeling: "curious" },
    split: split.parts,
    input,
    result,
  };
  const file = join(__dirname, "..", "shared", "data", "welcome-backtest.json");
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`welcome snapshot: ${result.start} to ${result.end}, ${result.path.length} points, ${result.returnPct}%`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
