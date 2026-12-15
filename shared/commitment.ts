// A signed goal commitment: the wallet signs a short plain-text promise, never a transaction.
// It costs no SOL, so a judge or a first-time user with an empty wallet still completes a real
// signature. Pure: the text is built and checked here; the screens only ask the wallet to sign.
import { ed25519 } from "@noble/curves/ed25519";
import { getAddressEncoder, getBase58Decoder, getBase58Encoder, type Address } from "@solana/kit";

import { makeNonce, walletBytes } from "../lib/wallet/siws";
import type { Tr } from "./i18n/catalog";

export const COMMITMENT_HEADER = "Plunko AI goal commitment";
/** AsyncStorage key for the one stored commitment. Bump the version, never reuse the key. */
export const COMMITMENT_STORAGE_KEY = "kobby:commitment:v1";

/**
 * The goal promise's words. The user confirms a goal; the wallet signing the message is said in a
 * small note, not on the button. What is signed is unchanged (buildCommitmentMessage).
 */
export const COMMITMENT_COPY = Object.freeze({
  confirm: "Confirm my goal",
  waiting: "Waiting for your wallet…",
  intro: "Confirm your goal as a promise to yourself. It is a message, not a payment: it costs nothing and moves no money.",
  signedNote: "Signed by your wallet. It moves no money.",
  copiedLabel: "Signed by your wallet",
  /** The line under a signed commitment. */
  signedMoment: "Signed by your own wallet. It moved no money. It is your promise to yourself.",
});

/**
 * The same words for a Google, email or Apple saver, whose Plunko account (Coinbase CDP) signs:
 * no wallet app opens, so none is named.
 */
export const COMMITMENT_COPY_PLUNKO = Object.freeze({
  ...COMMITMENT_COPY,
  waiting: "Signing with your Plunko account…",
  signedNote: "Signed by your Plunko account. It moves no money.",
  copiedLabel: "Signed by your Plunko account",
  signedMoment: "Signed by your Plunko account. It moved no money. It is your promise to yourself.",
});

export type CommitmentCopy = { readonly [K in keyof typeof COMMITMENT_COPY]: string };

export function commitmentCopy(signedBy: "plunko" | "wallet", t?: Tr): CommitmentCopy {
  if (t) return signedBy === "plunko" ? t.copy.commitment.plunko : t.copy.commitment.wallet;
  return signedBy === "plunko" ? COMMITMENT_COPY_PLUNKO : COMMITMENT_COPY;
}

/** The card's other words, in English (collected as en.commitment with both signers' copy). */
export const COMMITMENT_LINES = {
  eyebrow: "Your commitment",
  details: "Details: the text you signed",
  copied: "Copied",
  copy: "Copy the signed text",
  signAgain: "Sign again",
  openInWallet: "Open Plunko inside a Solana wallet to sign.",
  /** "If your phone asks which wallet to use, pick the one you connected (ab12…cd34)". */
  pickWallet: (short: string) => `If your phone asks which wallet to use, pick the one you connected (${short})`,
  /** "Signed by ab12…cd34 on 9 December 2026". */
  signedBy: (short: string, day: string) => `Signed by ${short} on ${day}`,
} as const;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export interface CommitmentPart {
  /** Plain name shown in the message, e.g. "Steakhouse USDC vault". */
  label: string;
  /** Whole percent. */
  pct: number;
}

export interface CommitmentInput {
  goal: string;
  amount: number;
  currency: string;
  /** "YYYY-MM" (or a Date): the month the goal is due. */
  byMonth: string | Date;
  parts: CommitmentPart[];
  address: string;
  nonce: string;
  date: Date;
}

export interface StoredCommitment {
  message: string;
  /** Base58 ed25519 signature over the UTF-8 message. */
  signature: string;
  address: string;
  /** ISO time the signature was checked and stored. */
  at: string;
}

export class CommitmentError extends Error {}

/** One line, no control characters, capped: user text must not be able to add a line. */
export function cleanLine(text: string, max = 60): string {
  const flat = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** 1500 -> "1,500"; 12.5 -> "12.50". Manual so every device prints the same bytes. */
export function formatCommitmentAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) throw new CommitmentError("The amount must be above zero.");
  const cents = Math.round(amount * 100);
  const whole = Math.floor(cents / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = cents % 100;
  return fraction === 0 ? whole : `${whole}.${fraction.toString().padStart(2, "0")}`;
}

/** "2027-06" or a Date -> "June 2027" (UTC). */
export function formatByMonth(byMonth: string | Date): string {
  let year: number;
  let month: number;
  if (byMonth instanceof Date) {
    if (Number.isNaN(byMonth.getTime())) throw new CommitmentError("That date can't be read.");
    year = byMonth.getUTCFullYear();
    month = byMonth.getUTCMonth();
  } else {
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(byMonth.trim());
    if (!match) throw new CommitmentError("The month must look like 2027-06.");
    year = Number(match[1]);
    month = Number(match[2]) - 1;
  }
  if (month < 0 || month > 11) throw new CommitmentError("The month must be 01 to 12.");
  return `${MONTHS[month]} ${year}`;
}

/** [{label, pct}] -> "70% Steakhouse USDC vault, 30% RWA USDC vault". */
export function formatPlanParts(parts: CommitmentPart[]): string {
  if (parts.length === 0) throw new CommitmentError("The plan has no parts.");
  return parts
    .map((part) => {
      if (!Number.isFinite(part.pct) || part.pct <= 0 || part.pct > 100) throw new CommitmentError("Each part needs a percent from 1 to 100.");
      return `${Math.round(part.pct)}% ${cleanLine(part.label, 48)}`;
    })
    .join(", ");
}

