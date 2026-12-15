import {
  address,
  getAddressEncoder,
  getBase64Encoder,
  getProgramDerivedAddress,
} from "@solana/kit";

import type { Protocol } from "../../shared/kobby";
import type { SerializedInstruction } from "../../shared/portfolio";

/**
 * Fail-closed check the app runs on the phone before it hands a claim to the wallet.
 *
 * The server builds the instructions; this file decides whether the phone will ask the
 * wallet to sign them. Anything it does not recognise is refused, so a compromised or
 * buggy server cannot slip a transfer, a foreign program or a second signer into a claim.
 *
 * The ids and discriminators are written out here so the client bundle does not pull in
 * the Meteora SDKs. tests/claim-guard.test.ts pins every one of them to the value the
 * installed SDK exports, so a SDK upgrade that changes one fails the test suite.
 */

/**
 * Plunko's fee on a claim. Zero by construction: the guard below refuses any transfer or
 * instruction it does not recognise, so no fee can be taken from a claim it lets through.
 */
export const CLAIM_PLATFORM_FEE_BPS = 0;

export const DLMM_PROGRAM_ID = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
export const CP_AMM_PROGRAM_ID = "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG";
export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const COMPUTE_BUDGET_PROGRAM_ID = "ComputeBudget111111111111111111111111111111";
export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";

/** Anchor discriminator of DLMM `claim_fee2`, the instruction the SDK's claimSwapFee emits. */
export const DLMM_CLAIM_FEE2_DISCRIMINATOR = [112, 191, 101, 171, 28, 144, 127, 187] as const;
/** Anchor discriminator of cp-amm `claim_position_fee`, the instruction claimPositionFee2 emits. */
export const CP_AMM_CLAIM_POSITION_FEE_DISCRIMINATOR = [180, 38, 154, 17, 133, 33, 162, 211] as const;

export const MAX_CLAIM_GROUPS = 8;
export const MAX_INSTRUCTIONS_PER_GROUP = 12;
const MAX_COMPUTE_UNITS = 1_400_000;

const TOKEN_CLOSE_ACCOUNT = 9;
const TOKEN_SYNC_NATIVE = 17;
const COMPUTE_SET_UNIT_LIMIT = 2;

// Account positions inside each claim instruction, from the SDK IDLs (pinned by the test).
const CLAIM_LAYOUT = {
  DLMM: {
    programId: DLMM_PROGRAM_ID,
    discriminator: DLMM_CLAIM_FEE2_DISCRIMINATOR,
    pool: 0,
    position: 1,
    destinations: [
      { account: 5, mint: 7, tokenProgram: 9 },
      { account: 6, mint: 8, tokenProgram: 10 },
    ],
  },
  "DAMM v2": {
    programId: CP_AMM_PROGRAM_ID,
    discriminator: CP_AMM_CLAIM_POSITION_FEE_DISCRIMINATOR,
    pool: 1,
    position: 2,
    destinations: [
      { account: 3, mint: 7, tokenProgram: 11 },
      { account: 4, mint: 8, tokenProgram: 12 },
    ],
  },
} as const;

const PROGRAM_NAMES: Record<string, string> = {
  [DLMM_PROGRAM_ID]: "Meteora DLMM",
  [CP_AMM_PROGRAM_ID]: "Meteora DAMM v2",
  [TOKEN_PROGRAM_ID]: "SPL Token",
  [TOKEN_2022_PROGRAM_ID]: "Token-2022",
  [ASSOCIATED_TOKEN_PROGRAM_ID]: "Associated Token Account",
  [COMPUTE_BUDGET_PROGRAM_ID]: "Compute Budget",
};

export type ProgramTouched = { programId: string; name: string };

export type ClaimGuardResult =
  | { ok: true; programs: ProgramTouched[] }
  | { ok: false; reason: string; programs: ProgramTouched[] };

export type ClaimGuardInput = {
  protocol: Protocol;
  owner: string;
  pool: string;
  position: string;
  groups: SerializedInstruction[][];
};

class Refusal extends Error {}

function refuse(reason: string): never {
  throw new Refusal(reason);
}

function decode(data: string): Uint8Array {
  try {
    return new Uint8Array(getBase64Encoder().encode(data));
  } catch {
    return refuse("An instruction carries data Plunko can't read.");
  }
}

function keyAt(instruction: SerializedInstruction, index: number): string {
  const key = instruction.keys[index];
  if (!key) refuse("An instruction is missing an account Plunko expects.");
  return key.pubkey;
}

function startsWith(data: Uint8Array, prefix: readonly number[]): boolean {
  return data.length >= prefix.length && prefix.every((byte, index) => data[index] === byte);
}

async function ownerAta(owner: string, mint: string, tokenProgram: string): Promise<string> {
  const encoder = getAddressEncoder();
  const [ata] = await getProgramDerivedAddress({
    programAddress: address(ASSOCIATED_TOKEN_PROGRAM_ID),
    seeds: [
      encoder.encode(address(owner)),
      encoder.encode(address(tokenProgram)),
      encoder.encode(address(mint)),
    ],
  });
  return ata;
}

