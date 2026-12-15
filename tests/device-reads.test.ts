import { describe, expect, it, vi } from "vitest";

import { DevicePriceError, readDevicePrices, readLiveActiveBin, readWalletFunds } from "../lib/wallet/device-reads";
import { JITOSOL_MINT, TRADE_POOLS, USDC_MINT, WSOL_MINT } from "../shared/trade";
import { lbPairData } from "./helpers/trade-builders";

const NOW = 1_796_587_000_000;

function fetchReturning(body: unknown, ok = true, status = 200) {
  return vi.fn(async () => ({ ok, status, json: async () => body }));
}

describe("prices the phone reads itself", () => {
  it("reads CoinGecko's keyless public endpoint and sends no key header", async () => {
    const fetch = fetchReturning({
      solana: { usd: 62.02, last_updated_at: NOW / 1000 - 30 },
      "jito-staked-sol": { usd: 81.52, last_updated_at: NOW / 1000 - 30 },
      "usd-coin": { usd: 0.9998, last_updated_at: NOW / 1000 - 30 },
    });
    const prices = await readDevicePrices(fetch, NOW);
    expect(prices.usd).toEqual({ [USDC_MINT]: 1, [WSOL_MINT]: 62.02, [JITOSOL_MINT]: 81.52 });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url.startsWith("https://api.coingecko.com/api/v3/simple/price?")).toBe(true);
    expect(Object.keys(init.headers).some((header) => /key/i.test(header))).toBe(false);
  });

  it("refuses a stale price, a missing price and an error answer", async () => {
    await expect(
      readDevicePrices(fetchReturning({ solana: { usd: 62, last_updated_at: NOW / 1000 - 700 }, "jito-staked-sol": { usd: 81, last_updated_at: NOW / 1000 } }), NOW),
    ).rejects.toThrow(DevicePriceError);
    await expect(readDevicePrices(fetchReturning({ solana: { usd: 62, last_updated_at: NOW / 1000 } }), NOW)).rejects.toThrow(DevicePriceError);
    await expect(readDevicePrices(fetchReturning({}, false, 429), NOW)).rejects.toThrow(DevicePriceError);
  });
});

describe("the pool's live bin, read from the phone's RPC", () => {
  const pool = TRADE_POOLS[0].address;

  it("decodes active_id from the LbPair account", async () => {
    expect(await readLiveActiveBin(async () => new Uint8Array(lbPairData(-2784)), pool)).toBe(-2784);
  });

  it("refuses a missing account or one that isn't an LbPair", async () => {
    await expect(readLiveActiveBin(async () => null, pool)).rejects.toThrow(/current price/);
    await expect(readLiveActiveBin(async () => new Uint8Array(904), pool)).rejects.toThrow(/current price/);
  });

  it("refuses a pool Plunko doesn't list", async () => {
    await expect(readLiveActiveBin(async () => new Uint8Array(lbPairData(1)), WSOL_MINT)).rejects.toThrow(/doesn't list/);
  });
});

describe("wallet funds, read from the phone's RPC", () => {
  it("returns lamports and USDC base units, and 0 USDC when the account doesn't exist", async () => {
    const owner = "Eqe1TL2D4Dj6aYJHrVxF4vuHmSMyGwQQSQRurwGP1Rwm";
    expect(await readWalletFunds({ getLamports: async () => 123n, getUsdcAtomic: async () => 4_500_000n }, owner)).toEqual({ lamports: 123n, usdcAtomic: 4_500_000n });
    expect(await readWalletFunds({ getLamports: async () => 1n, getUsdcAtomic: async () => null }, owner)).toEqual({ lamports: 1n, usdcAtomic: 0n });
  });
});

describe("the pre-sign price through Plunko's route, CoinGecko directly only when Plunko is down", () => {
  const fresh = (usd: number) => ({ usd, last_updated_at: NOW / 1000 - 20 });
  const prices = { solana: fresh(62.02), "jito-staked-sol": fresh(81.52), "usd-coin": fresh(1.0001) };

  it("asks Plunko's /api/sign-price first and judges CoinGecko's own timestamps", async () => {
    const fetch = fetchReturning({ source: "CoinGecko", prices });
    const result = await readDevicePrices(fetch, NOW, "https://plunkoai.vercel.app/");
    expect(result.via).toBe("plunko");
    expect(result.usd).toEqual({ [USDC_MINT]: 1, [WSOL_MINT]: 62.02, [JITOSOL_MINT]: 81.52 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("https://plunkoai.vercel.app/api/sign-price");
  });

  it("uses a relative path on web (empty base)", async () => {
    const fetch = fetchReturning({ source: "CoinGecko", prices });
    await readDevicePrices(fetch, NOW, "");
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("/api/sign-price");
  });

  it("falls back to CoinGecko directly when Plunko's route errors or cannot be reached", async () => {
    for (const plunko of [
      async () => ({ ok: false, status: 503, json: async () => ({ ok: false }) }),
      async () => {
        throw new TypeError("Network request failed");
      },
    ]) {
      const fetch = vi.fn(async (url: string) => (url.includes("/api/sign-price") ? plunko() : { ok: true, status: 200, json: async () => prices }));
      const result = await readDevicePrices(fetch, NOW, "https://plunkoai.vercel.app");
      expect(result.via).toBe("coingecko-direct");
      expect(fetch).toHaveBeenCalledTimes(2);
      expect((fetch.mock.calls[1] as unknown as [string])[0].startsWith("https://api.coingecko.com/api/v3/simple/price?")).toBe(true);
    }
  });

  it("does not shop around: a stale or off-peg answer from Plunko stops the trade", async () => {
    const stale = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ prices: { ...prices, solana: { usd: 62, last_updated_at: NOW / 1000 - 700 } } }) }));
    await expect(readDevicePrices(stale, NOW, "")).rejects.toThrow(DevicePriceError);
    expect(stale).toHaveBeenCalledTimes(1);
    const depeg = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ prices: { ...prices, "usd-coin": fresh(0.97) } }) }));
    await expect(readDevicePrices(depeg, NOW, "")).rejects.toThrow(DevicePriceError);
    expect(depeg).toHaveBeenCalledTimes(1);
  });

  it("fails closed when both roads are down", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("offline");
    });
    await expect(readDevicePrices(fetch, NOW, "")).rejects.toThrow(DevicePriceError);
  });
});
