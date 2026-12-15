import {
  AccountRole,
  address,
  getBase64Encoder,
  type Instruction,
} from "@solana/kit";

import type { SerializedInstruction } from "@/shared/portfolio";

/**
 * The server prepares unsigned instructions as JSON so they can cross tRPC.
 * This turns them back into the exact Kit shape Mobile Wallet Adapter signs.
 */
export function toKitInstruction(serialized: SerializedInstruction): Instruction {
  const accounts = serialized.keys.map((key) => {
    const role = key.isSigner
      ? key.isWritable
        ? AccountRole.WRITABLE_SIGNER
        : AccountRole.READONLY_SIGNER
      : key.isWritable
        ? AccountRole.WRITABLE
        : AccountRole.READONLY;
    return { address: address(key.pubkey), role };
  });

  return {
    programAddress: address(serialized.programId),
    accounts,
    data: getBase64Encoder().encode(serialized.data),
  };
}

export function toKitInstructions(serialized: SerializedInstruction[]): Instruction[] {
  return serialized.map(toKitInstruction);
}
