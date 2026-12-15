// The live pieces a shared pot reads: the store, the clock, and each member's own wallet
// (USDC in it plus Plunko's two vaults), cached a minute per wallet.
import { PublicKey } from "@solana/web3.js";

import { USDC_MINT } from "../../shared/trade";
import { cached } from "./cache";
import { defaultKvDeps } from "./kv";
import type { PotsDeps, PotsEnv } from "./pots";
import { getConnection } from "./solana";
import { defaultLiquidityDeps, vaultPosition } from "./vault-liquidity";

const SAVED_TTL_MS = 60_000;

async function readSaved(wallet: string): Promise<number | null> {
  const connection = getConnection();
  const owner = new PublicKey(wallet);
  const deps = { ...defaultLiquidityDeps(), connection };
  const [accounts, steady, higher] = await Promise.all([
    connection.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(USDC_MINT) }),
    vaultPosition(wallet, "steady", deps),
    vaultPosition(wallet, "higher", deps),
  ]);
  if (!steady.ok || !higher.ok) return null;
  let usdc = 0;
  for (const account of accounts.value) {
    const amount = (account.account.data as { parsed?: { info?: { tokenAmount?: { uiAmount?: number | null } } } }).parsed?.info?.tokenAmount?.uiAmount;
    if (typeof amount === "number" && Number.isFinite(amount)) usdc += amount;
  }
  return usdc + steady.valueUsd + higher.valueUsd;
}

export function potsDeps(): PotsDeps {
  return {
    ...defaultKvDeps(),
    env: process.env as PotsEnv,
    now: () => new Date(),
    savedUsd: (wallet) => cached(`pot-saved:${wallet}`, SAVED_TTL_MS, () => readSaved(wallet)).catch(() => null),
  };
}
