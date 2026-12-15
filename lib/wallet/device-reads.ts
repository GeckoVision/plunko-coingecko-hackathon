import { address, createSolanaRpc, signature as toSignature, type Address, type Base64EncodedWireTransaction } from "@solana/kit";

import { JITOSOL_MINT, tradePool, USDC_MINT, WSOL_MINT } from "../../shared/trade";
import { lbPairActiveId } from "./position-pda";
import type { AccountState } from "./trade-balances";
import { ownerAta } from "./trade-guard";
import type { LandedTransaction } from "./trade-landed";
import type { PhoneSimulator } from "./trade-phone";
import { MAINNET_RPC } from "./types";

/**
 * What the phone reads for itself before it lets the wallet sign: a market price, the pool's
 * live bin, and the wallet's own funds. The bin and the funds never go through Plunko's server.
 *
 * The price did not either, until Dec 2026: CoinGecko's keyless public endpoint is rate-limited
 * per IP, and phones on shared Wi-Fi were refused often enough that the check failed closed for
 * people who had done nothing wrong. The phone now asks Plunko's /api/sign-price first, which
 * reads CoinGecko with Plunko's key and passes CoinGecko's own prices and last_updated_at
 * through unchanged; the phone still judges freshness and the USDC peg itself. It goes to
 * CoinGecko directly only when Plunko's route cannot be reached or answers with an error.
 *
 * What that costs, said plainly: the price is no longer a witness the server cannot touch on
 * the normal path. The swap's own instruction is still checked on the phone against that price,
 * the live bin and the wallet's funds, and the server's quote is still checked against its own
 * separate CoinGecko read (server/services/trade-price.ts). No key ships in the app.
 */

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class DevicePriceError extends Error {}
export class DeviceReadError extends Error {}

/** CoinGecko's public simple-price endpoint: keyless, rate-limited per device. */
export const DEVICE_PRICE_URL = "https://api.coingecko.com/api/v3/simple/price";
/** A price older than this is not a market price any more (same as the server's rule). */
export const DEVICE_PRICE_MAX_AGE_SECONDS = 600;
/** A timestamp this far ahead of the phone's clock is clock skew; further ahead is refused. */
export const DEVICE_PRICE_MAX_SKEW_SECONDS = 60;
/** USDC is priced at $1, but only while CoinGecko also has it inside this band. */
export const USDC_PEG_BAND = { min: 0.98, max: 1.02 } as const;

const COINGECKO_IDS: Record<string, string> = { solana: WSOL_MINT, "jito-staked-sol": JITOSOL_MINT };
const USDC_ID = "usd-coin";

function freshTimestamp(updated: number, nowMs: number): boolean {
  const age = nowMs / 1000 - updated;
  return Number.isFinite(updated) && age <= DEVICE_PRICE_MAX_AGE_SECONDS && age >= -DEVICE_PRICE_MAX_SKEW_SECONDS;
}

export type DevicePrices = {
  /** USD per whole token, by mint. USDC is 1. */
  usd: Record<string, number>;
  /** Oldest last_updated_at among the prices, as an ISO time. */
  updatedAt: string;
  source: "CoinGecko";
  /** Which road the price took: Plunko's route, or CoinGecko directly because Plunko was down. */
  via: "plunko" | "coingecko-direct";
};

export const DEVICE_PRICE_UNAVAILABLE =
  "Plunko couldn't read a market price on this phone just now, so it won't ask your wallet to sign. Try again in a minute.";

/** Plunko's own route for the pre-sign price, relative to the API base. */
export const SERVER_PRICE_PATH = "/api/sign-price";

type PriceBody = Record<string, { usd?: unknown; last_updated_at?: unknown } | undefined>;

