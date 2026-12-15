import { formatUsd, truncateAddress } from "../../shared/kobby";
import { DEFAULT_WALLET, type WalletMode } from "./types";

/** Where the Today "Your wallet" card goes when tapped. */
export const WALLET_CARD_ROUTE = "/pools" as const;

export type WalletCardState = "connected" | "connect" | "lookup";

/**
 * The card follows the CONNECTED wallet only. Web never connects, so it offers a
 * read-only lookup; native without a wallet offers to connect. DEFAULT_WALLET never
 * reaches this card.
 */
export function walletCardState(input: { mode: WalletMode; address: string | null }): WalletCardState {
  if (input.mode === "wallet" && input.address) return "connected";
  if (input.mode === "wallet") return "connect";
  return "lookup";
}

/** First 4 and last 4 characters, e.g. "GEgF…VsHF". */
export function shortWallet(address: string): string {
  return truncateAddress(address, 4);
}

type PortfolioSummary = {
  totalValueUsd: number | null;
  totalComplete: boolean;
  totalUnclaimedFeesUsd: number | null;
  positionCount: number;
};

export type WalletCardLines = {
  wallet: string;
  total: string;
  detail: string;
};

/** The words on the connected card, kept here so a test can read them without rendering. */
/** `source` "plunko": the wallet made at a Google or email sign-in, named as Plunko's, not "Connected". */
export function connectedCardLines(address: string, data: PortfolioSummary, source: "wallet-app" | "plunko" | null = "wallet-app"): WalletCardLines {
  const total =
    !data.totalComplete && (data.totalValueUsd ?? 0) > 0
      ? `At least ${formatUsd(data.totalValueUsd)}`
      : formatUsd(data.totalValueUsd);
  const positions = `${data.positionCount} ${data.positionCount === 1 ? "position" : "positions"}`;
  return {
    wallet: `${source === "plunko" ? PLUNKO_WALLET_TITLE : "Connected"} · ${shortWallet(address)}`,
    total,
    detail: `${positions} · fees waiting ${formatUsd(data.totalUnclaimedFeesUsd)}`,
  };
}

/**
 * Wallet errors in plain words. A cancel keeps its own message; anything else (often a
 * technical string from the wallet app) becomes one sentence that says what to do.
 */
export function plainWalletError(message: string | null): string | null {
  if (!message) return null;
  const status = connectFailure(message);
  return `${WALLET_STATUS_COPY[status].title}. ${WALLET_STATUS_COPY[status].body}`;
}

/**
 * The connect states the wallet code can actually tell apart, and nothing more (review 12, 9 Dec
 * 2026). MWA (Android) reports a missing wallet app as ERROR_WALLET_NOT_FOUND ("Found no installed
 * wallet that supports the mobile wallet protocol."); the native provider turns a dismissal into
 * "...cancelled..."; anything else is a plain failure. A wrong account or an expired session has
 * no signal of its own in the provider, so neither is a state here.
 */
/** The wallet Coinbase made at a Google or email sign-in, as the status row and card name it. */
export const PLUNKO_WALLET_TITLE = "Your Plunko wallet";
export const PLUNKO_WALLET_BODY = "Made at your sign-in, secured by Coinbase. Plunko never holds your keys.";

export type WalletStatusKind = "connected" | "connecting" | "idle" | "not-installed" | "cancelled" | "failed" | "unavailable";

export const WALLET_STATUS_COPY: Readonly<Record<WalletStatusKind, { title: string; body: string }>> = Object.freeze({
  connected: { title: "Connected", body: "Your wallet signs every move. Plunko never holds your keys." },
  connecting: { title: "Waiting for your wallet", body: "Approve the request in your wallet app, then come back here." },
  idle: { title: "No wallet connected", body: "Sign with your own wallet. Plunko never holds your money or your keys." },
  "not-installed": {
    title: "No Solana wallet on this phone",
    body: "On Seeker, Seed Vault is built in. Otherwise install Phantom or Solflare, then try again. Nothing changed.",
  },
  cancelled: { title: "Connection cancelled", body: "You closed the wallet before connecting. Nothing changed." },
  failed: { title: "Your wallet didn't connect", body: "Check that a Solana wallet app is installed, then try again. Nothing changed." },
  unavailable: {
    title: "No wallet in this browser",
    body: "On a phone, open Plunko inside Phantom or Solflare, or use the Android app with your Seeker or another Solana wallet.",
  },
});

/**
 * The idle state as Sign words it: Sign is where the wallet first comes into the path. The Me tab
 * keeps the plain idle copy above.
 */
export const WALLET_IDLE_AT_SIGN = Object.freeze({
  title: "Now your wallet comes in",
  body: "Your wallet signs. Plunko never holds your money or your keys.",
});

function connectFailure(message: string): "not-installed" | "cancelled" | "failed" {
  if (/WALLET_NOT_FOUND|no installed wallet/i.test(message)) return "not-installed";
  if (/dismiss|cancel|closed|reject/i.test(message)) return "cancelled";
  return "failed";
}

/** One status for the wallet row on Sign and the card on Me, from what the provider exposes. */
export function walletStatus(input: { mode: WalletMode; address: string | null; connecting: boolean; error: string | null }): WalletStatusKind {
  if (input.mode !== "wallet") return "unavailable";
  if (input.address) return "connected";
  if (input.connecting) return "connecting";
  if (input.error) return connectFailure(input.error);
  return "idle";
}

/**
 * Whose positions a position or claim screen reads. A link that names an owner wins (a
 * lookup of someone else's wallet); otherwise the connected wallet; the saved
 * DEFAULT_WALLET is only the last resort for read-only browsing with nothing connected.
 */
export function resolveOwner(paramOwner: string | string[] | undefined, connected: string | null): string {
  if (typeof paramOwner === "string" && paramOwner) return paramOwner;
  if (connected) return connected;
  return DEFAULT_WALLET;
}
