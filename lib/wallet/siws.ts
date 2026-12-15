import { APP_IDENTITY } from "./types";
import { ed25519 } from "@noble/curves/ed25519";
import { getAddressEncoder, getBase64Encoder, type Address } from "@solana/kit";

/**
 * Sign-In-With-Solana for Plunko: the wallet signs a short text message, never a transaction.
 * The message names the domain, the statement, a fresh nonce and the time, so an old
 * signature cannot be replayed as a new sign-in.
 */
// Wallets compare the sign-in domain with the app identity's host and warn when they differ.
export const SIWS_DOMAIN = new URL(APP_IDENTITY.uri).host;
export const SIWS_STATEMENT = "Sign in to Plunko";

export type SiwsPayload = {
  domain: string;
  statement: string;
  version: "1";
  nonce: string;
  issuedAt: string;
};

/** The nonce must be alphanumeric and at least 8 characters (EIP-4361, which SIWS follows). */
export function makeNonce(randomHex: string): string {
  const nonce = randomHex.replace(/[^A-Za-z0-9]/g, "");
  if (nonce.length < 8) throw new Error("Nonce too short.");
  return nonce.slice(0, 32);
}

export function buildSignInPayload(nonce: string, issuedAt: Date): SiwsPayload {
  return { domain: SIWS_DOMAIN, statement: SIWS_STATEMENT, version: "1", nonce, issuedAt: issuedAt.toISOString() };
}

/** The SIWS text, for wallets that can sign a message but do not support sign-in natively. */
export function buildSiwsMessage(address: string, payload: SiwsPayload): string {
  return [
    `${payload.domain} wants you to sign in with your Solana account:`,
    address,
    "",
    payload.statement,
    "",
    `Version: ${payload.version}`,
    `Nonce: ${payload.nonce}`,
    `Issued At: ${payload.issuedAt}`,
  ].join("\n");
}

export class SignInCheckError extends Error {}

const BASE64_BYTES = /^[A-Za-z0-9+/_-]+={0,2}$/;

/**
 * Some wallets (the Seeker wallet among them) hand back the signed message and the signature as
 * the ASCII bytes of their base64 text instead of the raw bytes: an 88-byte "signature" that is
 * really base64 for 64 bytes. Decode those; leave raw bytes untouched.
 */
export function walletBytes(bytes: Uint8Array, expectRawLength?: number): Uint8Array {
  if (expectRawLength !== undefined && bytes.length === expectRawLength) return bytes;
  const text = String.fromCharCode(...bytes);
  if (!BASE64_BYTES.test(text)) return bytes;
  try {
    const decoded = new Uint8Array(getBase64Encoder().encode(text.replace(/-/g, "+").replace(/_/g, "/")));
    if (expectRawLength !== undefined && decoded.length !== expectRawLength) return bytes;
    return decoded;
  } catch {
    return bytes;
  }
}

/**
 * Checks what the wallet returned before Plunko trusts it: the message is ours (domain,
 * statement, this nonce, this address) and the signature is a valid ed25519 signature by that
 * address. Throws SignInCheckError otherwise. The signature is not kept afterwards.
 */
export function checkSignIn(input: {
  address: string;
  payload: SiwsPayload;
  signedMessage: Uint8Array;
  signature: Uint8Array;
}): void {
  const signedMessage = walletBytes(input.signedMessage);
  const signature = walletBytes(input.signature, 64);
  const text = new TextDecoder().decode(signedMessage);
  const lines = text.split("\n");
  if (lines[0] !== `${input.payload.domain} wants you to sign in with your Solana account:`) {
    throw new SignInCheckError("The wallet signed a message for a different app.");
  }
  if (lines[1]?.trim() !== input.address) throw new SignInCheckError("The wallet signed for a different account.");
  if (!lines.includes(input.payload.statement)) throw new SignInCheckError("The signed message is not Plunko's.");
  if (!lines.includes(`Nonce: ${input.payload.nonce}`)) throw new SignInCheckError("The signed message is stale.");
  if (signature.length !== 64) throw new SignInCheckError("The wallet returned no valid signature.");
  let publicKey: Uint8Array;
  try {
    publicKey = new Uint8Array(getAddressEncoder().encode(input.address as Address));
  } catch {
    throw new SignInCheckError("The wallet returned an address Plunko cannot read.");
  }
  let valid = false;
  try {
    valid = ed25519.verify(signature, signedMessage, publicKey);
  } catch {
    valid = false;
  }
  if (!valid) throw new SignInCheckError("The signature does not match the wallet.");
}
