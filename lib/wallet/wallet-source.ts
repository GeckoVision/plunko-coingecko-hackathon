import { isEmbeddedSession, isSessionValid, type Session } from "../state/session";

/**
 * Which wallet the app reads: a wallet app connected over MWA wins; otherwise the Solana wallet
 * Coinbase created at a Google or email sign-in (founder, 11 Dec 2026: savers who never installed
 * a wallet app must still see their dollars, Receive and Add). Pure, so it is tested alone.
 */
export type WalletSource = "wallet-app" | "plunko";

export function resolveWallet(input: { appAddress: string | null; session: Session | null; now?: number }): {
  address: string | null;
  source: WalletSource | null;
} {
  if (input.appAddress) return { address: input.appAddress, source: "wallet-app" };
  const session = input.session;
  if (isSessionValid(session, input.now) && isEmbeddedSession(session) && session.address) {
    return { address: session.address, source: "plunko" };
  }
  return { address: null, source: null };
}

/**
 * Whether the Me tab offers "Export my account" (app/me/export.tsx): only a Coinbase sign-in wallet
 * (Google, email, Apple) has a key to export; a wallet app already holds its own.
 */
export function canExportAccount(session: Session | null, now: number = Date.now()): boolean {
  return isSessionValid(session, now) && isEmbeddedSession(session) && Boolean(session?.address);
}

/** Said when a screen asks the sign-in wallet to sign before its fee-relay step ships. */
export const PLUNKO_WALLET_SIGN_SOON =
  "Your Plunko wallet can receive and hold dollars now. Sending from it comes in the next update. Nothing was sent.";
