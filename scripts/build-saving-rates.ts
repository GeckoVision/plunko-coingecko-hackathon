// Rebuilds shared/data/saving-rates.json from raw API responses saved to a folder:
//   kamino_main.json  Kamino reserves, main market
//   kusdc_hist.json   Kamino USDC reserve, daily history (90 days)
//   jl_tokens.json    Jupiter Lend earn tokens
//   jito.json         Jito stake pool stats, daily
//   ts.txt            the UTC time the fetch started
//
// Usage: pnpm exec tsx scripts/build-saving-rates.ts <evidence-dir>
// Reads only; it never fetches. Every number in the output comes from those files.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  buildJito,
  buildJupiter,
  buildKamino,
  historyWindow,
  type SavingRates,
} from "../shared/saving-rates-parse";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: tsx scripts/build-saving-rates.ts <evidence-dir>");
  process.exit(2);
}

const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), "utf8"));
const fetchedAt = readFileSync(join(dir, "ts.txt"), "utf8").trim();
if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(fetchedAt)) {
  console.error(`ts.txt does not hold a UTC timestamp: ${JSON.stringify(fetchedAt)}`);
  process.exit(1);
}

const rates: SavingRates = {
  dataset: "kobby-saving-rates",
  builtAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  fetchedAt,
  notes:
    "Read from keyless public endpoints in one window that started at fetchedAt. Rates are in percent per year and change every day. A null means the response did not carry the value; the app shows \"Can't tell\".",
  kamino: buildKamino(read("kamino_main.json"), read("kusdc_hist.json"), fetchedAt, historyWindow(new Date(fetchedAt))),
  jupiter: buildJupiter(read("jl_tokens.json"), fetchedAt),
  jito: buildJito(read("jito.json"), fetchedAt),
};

// Run from the repository root (pnpm exec runs there).
const out = resolve(process.cwd(), "shared/data/saving-rates.json");
writeFileSync(out, `${JSON.stringify(rates, null, 2)}\n`);
console.log(
  `wrote ${out}: Kamino ${rates.kamino.history.days.length} days, Jito ${rates.jito.history.length} days, fetched ${fetchedAt}`,
);
