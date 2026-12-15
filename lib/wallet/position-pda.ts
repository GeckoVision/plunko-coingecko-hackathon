import { address, getAddressEncoder, getProgramDerivedAddress } from "@solana/kit";

import { DLMM_PROGRAM_ID } from "./claim-guard";

/**
 * DLMM position and bin-array addresses, derived on the phone with @solana/kit so the app can
 * check what the server prepared without loading the Meteora SDK.
 * tests/position-pda.test.ts pins both to the SDK's derivePosition / deriveBinArray,
 * including negative bin ids.
 */

const text = new TextEncoder();

function i32le(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < -(2 ** 31) || value >= 2 ** 31) throw new Error("Not an i32.");
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setInt32(0, value, true);
  return bytes;
}

function i64le(value: number): Uint8Array {
  if (!Number.isSafeInteger(value)) throw new Error("Not a safe i64.");
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, BigInt(value), true);
  return bytes;
}

/** Seeds ["position", lb_pair, base, lower_bin_id i32 LE, width i32 LE]; Plunko uses base = owner. */
export async function derivePositionPda(
  lbPair: string,
  base: string,
  lowerBinId: number,
  width: number,
  programId: string = DLMM_PROGRAM_ID,
): Promise<string> {
  const encoder = getAddressEncoder();
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(programId),
    seeds: [text.encode("position"), encoder.encode(address(lbPair)), encoder.encode(address(base)), i32le(lowerBinId), i32le(width)],
  });
  return pda;
}

/** 70 bins per bin array; floor division so negative ids land in the array below zero. */
export const BINS_PER_ARRAY = 70;

export function binArrayIndex(binId: number): number {
  return Math.floor(binId / BINS_PER_ARRAY);
}

export async function deriveBinArrayPda(lbPair: string, index: number, programId: string = DLMM_PROGRAM_ID): Promise<string> {
  const encoder = getAddressEncoder();
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(programId),
    seeds: [text.encode("bin_array"), encoder.encode(address(lbPair)), i64le(index)],
  });
  return pda;
}

/** The LbPair account discriminator and where `active_id` sits in it (8 + StaticParameters 32 + VariableParameters 32 + 1 + 2 + 1). Pinned to the IDL in tests/trade-guard.test.ts. */
export const LB_PAIR_DISCRIMINATOR = [33, 11, 49, 98, 181, 101, 177, 13] as const;
export const LB_PAIR_ACTIVE_ID_OFFSET = 76;

/**
 * The pool's live active bin, read straight from the LbPair account bytes, so the server and
 * the phone can each check an open against the chain rather than against what they were told.
 * Returns null for anything that is not an LbPair account.
 */
export function lbPairActiveId(data: Uint8Array): number | null {
  if (data.length < LB_PAIR_ACTIVE_ID_OFFSET + 4) return null;
  if (!LB_PAIR_DISCRIMINATOR.every((byte, index) => data[index] === byte)) return null;
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getInt32(LB_PAIR_ACTIVE_ID_OFFSET, true);
}
