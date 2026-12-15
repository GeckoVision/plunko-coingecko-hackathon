import { describe, expect, it } from "vitest";

import { serverTradePolicy } from "../server/services/trade-config";
import { fetchTradePrices, MAX_PRICE_AGE_SECONDS, type FetchLike } from "../server/services/trade-price";
import { JITOSOL_MINT, KOBBY_TRADE_POLICY, USDC_MINT, WSOL_MINT } from "../shared/trade";

const NOW = 1_765_000_000_000;

function fakeCoinGecko(body: unknown, status = 200) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    return { ok: status === 200, status, json: async () => body };
  };
  return { fetch, calls };
}

const fresh = {
  solana: { usd: 61.5, last_updated_at: NOW / 1000 - 30 },
  "jito-staked-sol": { usd: 80.9, last_updated_at: NOW / 1000 - 30 },
};

describe("fetchTradePrices (the independent yardstick)", () => {
  it("reads SOL and JitoSOL from CoinGecko simple price, USDC as 1", async () => {
    const { fetch, calls } = fakeCoinGecko(fresh);
    const prices = await fetchTradePrices(fetch, {}, NOW);
    expect(prices.usd).toEqual({ [USDC_MINT]: 1, [WSOL_MINT]: 61.5, [JITOSOL_MINT]: 80.9 });
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe("https://api.coingecko.com/api/v3/simple/price");
    expect(url.searchParams.get("ids")).toBe("solana,jito-staked-sol");
    expect(calls[0].headers).not.toHaveProperty("x-cg-pro-api-key");
  });

  it("uses the pro host and header with a key, the demo header with COINGECKO_USE_DEMO", async () => {
    const pro = fakeCoinGecko(fresh);
    await fetchTradePrices(pro.fetch, { COINGECKO_API_KEY: "k" }, NOW);
    expect(new URL(pro.calls[0].url).hostname).toBe("pro-api.coingecko.com");
    expect(pro.calls[0].headers["x-cg-pro-api-key"]).toBe("k");
    const demo = fakeCoinGecko(fresh);
    await fetchTradePrices(demo.fetch, { COINGECKO_API_KEY: "k", COINGECKO_USE_DEMO: "true" }, NOW);
    expect(new URL(demo.calls[0].url).hostname).toBe("api.coingecko.com");
    expect(demo.calls[0].headers["x-cg-demo-api-key"]).toBe("k");
  });

  it("refuses a stale, missing or zero price, an error status and a non-https base, without the key in the message", async () => {
    const stale = { ...fresh, solana: { usd: 61.5, last_updated_at: NOW / 1000 - MAX_PRICE_AGE_SECONDS - 1 } };
    const cases: Array<[unknown, number]> = [
      [stale, 200],
      [{ solana: fresh.solana }, 200],
      [{ ...fresh, solana: { usd: 0, last_updated_at: NOW / 1000 } }, 200],
      [fresh, 429],
    ];
    for (const [body, status] of cases) {
      const error = await fetchTradePrices(fakeCoinGecko(body, status).fetch, { COINGECKO_API_KEY: "secret-key" }, NOW).catch((caught: Error) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(String((error as Error).message)).not.toContain("secret-key");
    }
    await expect(fetchTradePrices(fakeCoinGecko(fresh).fetch, { COINGECKO_API_BASE: "http://example.com" }, NOW)).rejects.toThrow(/not configured/);
  });
});

describe("serverTradePolicy", () => {
  it("matches the app's bundled policy by default and holds the cap at $50", () => {
    expect(serverTradePolicy({})).toEqual({ ...KOBBY_TRADE_POLICY, mints: expect.arrayContaining([...KOBBY_TRADE_POLICY.mints]) });
    expect(serverTradePolicy({ KOBBY_TRADE_MAX_USD: "500" }).capUsd).toBe(50);
  });
});
