const PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const DEMO_BASE = "https://api.coingecko.com/api/v3";

export class CoinGeckoKeyMissingError extends Error {
  constructor() {
    super(
      "CoinGecko live mode is not configured. Add COINGECKO_API_KEY on the server; Plunko will keep using the dated CoinGecko snapshot in the app.",
    );
    this.name = "CoinGeckoKeyMissingError";
  }
}

export function coinGeckoKey(): string | null {
  return process.env.COINGECKO_API_KEY?.trim() || process.env.COINGECKO_PRO_API_KEY?.trim() || null;
}

export function coinGeckoConfigured(): boolean {
  return Boolean(coinGeckoKey());
}

function baseUrl(): string {
  if (process.env.COINGECKO_API_BASE?.trim()) return process.env.COINGECKO_API_BASE.trim();
  return process.env.COINGECKO_USE_DEMO === "true" ? DEMO_BASE : PRO_BASE;
}

async function request<T>(path: string): Promise<{ data: T; fetchedAt: string; source: string }> {
  const key = coinGeckoKey();
  if (!key) throw new CoinGeckoKeyMissingError();
  const demo = process.env.COINGECKO_USE_DEMO === "true";
  const response = await fetch(`${baseUrl()}${path}`, {
    headers: {
      accept: "application/json",
      ...(demo ? { "x-cg-demo-api-key": key } : { "x-cg-pro-api-key": key }),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`CoinGecko returned ${response.status}.`);
  }
  return {
    data: (await response.json()) as T,
    fetchedAt: new Date().toISOString(),
    source: "On-chain data provided by GeckoTerminal (CoinGecko on-chain API, server-side proxy)",
  };
}

export async function getCoinGeckoTokenInfo(mint: string) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    throw new Error("That token mint does not look like a Solana address.");
  }
  return request(`/onchain/networks/solana/tokens/${mint}/info`);
}

export async function getCoinGeckoPoolOhlcv(pool: string, days = 30) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pool)) {
    throw new Error("That pool address does not look like a Solana address.");
  }
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  return request(
    `/onchain/networks/solana/pools/${pool}/ohlcv/day?aggregate=1&limit=${safeDays}`,
  );
}
