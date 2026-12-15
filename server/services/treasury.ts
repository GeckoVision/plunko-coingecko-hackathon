// Plunko's treasury address: the wallet that receives the earnings fee on a vault withdrawal. It
// comes from KOBBY_TREASURY_WALLET, never from a request. Only the variable's NAME is ever printed;
// its value is a public address but is not logged either.
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { isAddress } from "@solana/kit";
import { PublicKey } from "@solana/web3.js";

import { USDC_MINT } from "../../shared/trade";

export type TreasuryEnv = { KOBBY_TREASURY_WALLET?: string };

/** The treasury owner address, or a refusal. Never from a request. */
export function treasuryWallet(env: TreasuryEnv): { ok: true; address: string } | { ok: false; why: string } {
  const address = env.KOBBY_TREASURY_WALLET?.trim();
  if (!address) return { ok: false, why: "KOBBY_TREASURY_WALLET is not set." };
  if (!isAddress(address)) return { ok: false, why: "KOBBY_TREASURY_WALLET is not a Solana address." };
  return { ok: true, address };
}

/** The treasury's USDC account (a Squads vault is off-curve, which this allows). */
export function treasuryUsdcAccount(treasury: string): string {
  return getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), new PublicKey(treasury), true).toBase58();
}
