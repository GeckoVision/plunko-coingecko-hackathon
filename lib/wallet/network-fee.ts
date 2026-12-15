import { getBase64Encoder } from "@solana/kit";

import type { SerializedInstruction } from "../../shared/portfolio";
import { COMPUTE_BUDGET_PROGRAM_ID } from "./claim-guard";
import { priorityFeeOf } from "./trade-guard";

/** Solana's base fee: 5,000 lamports per signature. Every transaction here has one, the wallet's. */
export const BASE_FEE_LAMPORTS = 5_000n;

/**
 * The network fee for a set of transactions, from the instructions this phone compiled: the base
 * fee plus the priority fee their Compute Budget instructions set, with the guard's own rule (no
 * limit set means the 1.4M ceiling, so it can only overstate). Null when a Compute Budget
 * instruction is unreadable: the review then says "Can't tell" instead of a number.
 */
export function networkFeeLamports(groups: readonly (readonly SerializedInstruction[])[]): bigint | null {
  if (groups.length === 0) return null;
  let total = 0n;
  for (const instructions of groups) {
    const bodies = instructions
      .filter((instruction) => instruction.programId === COMPUTE_BUDGET_PROGRAM_ID)
      .map((instruction) => new Uint8Array(getBase64Encoder().encode(instruction.data)));
    const priority = priorityFeeOf(bodies);
    if (priority === null) return null;
    total += BASE_FEE_LAMPORTS + priority;
  }
  return total;
}