function checkTokenInstruction(instruction: SerializedInstruction, data: Uint8Array, owner: string) {
  const known = data[0] === TOKEN_SYNC_NATIVE || data[0] === TOKEN_CLOSE_ACCOUNT;
  if (!known || data.length !== 1) {
    refuse("A token instruction does something other than close or sync an account (for example a transfer).");
  }
  if (data[0] === TOKEN_CLOSE_ACCOUNT && keyAt(instruction, 1) !== owner) {
    refuse("A token-account close would send the balance to an address that isn't your wallet.");
  }
}

function checkAtaInstruction(instruction: SerializedInstruction, data: Uint8Array, owner: string) {
  // 0 or empty = Create, 1 = CreateIdempotent. RecoverNested (2) moves tokens, so it is refused.
  if (data.length > 1 || (data.length === 1 && data[0] !== 0 && data[0] !== 1)) {
    refuse("A token-account instruction does something other than create your token account.");
  }
  if (keyAt(instruction, 0) !== owner || keyAt(instruction, 2) !== owner) {
    refuse("A token-account instruction creates an account for a wallet that isn't yours.");
  }
  const tokenProgram = keyAt(instruction, 5);
  if (tokenProgram !== TOKEN_PROGRAM_ID && tokenProgram !== TOKEN_2022_PROGRAM_ID) {
    refuse("A token-account instruction names an unknown token program.");
  }
}

function checkComputeInstruction(data: Uint8Array) {
  if (data.length !== 5 || data[0] !== COMPUTE_SET_UNIT_LIMIT) {
    refuse("A compute-budget instruction does something other than set the compute limit.");
  }
  const units = data[1] | (data[2] << 8) | (data[3] << 16) | (data[4] * 2 ** 24);
  if (units > MAX_COMPUTE_UNITS) refuse("A compute-budget instruction asks for more than Solana allows.");
}

async function checkClaimInstruction(
  instruction: SerializedInstruction,
  data: Uint8Array,
  input: ClaimGuardInput,
) {
  const layout = CLAIM_LAYOUT[input.protocol];
  if (!startsWith(data, layout.discriminator)) {
    refuse(`A ${PROGRAM_NAMES[layout.programId]} instruction is not the fee claim.`);
  }
  if (keyAt(instruction, layout.pool) !== input.pool || keyAt(instruction, layout.position) !== input.position) {
    refuse("The claim names a different pool or position than the one you opened.");
  }
  for (const destination of layout.destinations) {
    const expected = await ownerAta(
      input.owner,
      keyAt(instruction, destination.mint),
      keyAt(instruction, destination.tokenProgram),
    );
    if (keyAt(instruction, destination.account) !== expected) {
      refuse("The claim would pay fees into a token account that isn't your wallet's own account.");
    }
  }
}

function touched(groups: SerializedInstruction[][]): ProgramTouched[] {
  const ids = Array.from(new Set(groups.flat().map((instruction) => instruction.programId)));
  return ids.map((programId) => ({ programId, name: PROGRAM_NAMES[programId] ?? "Unknown program" }));
}

export async function guardClaim(input: ClaimGuardInput): Promise<ClaimGuardResult> {
  const programs = touched(input.groups);
  try {
    if (input.groups.length === 0) refuse("There is no transaction to sign.");
    if (input.groups.length > MAX_CLAIM_GROUPS) {
      refuse(`This claim needs ${input.groups.length} wallet approvals; Plunko allows at most ${MAX_CLAIM_GROUPS}.`);
    }
    const claimProgram = CLAIM_LAYOUT[input.protocol].programId;
    for (const group of input.groups) {
      if (group.length === 0 || group.length > MAX_INSTRUCTIONS_PER_GROUP) {
        refuse(`A transaction has ${group.length} instructions; Plunko allows 1 to ${MAX_INSTRUCTIONS_PER_GROUP}.`);
      }
      let claims = 0;
      for (const instruction of group) {
        for (const key of instruction.keys) {
          if (key.isSigner && key.pubkey !== input.owner) {
            refuse("The transaction asks for a signature from a key that isn't your wallet.");
          }
        }
        const data = decode(instruction.data);
        switch (instruction.programId) {
          case claimProgram:
            await checkClaimInstruction(instruction, data, input);
            claims += 1;
            break;
          case TOKEN_PROGRAM_ID:
          case TOKEN_2022_PROGRAM_ID:
            checkTokenInstruction(instruction, data, input.owner);
            break;
          case ASSOCIATED_TOKEN_PROGRAM_ID:
            checkAtaInstruction(instruction, data, input.owner);
            break;
          case COMPUTE_BUDGET_PROGRAM_ID:
            checkComputeInstruction(data);
            break;
          default:
            refuse(
              `The transaction calls a program Plunko doesn't expect in a fee claim (${PROGRAM_NAMES[instruction.programId] ?? instruction.programId}).`,
            );
        }
      }
      if (claims === 0) refuse("A transaction in this claim doesn't claim fees.");
    }
    return { ok: true, programs };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message, programs };
    return { ok: false, reason: "Plunko couldn't check this transaction, so it won't ask your wallet to sign it.", programs };
  }
}
