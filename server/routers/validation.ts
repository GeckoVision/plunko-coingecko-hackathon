import { getBase58Encoder } from "@solana/kit";
import { z } from "zod";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const base58 = getBase58Encoder();

export function base58ByteLength(value: string): number | null {
  if (!BASE58.test(value)) return null;
  try {
    return base58.encode(value).length;
  } catch {
    return null;
  }
}

/** A Solana public key: base58 that decodes to exactly 32 bytes. */
export const solanaAddress = z
  .string()
  .trim()
  .max(44)
  .refine((value) => base58ByteLength(value) === 32, {
    message: "That does not look like a Solana address.",
  });

/** A transaction signature: base58 that decodes to exactly 64 bytes. */
export const solanaSignature = z
  .string()
  .trim()
  .max(88)
  .refine((value) => base58ByteLength(value) === 64, {
    message: "That does not look like a Solana transaction signature.",
  });
