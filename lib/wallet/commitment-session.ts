// One wallet session per signed text (goal commitment, badge request). Pure and injectable: the
// Android hook (components/kobby/commitment-signer.native.ts) passes the Mobile Wallet Adapter,
// tests pass a fake that counts sessions.
//
// Why one session: on 9 Dec 2026 the Seeker failed "Sign my commitment" twice with
// "Scenario closed while connecting". The old code opened one MWA session to connect, then a
// SECOND one to sign. With several wallet apps installed, Android asks again which wallet to use,
// so the second session can reach a different wallet, or close before it associates.
import { splitSignedPayload } from "./sign-in-errors";

export type SignedText = { address: string; message: Uint8Array; signature: Uint8Array };

/** What one open wallet session offers. `authorize` reuses the stored auth token, as connect() does. */
export interface CommitmentWalletSession {
  authorize(): Promise<{ address: string; addressBase64: string }>;
  signMessages(params: { addresses: string[]; payloads: Uint8Array[] }): Promise<Uint8Array[]>;
}

export interface OneSessionWallet {
  /** Opens exactly ONE wallet session, runs `run` in it, and closes it. */
  transact<T>(run: (session: CommitmentWalletSession) => Promise<T>): Promise<T>;
}

/** The wallet answered, but not with a signature of this message. Carries lengths only, never bytes. */
export class SignedPayloadError extends Error {
  constructor(
    readonly signedLength: number,
    readonly messageLength: number,
  ) {
    super("The wallet returned something that is not a signature.");
    this.name = "SignedPayloadError";
  }
}

/**
 * Authorize, take the address from THAT authorization, build the text for it, sign it: all in
 * one session, so the wallet that signs is the wallet that was authorized.
 */
export async function signCommitmentInOneSession(wallet: OneSessionWallet, build: (address: string) => string): Promise<SignedText> {
  return wallet.transact(async (session) => {
    const account = await session.authorize();
    const address = String(account.address);
    const message = new TextEncoder().encode(build(address));
    const [signedPayload] = await session.signMessages({ addresses: [account.addressBase64], payloads: [message] });
    if (!signedPayload) throw new SignedPayloadError(0, message.length);
    const signature = splitSignedPayload(message, signedPayload);
    if (!signature) throw new SignedPayloadError(signedPayload.length, message.length);
    return { address, message, signature };
  });
}

export const WALLET_SESSION_CLOSED = "The wallet closed before it could sign. Nothing was signed. Try again and pick the wallet you connected.";
export const WALLET_SIGN_CANCELLED = "You closed the wallet before signing. Nothing was signed.";
export const WALLET_SIGN_FAILED = "The wallet couldn't sign right now. Try again.";

const SESSION_CODES = new Set(["ERROR_SESSION_CLOSED", "ERROR_SESSION_TIMEOUT", "ERROR_ASSOCIATION_CANCELLED", "ERROR_AUTHORIZATION_FAILED"]);
/** MWA protocol error -1 is ERROR_AUTHORIZATION_FAILED (SolanaMobileWalletAdapterProtocolErrorCode). */
const PROTOCOL_AUTHORIZATION_FAILED = -1;

/** The MWA error code, when it is a short constant or a number. Anything else is dropped. */
export function walletErrorCode(error: unknown): string | number | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code: unknown }).code;
  if (typeof code === "number" && Number.isFinite(code)) return code;
  if (typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code)) return code;
  return null;
}

/** True when the wallet session or its association closed: the wallet never got to sign. */
export function isWalletSessionFailure(error: unknown): boolean {
  const code = walletErrorCode(error);
  if (typeof code === "string" && SESSION_CODES.has(code)) return true;
  if (code === PROTOCOL_AUTHORIZATION_FAILED && error instanceof Error && error.name === "SolanaMobileWalletAdapterProtocolError") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /scenario closed|association/i.test(message);
}

/**
 * The line the user reads after a failed signature. `isCheckError` marks a CommitmentError,
 * whose own message is already the true reason.
 */
export function commitmentFailureMessage(error: unknown, isCheckError: boolean): string {
  const message = error instanceof Error ? error.message : String(error);
  if (isCheckError) return message;
  if (isWalletSessionFailure(error)) return WALLET_SESSION_CLOSED;
  if (/cancel|declin|reject|dismiss|closed/i.test(message)) return WALLET_SIGN_CANCELLED;
  return WALLET_SIGN_FAILED;
}

/** The error's class name; MWA errors set `name`, a plain subclass only has its constructor. */
function errorClass(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  if (error.name && error.name !== "Error") return error.name;
  return error.constructor?.name || "Error";
}

/**
 * One redacted line for the device log: class, MWA code, payload lengths. Never the message
 * text, the address, the signature or any key.
 */
export function commitmentFailureLog(error: unknown): string {
  const fields: Record<string, string | number> = { class: errorClass(error) };
  const code = walletErrorCode(error);
  if (code !== null) fields.code = code;
  if (error instanceof SignedPayloadError) {
    fields.signedLength = error.signedLength;
    fields.messageLength = error.messageLength;
  }
  return `[kobby] commitment signature failed ${JSON.stringify(fields)}`;
}
