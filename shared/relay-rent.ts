import type { SerializedInstruction } from "./portfolio";
import { KAMINO_VAULTS } from "./vault";

/**
 * The one account Plunko's Kora may pay rent for (founder, 11 Dec 2026): a saver's Kamino vault
 * share account, created with Associated Token CreateIdempotent on their first deposit. The phone
 * (lib/wallet/relay-send.ts), the vault preparation (server/services/vault.ts) and the relay route
 * (server/services/relay.ts) all read it from here, so the three cannot drift apart.
 */

export const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const CREATE_IDEMPOTENT_BASE64 = "AQ==";

/** Every vault share mint Plunko saves in. */
export const VAULT_SHARE_MINTS: readonly string[] = Object.freeze(Object.values(KAMINO_VAULTS).map((vault) => vault.sharesMint));

/** A CreateIdempotent of `owner`'s account for `mint` (keys: payer, account, wallet, mint, system, token). */
export function isShareCreate(instruction: SerializedInstruction, owner: string, mint: string): boolean {
  return (
    instruction.programId === ASSOCIATED_TOKEN_PROGRAM &&
    instruction.data === CREATE_IDEMPOTENT_BASE64 &&
    instruction.keys.length === 6 &&
    instruction.keys[2]?.pubkey === owner &&
    instruction.keys[3]?.pubkey === mint &&
    VAULT_SHARE_MINTS.includes(mint)
  );
}

/** Swap the payer of the saver's share-account create from `from` to `to`; nothing else changes. */
export function swapSharePayer(instructions: SerializedInstruction[], owner: string, mint: string, from: string, to: string): { instructions: SerializedInstruction[]; swapped: number } {
  let swapped = 0;
  const out = instructions.map((instruction) => {
    if (!isShareCreate(instruction, owner, mint) || instruction.keys[0]?.pubkey !== from) return instruction;
    swapped += 1;
    return { ...instruction, keys: [{ pubkey: to, isSigner: true, isWritable: true }, ...instruction.keys.slice(1)] };
  });
  return { instructions: out, swapped };
}