/** A fresh nonce from 16 random bytes, in the same shape the SIWS sign-in uses. */
export function commitmentNonce(randomBytes: Uint8Array): string {
  return makeNonce(Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, "0")).join(""));
}

export function buildCommitmentMessage(input: CommitmentInput): string {
  const goal = cleanLine(input.goal);
  if (!goal) throw new CommitmentError("The goal needs a name.");
  const currency = cleanLine(input.currency, 8).toUpperCase();
  if (!/^[A-Z]{3,5}$/.test(currency)) throw new CommitmentError("The currency must be a code like USD.");
  return [
    COMMITMENT_HEADER,
    `I commit to save ${formatCommitmentAmount(input.amount)} ${currency} for ${goal} by ${formatByMonth(input.byMonth)}.`,
    `Plan: ${formatPlanParts(input.parts)}`,
    `Wallet: ${input.address.trim()}`,
    `Date: ${input.date.toISOString()}`,
    `Nonce: ${makeNonce(input.nonce)}`,
  ].join("\n");
}

const toBase58 = (bytes: Uint8Array) => getBase58Decoder().decode(bytes);

function signatureBytes(signature: Uint8Array | string): Uint8Array {
  if (typeof signature !== "string") return walletBytes(signature, 64);
  try {
    return new Uint8Array(getBase58Encoder().encode(signature));
  } catch {
    throw new CommitmentError("The signature is not base58.");
  }
}

/**
 * Checks a signed commitment before Plunko keeps it: the text is a commitment, names this
 * wallet (and this nonce when given), and the signature is that wallet's ed25519 signature
 * over exactly these bytes. Throws CommitmentError otherwise.
 */
export function verifyCommitment(input: {
  message: Uint8Array | string;
  signature: Uint8Array | string;
  address: string;
  nonce?: string;
}): void {
  const messageBytes = typeof input.message === "string" ? new TextEncoder().encode(input.message) : walletBytes(input.message);
  const text = new TextDecoder().decode(messageBytes);
  const lines = text.split("\n");
  if (lines[0] !== COMMITMENT_HEADER) throw new CommitmentError("The wallet signed something that is not a Plunko commitment.");
  if (!lines.includes(`Wallet: ${input.address}`)) throw new CommitmentError("The commitment names a different wallet.");
  if (input.nonce !== undefined && !lines.includes(`Nonce: ${input.nonce}`)) throw new CommitmentError("The signed commitment is stale.");
  verifyWalletSignature({ messageBytes, signature: input.signature, address: input.address });
}

/**
 * The one ed25519 check for a text a wallet signed: the signature is 64 bytes and is this
 * address's signature over exactly these bytes. The badge request (shared/onchain-badges.ts)
 * uses it too, so both proofs take the same path.
 */
export function verifyWalletSignature(input: { messageBytes: Uint8Array; signature: Uint8Array | string; address: string }): void {
  const signature = signatureBytes(input.signature);
  if (signature.length !== 64) throw new CommitmentError("The wallet returned no valid signature.");
  let publicKey: Uint8Array;
  try {
    publicKey = new Uint8Array(getAddressEncoder().encode(input.address as Address));
  } catch {
    throw new CommitmentError("That wallet address can't be read.");
  }
  let valid = false;
  try {
    valid = ed25519.verify(signature, input.messageBytes, publicKey);
  } catch {
    valid = false;
  }
  if (!valid) throw new CommitmentError("The signature does not match the wallet.");
}

/** Verify, then shape what is stored. The message kept is the exact text that was signed. */
export function commitmentRecord(input: {
  message: Uint8Array | string;
  signature: Uint8Array;
  address: string;
  nonce?: string;
  at: Date;
}): StoredCommitment {
  verifyCommitment(input);
  const messageBytes = typeof input.message === "string" ? new TextEncoder().encode(input.message) : walletBytes(input.message);
  return {
    message: new TextDecoder().decode(messageBytes),
    signature: toBase58(walletBytes(input.signature, 64)),
    address: input.address,
    at: input.at.toISOString(),
  };
}

/** Strict parse of the stored JSON; re-verifies the signature so a hand-edited record reads as none. */
export function parseStoredCommitment(raw: string | null): StoredCommitment | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredCommitment>;
    if (typeof value.message !== "string" || typeof value.signature !== "string" || typeof value.address !== "string" || typeof value.at !== "string") {
      return null;
    }
    verifyCommitment({ message: value.message, signature: value.signature, address: value.address });
    return { message: value.message, signature: value.signature, address: value.address, at: value.at };
  } catch {
    return null;
  }
}

/** "ab12…cd34" */
export function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** "Signed by ab12…cd34 on 9 December 2026" (UTC). The signed text itself stays English: it is what was signed. */
export function signedLine(record: StoredCommitment, t?: Tr): string {
  const at = new Date(record.at);
  const months = t?.copy.dates.months ?? MONTHS;
  const day = Number.isNaN(at.getTime())
    ? record.at
    : t
      ? t.copy.dates.dayMonthYear(at.getUTCDate(), months[at.getUTCMonth()], at.getUTCFullYear())
      : `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
  return (t?.copy.commitment ?? COMMITMENT_LINES).signedBy(shortAddress(record.address), day);
}
