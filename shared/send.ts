// Send USDC from the user's own wallet to another Solana wallet. The phone builds the two
// instructions itself (create the recipient's USDC account if it is missing, then a checked
// transfer), and the guard below refuses any compiled message that is not exactly those two:
// same programs, same accounts in the same order, same bytes. Capped at $50 like every other
// move in Plunko. Pure: no React, no network beyond the PDA derivation.
import { address, getAddressEncoder, getBase64Decoder, getBase64Encoder, getProgramDerivedAddress } from "@solana/kit";

import type { Tr } from "./i18n/catalog";
import { formatMoney as formatLocal } from "./i18n/format";
import type { SerializedInstruction } from "./portfolio";
import { USDC_MINT } from "./trade";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const USDC_DECIMALS = 6;
export const SEND_MAX_USD = 50;
export const SEND_MIN_USD = 0.01;

const ATA_CREATE_IDEMPOTENT = 1;
const TOKEN_TRANSFER_CHECKED = 12;

export class SendRefusal extends Error {}

/**
 * Why the phone refuses a send, in English. The refusal's message stays English (logs, tests); the
 * screen shows it in the reader's language through sendRefusalLine.
 */
export const SEND_REFUSALS = {
  ownerUnreadable: "Your wallet address can't be read.",
  notAddress: "That doesn't look like a Solana address.",
  ownWallet: "That is your own wallet.",
  oneTransaction: "A send is one transaction.",
  extra: "The transaction holds something other than the transfer Plunko built.",
  program: "The transaction calls a program Plunko did not put there.",
  account: "The transfer names an account Plunko did not put there.",
  amount: "The transfer amount is not the one you typed.",
  cantCheck: "Plunko couldn't check this transfer.",
  solZero: "Type an amount of SOL above zero.",
  /** "Plunko sends up to $50 at a time." */
  cap: (max: string) => `Plunko sends up to ${max} at a time.`,
} as const;

type RefusalKey = Exclude<keyof typeof SEND_REFUSALS, "cap">;

/**
 * A refusal's English message in the screen's language. Any other message (the wallet's own, the
 * network's) comes back unchanged for the caller to handle.
 */
export function sendRefusalLine(message: string, t?: Tr): string {
  if (!t) return message;
  const words = t.copy.moneyMove.refusals;
  if (message === SEND_REFUSALS.cap(`$${SEND_MAX_USD}`)) return words.cap(formatLocal(SEND_MAX_USD, "USD", t.locale));
  const key = (Object.keys(SEND_REFUSALS) as (keyof typeof SEND_REFUSALS)[]).find((k) => k !== "cap" && SEND_REFUSALS[k] === message) as RefusalKey | undefined;
  return key ? words[key] : message;
}

export interface SendRequest {
  owner: string;
  recipient: string;
  /** Whole USDC atomic units (6 decimals). */
  atomic: bigint;
  /**
   * Solana Pay reference keys from a scanned code: read-only accounts named on the transfer so the
   * payee can find the payment. They sign nothing and receive nothing.
   */
  references?: readonly string[];
}

/** The most reference keys a scanned code may carry. */
export const SEND_MAX_REFERENCES = 4;

/** "12.5" -> 12500000n; null for anything that is not a positive amount up to the cap. */
export function sendAtomic(text: string, maxUsd = SEND_MAX_USD): bigint | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(clean)) return null;
  const [whole, fraction = ""] = clean.split(".");
  const atomic = BigInt(whole) * 1_000_000n + BigInt((fraction + "000000").slice(0, 6));
  if (atomic < BigInt(Math.round(SEND_MIN_USD * 1e6)) || atomic > BigInt(maxUsd) * 1_000_000n) return null;
  return atomic;
}

export function isSolanaAddress(text: string): boolean {
  try {
    return getAddressEncoder().encode(address(text.trim())).length === 32;
  } catch {
    return false;
  }
}

/** A pasted address, or a Solana Pay link ("solana:<address>?amount=..."), to the address. */
export function recipientFromText(text: string): string | null {
  const trimmed = text.trim();
  const pay = /^solana:([1-9A-HJ-NP-Za-km-z]{32,44})(?:\?|$)/.exec(trimmed);
  const candidate = pay ? pay[1] : trimmed;
  return isSolanaAddress(candidate) ? candidate : null;
}

export async function usdcAccountOf(owner: string): Promise<string> {
  const encoder = getAddressEncoder();
  const [ata] = await getProgramDerivedAddress({
    programAddress: address(ATA_PROGRAM),
    seeds: [encoder.encode(address(owner)), encoder.encode(address(TOKEN_PROGRAM)), encoder.encode(address(USDC_MINT))],
  });
  return ata;
}

