import { NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

import { truncateAddress } from "../../shared/kobby";
import type { ClaimGroup, SerializedInstruction } from "../../shared/portfolio";

// SPL token account layout (shared by Token-2022): mint 0..32, owner 32..64, amount u64 at 64.
const TOKEN_ACCOUNT_AMOUNT_OFFSET = 64;
// SPL mint layout: decimals u8 at 44.
const MINT_DECIMALS_OFFSET = 44;
const TOKEN_CLOSE_ACCOUNT = 9;

const TOKEN_PROGRAMS = new Set([TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()]);

export function isTokenProgram(programId: string): boolean {
  return TOKEN_PROGRAMS.has(programId);
}

export function tokenAccountAmount(data: Uint8Array | null | undefined): bigint | null {
  if (!data || data.length < TOKEN_ACCOUNT_AMOUNT_OFFSET + 8) return null;
  return Buffer.from(data).readBigUInt64LE(TOKEN_ACCOUNT_AMOUNT_OFFSET);
}

export function mintDecimals(data: Uint8Array | null | undefined): number | null {
  if (!data || data.length <= MINT_DECIMALS_OFFSET) return null;
  return data[MINT_DECIMALS_OFFSET];
}

/** The owner's canonical ATA for a mint; owners off the curve (PDAs) are not accepted. */
export function ownerAta(mint: string, owner: string, tokenProgram: string): string {
  return getAssociatedTokenAddressSync(
    new PublicKey(mint),
    new PublicKey(owner),
    false,
    new PublicKey(tokenProgram),
  ).toBase58();
}

export function appearsInClaim(account: string, instructions: SerializedInstruction[][]): boolean {
  return instructions.some((group) =>
    group.some((instruction) => instruction.keys.some((key) => key.pubkey === account)),
  );
}

/**
 * What the simulation says lands in a destination: the sum over groups of post minus
 * pre, in token units. Every group simulates from the same starting state and claims a
 * different bin range, so the deltas add. Null when any group's result is unreadable
 * (for example a wSOL account the claim closes at the end).
 */
export function simulatedReceive(
  pre: bigint | null,
  posts: Array<bigint | null>,
  decimals: number | null,
): number | null {
  if (pre === null || decimals === null || posts.length === 0) return null;
  let delta = 0n;
  for (const post of posts) {
    if (post === null) return null;
    delta += post - pre;
  }
  if (delta < 0n) return null;
  return Number(delta) / 10 ** decimals;
}

export function closeAccountWarnings(groups: ClaimGroup[], owner: string): string[] {
  const closed = new Set<string>();
  for (const instruction of groups.flatMap((group) => group.instructions)) {
    if (!isTokenProgram(instruction.programId)) continue;
    if (Buffer.from(instruction.data, "base64")[0] !== TOKEN_CLOSE_ACCOUNT) continue;
    const account = instruction.keys[0]?.pubkey;
    if (account) closed.add(account);
  }
  const wsolAta = ownerAta(NATIVE_MINT.toBase58(), owner, TOKEN_PROGRAM_ID.toBase58());
  return Array.from(closed).map((account) =>
    account === wsolAta
      ? `This claim closes your wrapped-SOL account ${truncateAddress(account, 5)}. The whole wSOL balance in it, including any wSOL you held there before this claim, is unwrapped to SOL in your wallet.`
      : `This claim closes the token account ${truncateAddress(account, 5)}. Its rent deposit goes back to your wallet.`,
  );
}
