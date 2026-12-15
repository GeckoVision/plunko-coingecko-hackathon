// Send SOL out of the sign-in wallet. A Google, Apple or email wallet holds no SOL on purpose
// (Plunko's fee service pays the network fee), but SOL sent to it by mistake must be able to
// leave. One System transfer from the saver to the recipient; the guard refuses anything else.
// Solana's rules decide the two refusals here: an account holding SOL must keep at least the
// rent-exempt minimum (890,880 lamports for a plain wallet) or be emptied to zero, and a
// transfer that creates a new wallet must bring at least that minimum. Pure: no React, no network.
import { getBase64Decoder, getBase64Encoder } from "@solana/kit";

import type { Tr } from "./i18n/catalog";
import type { SerializedInstruction } from "./portfolio";
import { SEND_REFUSALS, SYSTEM_PROGRAM, SendRefusal, isSolanaAddress } from "./send";

export const LAMPORTS_PER_SOL = 1_000_000_000n;
/** Rent-exempt minimum of a plain wallet (0 data bytes): (128 + 0) * 3480 * 2 lamports. */
export const RENT_EXEMPT_LAMPORTS = 890_880n;
const SYSTEM_TRANSFER = 2;

export interface SolSendRequest {
  owner: string;
  recipient: string;
  lamports: bigint;
}

/** "0.5" -> 500000000n; null for anything that is not a positive SOL amount (9 decimals). */
export function solLamports(text: string): bigint | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d{1,9}(\.\d{1,9})?$/.test(clean)) return null;
  const [whole, fraction = ""] = clean.split(".");
  const lamports = BigInt(whole) * LAMPORTS_PER_SOL + BigInt((fraction + "000000000").slice(0, 9));
  return lamports > 0n ? lamports : null;
}

/** 890880n -> "0.00089088"; trailing zeros dropped, at least one decimal place kept. */
export function formatSol(lamports: bigint): string {
  const whole = lamports / LAMPORTS_PER_SOL;
  const fraction = (lamports % LAMPORTS_PER_SOL).toString().padStart(9, "0").replace(/0+$/, "");
  return `${whole.toString()}.${fraction || "0"}`;
}

/** The same figure as the screen writes it: "0.00089088" in English, "0,00089088" in Portuguese and Spanish. */
export function formatSolShown(lamports: bigint, t?: Tr): string {
  const text = formatSol(lamports);
  return t && t.locale !== "en" ? text.replace(".", ",") : text;
}

/** Why Solana would refuse a SOL send, in English; collected as en.moneyMove.sol. */
export const SOL_COPY = {
  short: "Your wallet holds less SOL than that.",
  dustLeft: (min: string) => `That would leave less than ${min} SOL in your wallet, and Solana won't keep an amount that small. Send all of it, or leave at least ${min} SOL.`,
  newWallet: (min: string) => `That wallet is new to Solana, and a new wallet needs at least ${min} SOL to exist. Send ${min} SOL or more.`,
} as const;

const MIN_TEXT = formatSol(RENT_EXEMPT_LAMPORTS);
export const SOL_SHORT = SOL_COPY.short;
export const SOL_DUST_LEFT = SOL_COPY.dustLeft(MIN_TEXT);
export const SOL_NEW_WALLET = SOL_COPY.newWallet(MIN_TEXT);

/**
 * Why Solana would refuse this send, in a plain sentence, or null when it can go. The saver pays
 * no fee (Kora does), so the whole balance can leave. `recipientExists` is null while unknown.
 */
export function solSendProblem(input: { balance: bigint; lamports: bigint; recipientExists: boolean | null }, t?: Tr): string | null {
  const words = t?.copy.moneyMove.sol ?? SOL_COPY;
  const min = formatSolShown(RENT_EXEMPT_LAMPORTS, t);
  if (input.lamports > input.balance) return words.short;
  const left = input.balance - input.lamports;
  if (left > 0n && left < RENT_EXEMPT_LAMPORTS) return words.dustLeft(min);
  if (input.recipientExists === false && input.lamports < RENT_EXEMPT_LAMPORTS) return words.newWallet(min);
  return null;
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

function checkRequest(request: SolSendRequest): void {
  if (!isSolanaAddress(request.owner)) throw new SendRefusal(SEND_REFUSALS.ownerUnreadable);
  if (!isSolanaAddress(request.recipient)) throw new SendRefusal(SEND_REFUSALS.notAddress);
  if (request.recipient === request.owner) throw new SendRefusal(SEND_REFUSALS.ownWallet);
  if (request.lamports <= 0n) throw new SendRefusal(SEND_REFUSALS.solZero);
}

/** The one instruction: a System transfer from the saver's wallet. Nothing else moves. */
export function buildSolSendInstructions(request: SolSendRequest): SerializedInstruction[] {
  checkRequest(request);
  return [
    {
      programId: SYSTEM_PROGRAM,
      keys: [
        { pubkey: request.owner, isSigner: true, isWritable: true },
        { pubkey: request.recipient, isSigner: false, isWritable: true },
      ],
      data: b64.decode(new Uint8Array([SYSTEM_TRANSFER, 0, 0, 0, ...u64le(request.lamports)])),
    },
  ];
}

const sameBytes = (a: string, b: string) => {
  const x = fromB64.encode(a);
  const y = fromB64.encode(b);
  return x.length === y.length && x.every((byte, i) => byte === y[i]);
};

/** The guard for one compiled SOL send: exactly the transfer Plunko built, nothing added. */
export function checkSolSendMessage(request: SolSendRequest, groups: SerializedInstruction[][]): { ok: true } | { ok: false; reason: string } {
  try {
    const [want] = buildSolSendInstructions(request);
    if (groups.length !== 1) throw new SendRefusal(SEND_REFUSALS.oneTransaction);
    const got = groups[0];
    if (got.length !== 1) throw new SendRefusal(SEND_REFUSALS.extra);
    const have = got[0];
    if (have.programId !== want.programId) throw new SendRefusal(SEND_REFUSALS.program);
    if (have.keys.length !== want.keys.length || have.keys.some((key, k) => key.pubkey !== want.keys[k].pubkey)) {
      throw new SendRefusal(SEND_REFUSALS.account);
    }
    if (!sameBytes(have.data, want.data)) throw new SendRefusal(SEND_REFUSALS.amount);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : SEND_REFUSALS.cantCheck };
  }
}