function u64le(value: bigint): number[] {
  const out: number[] = [];
  let rest = value;
  for (let i = 0; i < 8; i += 1) {
    out.push(Number(rest & 0xffn));
    rest >>= 8n;
  }
  return out;
}

const b64 = getBase64Decoder();
const fromB64 = getBase64Encoder();

function checkRequest(request: SendRequest): void {
  if (!isSolanaAddress(request.owner)) throw new SendRefusal(SEND_REFUSALS.ownerUnreadable);
  if (!isSolanaAddress(request.recipient)) throw new SendRefusal(SEND_REFUSALS.notAddress);
  if (request.recipient === request.owner) throw new SendRefusal(SEND_REFUSALS.ownWallet);
  if (request.atomic <= 0n || request.atomic > BigInt(SEND_MAX_USD) * 1_000_000n) {
    throw new SendRefusal(SEND_REFUSALS.cap(`$${SEND_MAX_USD}`));
  }
  const references = request.references ?? [];
  if (references.length > SEND_MAX_REFERENCES || references.some((key) => !isSolanaAddress(key) || key === request.owner)) {
    throw new SendRefusal(SEND_REFUSALS.account);
  }
}

/** The two instructions, in order. The owner pays the recipient's account rent if it is missing. */
export async function buildSendInstructions(request: SendRequest): Promise<SerializedInstruction[]> {
  checkRequest(request);
  const [source, destination] = await Promise.all([usdcAccountOf(request.owner), usdcAccountOf(request.recipient)]);
  return [
    {
      programId: ATA_PROGRAM,
      keys: [
        { pubkey: request.owner, isSigner: true, isWritable: true },
        { pubkey: destination, isSigner: false, isWritable: true },
        { pubkey: request.recipient, isSigner: false, isWritable: false },
        { pubkey: USDC_MINT, isSigner: false, isWritable: false },
        { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      ],
      data: b64.decode(new Uint8Array([ATA_CREATE_IDEMPOTENT])),
    },
    {
      programId: TOKEN_PROGRAM,
      keys: [
        { pubkey: source, isSigner: false, isWritable: true },
        { pubkey: USDC_MINT, isSigner: false, isWritable: false },
        { pubkey: destination, isSigner: false, isWritable: true },
        { pubkey: request.owner, isSigner: true, isWritable: false },
        ...(request.references ?? []).map((pubkey) => ({ pubkey, isSigner: false, isWritable: false })),
      ],
      data: b64.decode(new Uint8Array([TOKEN_TRANSFER_CHECKED, ...u64le(request.atomic), USDC_DECIMALS])),
    },
  ];
}

const sameBytes = (a: string, b: string) => {
  const x = fromB64.encode(a);
  const y = fromB64.encode(b);
  return x.length === y.length && x.every((byte, i) => byte === y[i]);
};

/**
 * The guard for one compiled send: exactly the two instructions Plunko built, nothing added,
 * nothing reordered. Signer and writable flags may differ after compiling (the fee payer is
 * always a writable signer), so the check compares programs, account keys in order, and data.
 */
export async function checkSendMessage(request: SendRequest, groups: SerializedInstruction[][]): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const expected = await buildSendInstructions(request);
    if (groups.length !== 1) throw new SendRefusal(SEND_REFUSALS.oneTransaction);
    const got = groups[0];
    if (got.length !== expected.length) throw new SendRefusal(SEND_REFUSALS.extra);
    expected.forEach((want, i) => {
      const have = got[i];
      if (have.programId !== want.programId) throw new SendRefusal(SEND_REFUSALS.program);
      if (have.keys.length !== want.keys.length || have.keys.some((key, k) => key.pubkey !== want.keys[k].pubkey)) {
        throw new SendRefusal(SEND_REFUSALS.account);
      }
      if (!sameBytes(have.data, want.data)) throw new SendRefusal(SEND_REFUSALS.amount);
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : SEND_REFUSALS.cantCheck };
  }
}

/** Figma 4d: the one box a saver must read before pasting the address into an exchange. Both can leave the wallet. */
export const RECEIVE_WARNING_TITLE = "Send only USDC or SOL, on Solana.";
export const RECEIVE_WARNING_BODY = "Other tokens or networks can be lost.";

/** The Solana Pay link a Receive QR code holds: any wallet that scans it can pay USDC to this address. */
export function receiveLink(owner: string, amountUsd?: number): string {
  const params = [`spl-token=${USDC_MINT}`, "label=Plunko%20AI"];
  if (amountUsd !== undefined && Number.isFinite(amountUsd) && amountUsd > 0) params.unshift(`amount=${amountUsd}`);
  return `solana:${owner}?${params.join("&")}`;
}

