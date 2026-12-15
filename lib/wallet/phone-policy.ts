import { DEFAULT_TRADE_MAX_USD, JITOSOL_MINT, TRADE_POOLS, USDC_MINT, VAULT_TOTAL_CEILING_USD, WSOL_MINT, type TradePolicy } from "../../shared/trade";
import { KAMINO_VAULTS, type VaultPolicy } from "../../shared/vault";
import { CLAIM_PLATFORM_FEE_BPS } from "./claim-guard";

/**
 * The policy compiled into the app. The phone passes THIS to the trade guard and nothing else:
 * no field of a server response (capUsd, quote.platformFeeBps, a "policy" object) is ever read
 * as policy. Frozen all the way down, so no code path can widen it at run time.
 *
 * - cap: $50 per transaction on money going in (swap, open); a close returns the owner's own funds;
 * - fee: 0 bps, no fee owner (founding users pay nothing; a fee needs a new build, not a flag);
 * - the SOL/USDC DLMM pools and the three tokens Plunko lists.
 */
export const PHONE_TRADE_POLICY: TradePolicy = Object.freeze({
  capUsd: DEFAULT_TRADE_MAX_USD,
  platformFeeBps: 0,
  feeOwner: null,
  pools: Object.freeze(TRADE_POOLS.map((pool) => pool.address)),
  mints: Object.freeze([USDC_MINT, WSOL_MINT, JITOSOL_MINT]),
});

/**
 * The vault policy compiled into the app: a ceiling on one deposit (a withdraw returns the owner's
 * own funds and has none) and the two Kamino vaults Plunko saves in.
 *
 * Why the ceiling is VAULT_TOTAL_CEILING_USD and not the saver's total cap: the total cap counts
 * what the wallet already holds in both vaults, which needs a live read of Solana and Kamino, and
 * the phone never takes policy from a server response. A compiled $500 would also refuse a
 * legitimate deposit after the founder raised KOBBY_VAULT_TOTAL_MAX_USD. So the server enforces the
 * live total; the phone holds the compiled hard ceiling (no setting can go above it) plus its own
 * check that a deposit never takes more USDC than the saver typed (lib/wallet/vault-balances.ts).
 * Swaps and positions keep their own $50 (PHONE_TRADE_POLICY above).
 */
export const PHONE_VAULT_POLICY: VaultPolicy = Object.freeze({
  capUsd: VAULT_TOTAL_CEILING_USD,
  vaults: Object.freeze(Object.values(KAMINO_VAULTS).map((vault) => vault.address)),
});

/**
 * Plunko's fee on a move that is not a vault withdrawal, in bps: the number every "Plunko fee: $0"
 * line reads. It is the larger of the two fees a guard enforces (the trade guard refuses a swap
 * whose fee differs from PHONE_TRADE_POLICY.platformFeeBps; the claim guard holds
 * CLAIM_PLATFORM_FEE_BPS). A vault deposit has no fee path. A vault WITHDRAWAL carries Plunko's
 * earnings fee (PLUNKO_EARNINGS_FEE_PCT in shared/earnings-fee.ts, founder 13 Dec 2026), which the
 * withdraw review prints with its amount instead of this line. Screens print "$0" only while this
 * is 0 (zeroFeeLine / zeroFeeRow in shared/trust-copy.ts).
 */
export const PLUNKO_FEE_BPS: number = Math.max(PHONE_TRADE_POLICY.platformFeeBps, CLAIM_PLATFORM_FEE_BPS);

/**
 * The treasury the earnings fee may go to, pinned at build time (EXPO_PUBLIC_PLUNKO_TREASURY_WALLET),
 * or null when the build pins none. Pinned: the phone refuses a fee to any other wallet. Not pinned:
 * the phone still holds the fee to the compiled percentage and to at most 10% of what came out.
 */
export const PHONE_TREASURY_WALLET: string | null = process.env.EXPO_PUBLIC_PLUNKO_TREASURY_WALLET?.trim() || null;
