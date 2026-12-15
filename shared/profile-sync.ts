// The saver's plan follows their wallet (12 Dec 2026): the words both sides of the sync agree on.
// The phone signs one plain text to open its saved plan; the server rebuilds the same text from
// the request and checks the signature byte for byte. A text, never a transaction: nothing moves.
// Pure: no React, no network.
import { makeNonce } from "../lib/wallet/siws";

export const PROFILE_SESSION_HEADER = "Plunko: open my saved plan";
/** A signed text dated further than this from the server's clock is refused. */
export const PROFILE_SIGNATURE_WINDOW_MS = 10 * 60_000;
/** How long one signature keeps the plan open on a device. */
export const PROFILE_SESSION_DAYS = 30;
/**
 * The largest saved plan, as JSON bytes. The API's body limit is 16 KB for the whole request, so
 * the plan stays well under it with the token and the envelope around it.
 */
export const PROFILE_MAX_BYTES = 12_000;
/** How long the phone waits after a change before it saves the plan to the server. */
export const PROFILE_PUSH_DELAY_MS = 2_000;

export function buildProfileSessionMessage(input: { address: string; date: Date; nonce: string }): string {
  return [
    PROFILE_SESSION_HEADER,
    `Wallet: ${input.address.trim()}`,
    `Date: ${input.date.toISOString()}`,
    `Nonce: ${makeNonce(input.nonce)}`,
  ].join("\n");
}
