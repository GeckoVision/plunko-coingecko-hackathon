// A raw Solana node error, as plain words. Errors from the RPC, @solana/kit or a wallet's own
// send can reach a screen as "Solana error #-32002; Decode this error by running `npx
// @solana/errors decode ...`" or "custom program error: 0x1771": jargon a saver cannot act on.
// The screen shows one sentence; the raw text goes only behind Details. Pure: no React, and no
// catalog import at run time (en.ts collects RPC_COPY), so the words come in through `t`.
import type { Tr } from "./i18n/catalog";

/** The plain sentences, in English (collected as en.review.rpc). */
export const RPC_COPY = {
  refused: "The network refused this transaction. Nothing was sent.",
  expired: "The transaction took too long and expired. Nothing was sent. Prepare it again.",
} as const;

const EXPIRED = /block ?height exceeded|TransactionExpired|has expired/i;
const RAW = [
  /Solana ?error #?-?\d+/i,
  /@solana\/errors/i,
  /JSON-RPC error/i,
  /Transaction simulation failed/i,
  /custom program error/i,
  /Blockhash not found/i,
  /Error processing Instruction/i,
  /InstructionError/i,
  /failed to send transaction/i,
  /no record of a prior credit/i,
  /insufficient (?:funds|lamports) for (?:fee|rent)/i,
  /Program [1-9A-HJ-NP-Za-km-z]{32,44} failed/i,
  EXPIRED,
];

/** True when the text is a node or SDK error, not a sentence Plunko wrote. */
export function isRpcError(raw: string | null | undefined): boolean {
  const text = (raw ?? "").trim();
  return text.length > 0 && RAW.some((pattern) => pattern.test(text));
}

/**
 * One plain sentence for a raw RPC error, with the raw text kept for Details; null when the text
 * is not one, so the caller keeps its own words.
 */
export function plainRpcError(raw: string | null | undefined, t?: Tr): { line: string; details: string } | null {
  const text = (raw ?? "").trim();
  if (!isRpcError(text)) return null;
  const words = t?.copy.review.rpc ?? RPC_COPY;
  return { line: EXPIRED.test(text) ? words.expired : words.refused, details: text };
}
