// Rebuilds shared/data/drop-replays.json from raw API responses saved to a folder:
//   sol_usd_365.json, sol_brl_365.json  CoinGecko /coins/solana/market_chart (daily, 365 days)
//   o_*.json, v_*.json                  Meteora DLMM /pools/<addr>/ohlcv and /volume/history (1h)
//   bins.json                           bins within 40 of the active bin (DLMM SDK)
//   pool.json                           Meteora DLMM /pools/<addr>
//   kamino_reserves.json                Kamino main market /reserves/metrics
//   ts.txt                              the UTC time the fetch started
//
// Usage: pnpm exec tsx scripts/build-drop-replays.ts <evidence-dir>
// Reads only; it never fetches. JitoSOL's rate comes from shared/data/saving-rates.json.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: tsx scripts/build-drop-replays.ts <evidence-dir>");
  process.exit(2);
}
const read = (name: string): any =>
  JSON.parse(readFileSync(join(dir, name), "utf8"));
const fetchedAt = readFileSync(join(dir, "ts.txt"), "utf8").trim();

// CoinGecko daily: one row per UTC day plus a live last point; keep the last value per day.
const byDay = (rows: [number, number][]) => {
  const m = new Map<string, number>();
  for (const [ms, v] of rows) m.set(new Date(ms).toISOString().slice(0, 10), v);
  return m;
};
const u = byDay(read("sol_usd_365.json").prices);
const b = byDay(read("sol_brl_365.json").prices);
const days = [...u.keys()].filter((d) => b.has(d)).sort();

const hourly = new Map<
  number,
  { h: number; l: number; c: number; fees: number }
>();
for (const f of readdirSync(dir).filter((n) => /^o_\d+\.json$/.test(n))) {
  for (const r of read(f).data)
    hourly.set(r.timestamp, { h: r.high, l: r.low, c: r.close, fees: 0 });
}
for (const f of readdirSync(dir).filter((n) => /^v_\d+\.json$/.test(n))) {
  for (const r of read(f).data) {
    const row = hourly.get(r.timestamp);
    if (row) row.fees = r.fees - r.protocol_fees;
  }
}
const hours = [...hourly.keys()].sort((x, y) => x - y).slice(-720);

const pool = read("pool.json");
const bins = read("bins.json");
const near = bins.bins
  .filter((x: any) => Math.abs(x.id - bins.active) <= 34)
  .map((x: any) => x.x * x.price + x.y)
  .sort((x: number, y: number) => x - y);
const perBinUsd = near[Math.floor(near.length / 2)];

const reserves = read("kamino_reserves.json");
const reserve = (sym: string) =>
  reserves
    .filter((r: any) => r.liquidityToken === sym)
    .sort(
      (x: any, y: any) => Number(y.totalSupplyUsd) - Number(x.totalSupplyUsd),
    )[0];
const sol = reserve("SOL");
const usdc = reserve("USDC");

const rates = JSON.parse(
  readFileSync(resolve(process.cwd(), "shared/data/saving-rates.json"), "utf8"),
);

const out = {
  dataset: "kobby-drop-replays",
  fetchedAt,
  sources: [
    {
      label: "CoinGecko SOL daily prices (USD, BRL)",
      url: "https://www.coingecko.com/en/coins/solana",
    },
    {
      label: `Meteora DLMM pool ${pool.address} (hourly prices and fees)`,
      url: "https://docs.meteora.ag/developer-guides/dlmm/api-reference/overview",
    },
    { label: "Kamino main market reserves", url: "https://app.kamino.finance" },
  ],
  solDaily: {
    t: days,
    usd: days.map((d) => u.get(d)!),
    brl: days.map((d) => b.get(d)!),
  },
  pool: {
    address: pool.address,
    binStep: pool.pool_config.bin_step,
    baseFeePct: pool.pool_config.base_fee_pct,
    perBinUsd,
    hours: hours.map((t) => {
      const r = hourly.get(t)!;
      return [t, r.h, r.l, r.c, r.fees];
    }),
  },
  kamino: {
    solSupplyPct: Number(sol.supplyApy) * 100,
    solBorrowPct: Number(sol.borrowApy) * 100,
    usdcBorrowPct: Number(usdc.borrowApy) * 100,
  },
  jitoApyPct: rates.jito.apyPct,
};

const path = resolve(process.cwd(), "shared/data/drop-replays.json");
writeFileSync(path, `${JSON.stringify(out)}\n`);
console.log(
  `wrote ${path}: ${days.length} days, ${hours.length} hours, fetched ${fetchedAt}`,
);