/** One GET with a timeout. Null on any transport failure or non-2xx answer. */
async function getJson(fetch: FetchLike, url: string, timeoutMs: number): Promise<unknown | null> {
  // A plain timer rather than AbortSignal.timeout, which Hermes on Android may not provide.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers: { accept: "application/json" }, signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The price body to judge: Plunko's route first (when a base is given), CoinGecko directly only
 * when Plunko's route is down. A body that arrives but fails the checks below is NOT retried
 * elsewhere: a stale or off-peg answer stops the trade.
 */
async function readPriceBody(fetch: FetchLike, serverBase: string | undefined): Promise<{ body: PriceBody; via: DevicePrices["via"] }> {
  if (serverBase !== undefined) {
    const answer = (await getJson(fetch, `${serverBase.replace(/\/+$/, "")}${SERVER_PRICE_PATH}`, 6_000)) as { prices?: unknown } | null;
    if (answer && answer.prices && typeof answer.prices === "object") return { body: answer.prices as PriceBody, via: "plunko" };
  }
  const url = `${DEVICE_PRICE_URL}?ids=${[...Object.keys(COINGECKO_IDS), USDC_ID].join(",")}&vs_currencies=usd&include_last_updated_at=true`;
  const direct = await getJson(fetch, url, 10_000);
  if (!direct || typeof direct !== "object") throw new DevicePriceError(DEVICE_PRICE_UNAVAILABLE);
  return { body: direct as PriceBody, via: "coingecko-direct" };
}

/**
 * The market price for the pre-sign check. Pass the API base (getApiBaseUrl(), "" on web) to
 * read through Plunko first; leave it out to read CoinGecko directly.
 */
export async function readDevicePrices(fetch: FetchLike, nowMs: number = Date.now(), serverBase?: string): Promise<DevicePrices> {
  const { body, via } = await readPriceBody(fetch, serverBase);
  const usd: Record<string, number> = { [USDC_MINT]: 1 };
  let oldest = Number.POSITIVE_INFINITY;
  for (const [id, mint] of Object.entries(COINGECKO_IDS)) {
    const entry = body?.[id];
    const price = Number(entry?.usd);
    const updated = Number(entry?.last_updated_at);
    if (!Number.isFinite(price) || price <= 0) throw new DevicePriceError(DEVICE_PRICE_UNAVAILABLE);
    if (!freshTimestamp(updated, nowMs)) throw new DevicePriceError(DEVICE_PRICE_UNAVAILABLE);
    usd[mint] = price;
    oldest = Math.min(oldest, updated);
  }
  // USDC stays $1 in every calculation, but a USDC off its peg (or unreadable) stops the trade.
  const usdc = body?.[USDC_ID];
  const usdcPrice = Number(usdc?.usd);
  const usdcUpdated = Number(usdc?.last_updated_at);
  if (!Number.isFinite(usdcPrice) || usdcPrice < USDC_PEG_BAND.min || usdcPrice > USDC_PEG_BAND.max || !freshTimestamp(usdcUpdated, nowMs)) {
    throw new DevicePriceError(DEVICE_PRICE_UNAVAILABLE);
  }
  oldest = Math.min(oldest, usdcUpdated);
  return { usd, updatedAt: new Date(oldest * 1000).toISOString(), source: "CoinGecko", via };
}

/** The pool's active bin from the LbPair account bytes the phone fetched itself. */
export async function readLiveActiveBin(getAccountData: (account: string) => Promise<Uint8Array | null>, pool: string): Promise<number> {
  if (!tradePool(pool)) throw new DeviceReadError("Plunko doesn't list this pool.");
  let data: Uint8Array | null;
  try {
    data = await getAccountData(pool);
  } catch {
    data = null;
  }
  const active = data ? lbPairActiveId(data) : null;
  if (active === null) throw new DeviceReadError("Plunko couldn't read the pool's current price on this phone.");
  return active;
}

export type WalletFunds = { lamports: bigint; usdcAtomic: bigint };

export type FundsReader = {
  getLamports: (owner: string) => Promise<bigint>;
  /** USDC base units in the owner's USDC account, or null when the account doesn't exist. */
  getUsdcAtomic: (owner: string) => Promise<bigint | null>;
};

export async function readWalletFunds(reader: FundsReader, owner: string): Promise<WalletFunds> {
  const [lamports, usdc] = await Promise.all([reader.getLamports(owner), reader.getUsdcAtomic(owner)]);
  return { lamports, usdcAtomic: usdc ?? 0n };
}

// ------------------------------------------------------------------ the phone's RPC

let rpc: ReturnType<typeof createSolanaRpc> | null = null;

/** One keyless mainnet RPC client for the phone's own reads (and the web preview's). */
export function phoneRpc(): ReturnType<typeof createSolanaRpc> {
  rpc ??= createSolanaRpc(MAINNET_RPC);
  return rpc;
}

const base64Bytes = (value: string) => Uint8Array.from(globalThis.atob(value), (char) => char.charCodeAt(0));

export async function rpcAccountData(account: string): Promise<Uint8Array | null> {
  const { value } = await phoneRpc().getAccountInfo(address(account), { encoding: "base64" }).send();
  if (!value) return null;
  return base64Bytes(value.data[0]);
}

/** The wallet's balance of one token, atomic, from its own token account; null when it has none. */
export async function rpcTokenAtomic(owner: string, mint: string): Promise<bigint | null> {
  const ata = (await ownerAta(owner, mint)) as Address;
  const { value } = await phoneRpc().getAccountInfo(ata, { encoding: "base64" }).send();
  if (!value) return null;
  const balance = await phoneRpc().getTokenAccountBalance(ata).send();
  return BigInt(balance.value.amount);
}

export const rpcFunds: FundsReader = {
  getLamports: async (owner) => (await phoneRpc().getBalance(address(owner)).send()).value,
  getUsdcAtomic: (owner) => rpcTokenAtomic(owner, USDC_MINT),
};

type RpcAccount = { lamports: bigint | number; owner: string; data: readonly [string, string] | string[] } | null;

function toState(info: RpcAccount): AccountState | null {
  if (!info) return null;
  return { lamports: BigInt(info.lamports), owner: String(info.owner), data: base64Bytes(String(info.data[0] ?? "")) };
}

const jsonSafe = (value: unknown) => JSON.stringify(value, (_key, entry) => (typeof entry === "bigint" ? entry.toString() : entry));

/**
 * The phone's own simulation of exact wire bytes: the watched accounts are read just before
 * (getMultipleAccounts) and the node returns their state after the run (the `accounts`
 * option). sigVerify is off because nothing is signed yet; the blockhash is replaced so the
 * check does not race the wallet. A node that ignores `accounts` yields no post-state, which
 * the caller refuses.
 */
export function rpcSimulator(rpc: ReturnType<typeof createSolanaRpc> = phoneRpc()): PhoneSimulator {
  return async (wire, watch) => {
    const addresses = watch.map((entry) => address(entry));
    const pre = await rpc.getMultipleAccounts(addresses, { encoding: "base64", commitment: "confirmed" }).send();
    const { value } = await rpc
      .simulateTransaction(wire as Base64EncodedWireTransaction, {
        encoding: "base64",
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: "confirmed",
        accounts: { addresses, encoding: "base64" },
      })
      .send();
    if (value.err) return { ok: false, error: jsonSafe(value.err), watched: null };
    const post = value.accounts as unknown as RpcAccount[] | null | undefined;
    if (!Array.isArray(post) || post.length !== addresses.length || pre.value.length !== addresses.length) {
      return { ok: true, error: null, watched: null };
    }
    return {
      ok: true,
      error: null,
      watched: watch.map((entry, index) => ({
        address: entry,
        pre: toState(pre.value[index] as unknown as RpcAccount),
        post: toState(post[index]),
      })),
    };
  };
}

type RpcTokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } };

