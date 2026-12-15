/** How a failed wallet sign-in reads, decided from the wallet's error text. */
export type WalletSignInFailure = "cancelled" | "no-wallet" | "check" | "failed";

export function classifyWalletSignInError(message: string, isCheckError: boolean): WalletSignInFailure {
  if (isCheckError) return "check";
  if (/no installed wallet|WALLET_NOT_FOUND|ActivityNotFound|no wallet/i.test(message)) return "no-wallet";
  if (/dismiss|cancel|closed|reject|declin/i.test(message)) return "cancelled";
  return "failed";
}

/**
 * MWA sign_messages returns "signed payloads". Most wallets append the 64-byte signature to
 * the message; some return the bare signature. Anything else is not a signature of this message.
 */
export function splitSignedPayload(message: Uint8Array, signed: Uint8Array): Uint8Array | null {
  if (signed.length === 64) return signed;
  if (signed.length !== message.length + 64) return null;
  for (let index = 0; index < message.length; index += 1) {
    if (signed[index] !== message[index]) return null;
  }
  return signed.slice(message.length);
}
