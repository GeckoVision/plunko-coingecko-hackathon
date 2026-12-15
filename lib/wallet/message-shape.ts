import { getBase64Decoder, type compileTransactionMessage } from "@solana/kit";

/**
 * A compiled message reduced to what decides what it does: its static keys, how many sign,
 * the lookup tables and indexes it loads, and each instruction's program, accounts and data.
 * The lifetime (blockhash) is left out on purpose: later transactions of a close get a fresh
 * one, and a wallet may replace it, without changing what the transaction does.
 *
 * Accounts are resolved to their static address, or to "lookup:<table>:<index>" for an entry
 * loaded from a table (writable entries first, then readonly, as the runtime loads them).
 */

export type ShapeInstruction = { programId: string; accounts: string[]; data: string };

export type MessageShape = {
  staticAccounts: string[];
  numSigners: number;
  lookups: { table: string; writable: number[]; readonly: number[] }[];
  instructions: ShapeInstruction[];
};

type Compiled = {
  staticAccounts: readonly string[];
  header: { numSignerAccounts: number };
  instructions: readonly { programAddressIndex: number; accountIndices?: readonly number[]; data?: ArrayLike<number> }[];
  addressTableLookups?: readonly { lookupTableAddress: string; writableIndexes: readonly number[]; readonlyIndexes: readonly number[] }[];
};

const base64 = getBase64Decoder();

export class MessageShapeError extends Error {}

/** Any compiled v0 (or legacy) message, as Kit compiles or decodes it. */
export function messageShape(compiled: ReturnType<typeof compileTransactionMessage> | Compiled): MessageShape {
  const message = compiled as unknown as Compiled;
  const staticAccounts = message.staticAccounts.map(String);
  const lookups = (message.addressTableLookups ?? []).map((lookup) => ({
    table: String(lookup.lookupTableAddress),
    writable: [...lookup.writableIndexes],
    readonly: [...lookup.readonlyIndexes],
  }));
  const loaded = [
    ...lookups.flatMap((lookup) => lookup.writable.map((index) => `lookup:${lookup.table}:${index}`)),
    ...lookups.flatMap((lookup) => lookup.readonly.map((index) => `lookup:${lookup.table}:${index}`)),
  ];
  const resolve = (index: number): string => {
    if (index < staticAccounts.length) return staticAccounts[index];
    const entry = loaded[index - staticAccounts.length];
    if (entry === undefined) throw new MessageShapeError("An instruction names an account the message doesn't carry.");
    return entry;
  };
  const instructions = message.instructions.map((instruction) => {
    const programId = staticAccounts[instruction.programAddressIndex];
    if (programId === undefined) throw new MessageShapeError("An instruction names a program the message doesn't carry.");
    return {
      programId,
      accounts: (instruction.accountIndices ?? []).map(resolve),
      data: base64.decode(Uint8Array.from(instruction.data ?? [])),
    };
  });
  return { staticAccounts, numSigners: message.header.numSignerAccounts, lookups, instructions };
}