/** "$12.50" in English, "US$ 12,50" in Portuguese and Spanish (with a Tr). */
export function formatAtomicUsd(atomic: bigint, t?: Tr): string {
  if (t) return formatLocal(Number(atomic) / 1e6, "USD", t.locale, { decimals: 2 });
  const whole = atomic / 1_000_000n;
  const cents = (atomic % 1_000_000n) / 10_000n;
  return `$${whole.toString()}.${cents.toString().padStart(2, "0")}`;
}

/** Receive (Figma 4d), in English; collected as en.moneyMove.receive. */
export const RECEIVE_COPY = {
  eyebrow: "Receive",
  title: "Send USDC to your wallet",
  qrLabel: "QR code to pay USDC to your wallet",
  copyAddress: "Copy address",
  copied: "Address copied",
  warningTitle: RECEIVE_WARNING_TITLE,
  warningBody: RECEIVE_WARNING_BODY,
  arrives: (wallet: string) => `It arrives straight in your own wallet (${wallet}); Plunko never holds it.`,
  sent: "I've sent it",
  detailsTitle: "Details: from an exchange",
  details:
    "On the exchange, choose USDC and the Solana network, then paste this address. Another network or another token can be lost. The QR code is a Solana Pay link, so a Solana wallet that scans it fills in USDC for you.",
  connect: "Connect your wallet to show its address.",
  connectButton: "Connect wallet",
  readsOnly: "Plunko only reads your wallet. It can't move money without your signature.",
  askLabel: "Ask for an amount (optional)",
  askPlaceholder: "Amount in USDC",
  askA11y: "Amount of USDC to ask for",
  /** "The code asks for $5.00." */
  asking: (amount: string) => `The code asks for ${amount}. Whoever scans it sees that amount before signing.`,
} as const;

/** Send, in English; collected as en.moneyMove.send. */
export const SEND_COPY = {
  eyebrow: "Send",
  titleUsdc: "Send USDC",
  titleSol: "Send SOL",
  confirming: "Sent. Waiting for Solana to confirm…",
  /** "Sent 0.5 SOL to 4Nd1…mBq9." */
  sentSol: (amount: string, to: string) => `Sent ${amount} SOL to ${to}.`,
  /** "Sent $12.50 to 4Nd1…mBq9." */
  sentUsdc: (amount: string, to: string) => `Sent ${amount} to ${to}.`,
  refused: "Solana refused the transfer. Nothing moved.",
  solscan: "See it on Solscan",
  copySignature: "Copy the signature",
  whatMoves: "What will move",
  checkSol: "Check the first and last 4 characters with the person you're paying. A transfer on Solana can't be undone. Plunko pays the network fee.",
  checkUsdc:
    "Check the first and last 4 characters with the person you're paying. A transfer on Solana can't be undone. If they have no USDC account yet, your wallet also pays its small rent in SOL.",
  waitingWallet: "Waiting for your wallet…",
  signSend: "Sign and send",
  change: "Change",
  to: "To",
  toPlaceholder: "A Solana address or a name.skr",
  toA11y: "Recipient address or .skr name",
  invalid: "That doesn't look like a Solana address or a .skr name.",
  lookingUp: (name: string) => `Looking up ${name}…`,
  ownWallet: "That is your own wallet.",
  amountSol: "Amount, in SOL",
  amountSolA11y: "Amount in SOL",
  inWalletSol: (amount: string) => `In your wallet: ${amount} SOL`,
  sendAll: "Send all",
  solZero: "Type an amount of SOL above zero.",
  review: "Review",
  amountUsdc: "Amount, in USDC",
  amountUsdcA11y: "Amount in USDC",
  upTo: (max: string) => `Up to ${max}`,
  range: (min: string, max: string) => `Plunko sends from ${min} up to ${max} at a time.`,
  shortUsdc: "Your wallet holds less USDC than that.",
  connect: "Connect your wallet to send.",
  connectButton: "Connect wallet",
  notSent: "The wallet didn't send it. Nothing moved.",
  detailsTitle: "Details: what Plunko checks",
  details: (minSol: string) =>
    `This phone builds the transfer itself. For USDC: create the person's USDC account if it is missing, then move exactly this amount. For SOL: one transfer from your wallet, nothing else; Solana keeps a wallet only above ${minSol} SOL, so send all of it or leave at least that. Before your wallet opens, Plunko compiles the transaction and refuses it if it holds anything else. Your wallet signs and sends it; Plunko never holds a key.`,
} as const;
