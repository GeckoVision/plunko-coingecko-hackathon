import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readSignPrices, resetSignPriceCache, SIGN_PRICE_TTL_MS } from "../server/services/sign-price";

const NOW = 1_796_587_000_000;
const KEY = "cg-test-key-not-real";
const body = {
  solana: { usd: 62.02, last_updated_at: NOW / 1000 - 20 },
  "jito-staked-sol": { usd: 81.52, last_updated_at: NOW / 1000 - 20 },
  "usd-coin": { usd: 1, last_updated_at: NOW / 1000 - 20 },
};

function deps(fetch: ReturnType<typeof vi.fn>, now = NOW) {
  return { fetch: fetch as never, env: { COINGECKO_PRO_API_KEY: KEY }, now: () => now };
}

beforeEach(() => resetSignPriceCache());
afterEach(() => resetSignPriceCache());

describe("GET /api/sign-price, the phone's pre-sign price", () => {
  it("reads CoinGecko pro with the key in a header, and passes CoinGecko's prices and timestamps through", async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
    const answer = await readSignPrices(deps(fetch));
    expect(answer).toEqual({ status: 200, body: { source: "CoinGecko", prices: body } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url.startsWith("https://pro-api.coingecko.com/api/v3/simple/price?")).toBe(true);
    expect(url).not.toContain(KEY);
    expect(init.headers["x-cg-pro-api-key"]).toBe(KEY);
    expect(JSON.stringify(answer)).not.toContain(KEY);
  });

  it("serves one read for 45 seconds, then reads again", async () => {
    const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
    await readSignPrices(deps(fetch));
    await readSignPrices(deps(fetch, NOW + SIGN_PRICE_TTL_MS - 1));
    expect(fetch).toHaveBeenCalledTimes(1);
    await readSignPrices(deps(fetch, NOW + SIGN_PRICE_TTL_MS));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(SIGN_PRICE_TTL_MS).toBeGreaterThanOrEqual(30_000);
    expect(SIGN_PRICE_TTL_MS).toBeLessThanOrEqual(60_000);
  });

  it("answers 503 (never an old price) when CoinGecko fails or leaves an id out", async () => {
    const down = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    expect((await readSignPrices(deps(down))).status).toBe(503);
    const partial = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ solana: body.solana }) }));
    expect((await readSignPrices(deps(partial))).status).toBe(503);
  });
});
