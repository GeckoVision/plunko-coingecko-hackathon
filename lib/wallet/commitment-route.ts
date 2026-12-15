// Which signer signs a goal commitment (or a pot or badge text). Pure, so it is tested alone.
//
// Why: on 11 Dec 2026 the Seeker failed "Confirm my goal" for a Google sign-in. The commitment
// signer always opened the Mobile Wallet Adapter (web: a browser wallet), never the Coinbase
// CDP wallet the saver signed in with, so the signature could never match the goal's wallet.
// The source of truth is the same one the relay deposit uses (app/plan/sign.tsx): the wallet
// provider's `source`, from resolveWallet (lib/wallet/wallet-source.ts).
import { getBase58Encoder, getBase64Decoder, getBase64Encoder } from "@solana/kit";

import type { SessionMethod } from "../state/session";
import { verifyWalletSignature } from "../../shared/commitment";

import { SignedPayloadError, type SignedText } from "./commitment-session";
import type { WalletSource } from "./wallet-source";

export type CommitmentRoute =
  | { kind: "embedded"; address: string }
  | { kind: "mwa" }
  | { kind: "web-wallet" }
  | { kind: "unavailable"; reason: string };

export const COMMITMENT_UNAVAILABLE = Object.freeze({
  preview: "The preview can't sign. Sign in with Google, email or a wallet first. Nothing was signed.",
  signedOut: "Sign in first. Nothing was signed.",
  embeddedOff: "Your Plunko account can't sign on this build. Sign in again, or use a wallet app. Nothing was signed.",
  embeddedLoading: "Your Plunko account is still opening. Try again in a moment. Nothing was signed.",
  noWebWallet: "Open Plunko inside a Solana wallet to sign.",
});

export function commitmentRoute(input: {
  /** The wallet provider's `source` (resolveWallet): "plunko" is the CDP wallet made at sign-in. */
  source: WalletSource | null;
  /** The wallet provider's `address`. */
  address: string | null;
  /** The session's way in, or null when signed out. */
  method: SessionMethod | null;
  /** True when CDP is mounted (CdpSignerContext is filled). */
  cdpReady: boolean;
  /**
   * True once CDP has a signed-in user. On a session restored at app start CDP is mounted at
   * once but restores its user a moment later, and refuses to sign until then (12 Dec 2026).
   */
  cdpSignedIn: boolean;
  platform: "native" | "web";
}): CommitmentRoute {
  const walletRoute: CommitmentRoute = input.platform === "native" ? { kind: "mwa" } : { kind: "web-wallet" };
  if (input.source === "plunko") {
    if (!input.address) return { kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.signedOut };
    if (!input.cdpReady) return { kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.embeddedOff };
    if (!input.cdpSignedIn) return { kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.embeddedLoading };
    return { kind: "embedded", address: input.address };
  }
  // A wallet app connected now wins, as it does for every other signature.
  if (input.source === "wallet-app") return walletRoute;
  if (input.method === "preview") return { kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.preview };
  // A wallet sign-in whose wallet is not connected yet: the wallet path connects it first.
  // Signed out too: a shared pot link opens without a session (gateRedirect), and its join
  // text is signed by whichever wallet the visitor connects, as before.
  if (input.method === "wallet" || input.method === null) return walletRoute;
  // An embedded sign-in with no CDP address on hand cannot sign with anything else.
  return { kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.embeddedOff };
}

/**
 * Who signs, for the copy and for profile sync. A Plunko (CDP) wallet reads as "plunko" even while
 * it can't sign yet, so profile sync waits for it instead of treating it as a wallet app.
 */
export function commitmentSignedBy(source: WalletSource | null, route: CommitmentRoute): "plunko" | "wallet" {
  return route.kind === "embedded" || source === "plunko" ? "plunko" : "wallet";
}

/** What CDP offers: `useSignSolanaMessage` takes a base64 message and returns the signature string. */
export type CdpMessageSigner = { signMessage: (owner: string, messageBase64: string) => Promise<string> };

/** CDP's `message` is base64 of the exact bytes to sign (cdp-core SignSolanaMessageOptions). */
export function cdpMessageArg(messageBytes: Uint8Array): string {
  return getBase64Decoder().decode(messageBytes);
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * CDP documents the signature as base58 (cdp-api-client SignSolanaMessageWithEndUserAccount200).
 * Base64 is accepted too, so a format change upstream reads as a signature, not as a mismatch.
 * Anything that is not 64 bytes is refused.
 */
export function decodeCdpSignature(signature: string, messageLength: number): Uint8Array {
  const text = signature.trim();
  if (BASE58.test(text)) {
    try {
      const bytes = new Uint8Array(getBase58Encoder().encode(text));
      if (bytes.length === 64) return bytes;
    } catch {
      // Not base58 after all; try base64.
    }
  }
  if (BASE64.test(text)) {
    try {
      const bytes = new Uint8Array(getBase64Encoder().encode(text.replace(/-/g, "+").replace(/_/g, "/")));
      if (bytes.length === 64) return bytes;
    } catch {
      // Falls through to the refusal.
    }
  }
  throw new SignedPayloadError(text.length, messageLength);
}

/** Sign the text built for the CDP address and check the signature before anything keeps it. */
export async function signWithCdp(cdp: CdpMessageSigner, address: string, build: (address: string) => string): Promise<SignedText> {
  const message = new TextEncoder().encode(build(address));
  const raw = await cdp.signMessage(address, cdpMessageArg(message));
  const signature = decodeCdpSignature(raw, message.length);
  verifyWalletSignature({ messageBytes: message, signature, address });
  return { address, message, signature };
}

/**
 * Run the route. The embedded route never reaches `walletSign` (MWA or the browser wallet):
 * a CDP saver must not see a wallet app's Connect sheet.
 */
export async function signForRoute(
  route: CommitmentRoute,
  deps: { cdp: CdpMessageSigner | null; walletSign: (build: (address: string) => string) => Promise<SignedText> },
  build: (address: string) => string,
): Promise<SignedText> {
  if (route.kind === "unavailable") throw new Error(route.reason);
  if (route.kind === "embedded") {
    if (!deps.cdp) throw new Error(COMMITMENT_UNAVAILABLE.embeddedOff);
    return signWithCdp(deps.cdp, route.address, build);
  }
  return deps.walletSign(build);
}