/** The confirmed transaction by signature, from the phone's RPC; null while it isn't confirmed. */
export async function rpcLandedTransaction(signature: string): Promise<LandedTransaction | null> {
  const result = await phoneRpc()
    .getTransaction(toSignature(signature), { encoding: "base64", maxSupportedTransactionVersion: 0, commitment: "confirmed" })
    .send();
  if (!result || !result.meta) return null;
  const meta = result.meta;
  const tokens = (list: readonly RpcTokenBalance[] | null | undefined) =>
    (list ?? []).map((entry) => ({ accountIndex: entry.accountIndex, mint: String(entry.mint), owner: entry.owner ? String(entry.owner) : null, amount: entry.uiTokenAmount.amount }));
  const loaded = (meta as { loadedAddresses?: { writable: readonly string[]; readonly: readonly string[] } }).loadedAddresses;
  return {
    transactionBase64: String(result.transaction[0]),
    meta: {
      err: meta.err,
      preBalances: meta.preBalances.map((value) => BigInt(value)),
      postBalances: meta.postBalances.map((value) => BigInt(value)),
      preTokenBalances: tokens(meta.preTokenBalances as unknown as RpcTokenBalance[]),
      postTokenBalances: tokens(meta.postTokenBalances as unknown as RpcTokenBalance[]),
      loadedAddresses: loaded ? { writable: loaded.writable.map(String), readonly: loaded.readonly.map(String) } : null,
    },
  };
}
