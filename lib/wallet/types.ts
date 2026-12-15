import type { ReactNode } from "react";

import type { SentTransaction, TableGroup, TradeCheck } from "./trade-send";

export type WalletMode = "wallet" | "preview";

export type WalletContextValue = {
  address: string | null;
  /** "wallet-app": connected over MWA (or a browser wallet). "plunko": the wallet made at a Google or email sign-in. */
  source: "wallet-app" | "plunko" | null;
  connected: boolean;
  connecting: boolean;
  mode: WalletMode;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  /**
   * The ONLY signing path the app has (swap, open, close and claims): compile each transaction
   * on the phone (with its lookup tables, if any), refuse anything over 1232 bytes, run `check`
   * (the trade guard or the claim guard) on the decompiled messages, and only then let the
   * wallet sign and send them in order. `check` is required, so no screen can send a list of
   * instructions without a guard. Throws TradeRefusal without opening the wallet when any
   * step fails.
   */
  signAndSendWithTables: (
    groups: TableGroup[],
    options: {
      check: TradeCheck;
      onSent?: (sent: SentTransaction, index: number) => void;
      /**
       * A vault deposit from the sign-in wallet: Plunko's Kora may pay the rent of the saver's
       * share account for this mint (founder, 11 Dec 2026), from a wallet app too when on the relay.
       */
      sponsorRentMint?: string;
      /**
       * This step may go through Plunko's fee relay from a wallet app (founder, 11 Dec 2026:
       * deposit, withdraw, send). The wallet then signs only as the saver; when the relay is off or
       * refuses before anything was sent, the wallet pays its own fee as before. Ignored for the
       * sign-in wallet, which always uses the relay.
       */
      feeRelay?: boolean;
    },
  ) => Promise<SentTransaction[]>;
  clearError: () => void;
};

export type WalletProviderProps = {
  children: ReactNode;
};

export const DEFAULT_WALLET =
  process.env.EXPO_PUBLIC_DEFAULT_WALLET?.trim() ||
  "Eqe1TL2D4Dj6aYJHrVxF4vuHmSMyGwQQSQRurwGP1Rwm";

/**
 * The site wallets show for Plunko (Mobile Wallet Adapter identity; SIWS_DOMAIN is its host). Not
 * PLUNKO_SITE_URL: Seed Vault flags plunkoai.vercel.app as a scam site (13 Dec 2026). The landing at
 * www.plunko.app serves the identity's icon.png. EXPO_PUBLIC_APP_IDENTITY_URI still overrides it.
 */
export const APP_IDENTITY_DEFAULT_URI = "https://www.plunko.app";

export const APP_IDENTITY = {
  name: "Plunko AI",
  uri: process.env.EXPO_PUBLIC_APP_IDENTITY_URI?.trim() || APP_IDENTITY_DEFAULT_URI,
  icon: "icon.png",
};

/**
 * The phone reads the chain itself through the keyless public RPC. A browser cannot: that RPC
 * answers 403 to any request with a browser Origin, so the web build goes through Plunko's
 * one-call proxy (server/services/solana-rpc-proxy.ts) on the API it already talks to.
 */
export function pickMainnetRpc(input: { configured?: string; isBrowser: boolean; apiBase?: string; origin?: string }): string {
  const configured = input.configured?.trim();
  if (configured) return configured;
  if (input.isBrowser) {
    const base = (input.apiBase?.trim() || input.origin || "").replace(/\/+$/, "");
    if (base) return `${base}/api/solana-rpc`;
  }
  return "https://api.mainnet-beta.solana.com";
}

const isBrowser = typeof document !== "undefined" && typeof window !== "undefined";

export const MAINNET_RPC = pickMainnetRpc({
  configured: process.env.EXPO_PUBLIC_SOLANA_RPC_URL,
  isBrowser,
  apiBase: process.env.EXPO_PUBLIC_API_BASE_URL,
  origin: isBrowser ? window.location.origin : undefined,
});
