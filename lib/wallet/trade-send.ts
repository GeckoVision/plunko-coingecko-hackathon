import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  blockhash as toBlockhash,
  compileTransaction,
  compileTransactionMessage,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  decompileTransactionMessage,
  getAddressDecoder,
  getBase58Decoder,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getTransactionSize,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type Address,
  type AddressesByLookupTableAddress,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

import type { SerializedInstruction } from "../../shared/portfolio";
import { MAX_TRANSACTION_BYTES } from "../../shared/trade";
import { toKitInstructions } from "./instructions";
import { messageShape, type MessageShape } from "./message-shape";
import { requiredStaticAccounts, type TradeGuardResult } from "./trade-guard";

/**
 * The phone's signing path for swap, open and close. One function does it in a fixed order:
 *
 *   1. read every lookup table the server named, from the PHONE's RPC;
 *   2. compile each transaction as a v0 message compressed with those tables (the server
 *      simulated and sized the compressed message; the wallet-ui `sendTransactions` helper
 *      compiles without tables, which is a different message and can exceed 1232 bytes);
 *   3. measure each compiled transaction and refuse anything over 1232 bytes;
 *   4. decompile each message back to instructions and hand THOSE, with the measured sizes,
 *      the static keys and the exact wire bytes, to the caller's check (the trade guard with
 *      the app's own policy, then the phone's own simulation of those bytes);
 *   5. only then give each message to the wallet signer, which signs AND sends it.
 *
 * Any failure before step 5 throws TradeRefusal and the wallet never opens.
 *
 * Lookup tables: the phone knows a table's contents only from its RPC, while the runtime loads
 * the real table. So only a Jupiter route's venue steps may be compressed; every account the
 * guard reads (the wallet's token accounts, the fee slot, the pool, the position, the rent
 * receiver) is kept a STATIC key, which the wallet's signature covers. Entries the RPC reports
 * for those accounts are masked before compressing, and the compiled result is checked again.
 */

export class TradeRefusal extends Error {}

export type TableGroup = {
  instructions: SerializedInstruction[];
  addressLookupTableAddresses: string[];
};

export type LatestBlockhash = { blockhash: string; lastValidBlockHeight: bigint; slot?: bigint };

export type CompileDeps = {
  /** The wallet's signer. Its address is the fee payer and the only signer allowed. */
  feePayer: TransactionSigner;
  /**
   * Set ONLY by the fee relay (lib/wallet/relay-send.ts): the fee payer is then Plunko's Kora and
   * this is the saver's own address, the one other signer allowed. Unset, nothing changes.
   */
  coSigner?: Address;
  getLatestBlockhash: () => Promise<LatestBlockhash>;
  fetchTables: (addresses: Address[]) => Promise<AddressesByLookupTableAddress>;
};

/** What the guard is given: the decompiled instructions of each message and its wire size. */
export type CompiledForCheck = {
  groups: SerializedInstruction[][];
  transactionBytes: number[];
  /** The static account keys of each compiled message: the only keys the signature fixes. */
  staticAccounts: string[][];
  /** Each unsigned transaction exactly as the wallet will receive it, base64 wire format. */
  wireTransactions: string[];
};

/** A transaction the wallet sent, with the shape of the message the guard checked. */
export type SentTransaction = { signature: string; expected: MessageShape };

export type TradeCheck = (compiled: CompiledForCheck) => Promise<TradeGuardResult>;

export type SendDeps = CompileDeps & {
  check: TradeCheck;
  /** Called after each transaction the wallet sent, so a partial send is never lost. */
  onSent?: (sent: SentTransaction, index: number) => void;
};

function buildMessage(instructions: Instruction[], feePayer: TransactionSigner, latest: LatestBlockhash) {
  return pipe(
    createTransactionMessage({ version: 0 }),
    (message) => appendTransactionMessageInstructions(instructions, message),
    (message) => setTransactionMessageFeePayerSigner(feePayer, message),
    (message) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: toBlockhash(latest.blockhash), lastValidBlockHeight: latest.lastValidBlockHeight },
        message,
      ),
  );
}

type TradeMessage = ReturnType<typeof buildMessage>;

export type CompiledGroup = {
  message: TradeMessage;
  sizeBytes: number;
  /** The instructions of the compiled message, decompiled: what the wallet will sign. */
  instructions: SerializedInstruction[];
  staticAccounts: string[];
  /** What the runtime loads from the tables, per the phone's view: writable, then readonly. */
  loaded: { writable: string[]; readonly: string[] };
  wireBase64: string;
  shape: MessageShape;
};

const base64 = getBase64Decoder();

function isSignerRole(role: AccountRole): boolean {
  return role === AccountRole.READONLY_SIGNER || role === AccountRole.WRITABLE_SIGNER;
}

function isWritableRole(role: AccountRole): boolean {
  return role === AccountRole.WRITABLE || role === AccountRole.WRITABLE_SIGNER;
}

/** A decompiled Kit instruction in the shape the guard reads. */
export function fromKitInstruction(instruction: Instruction): SerializedInstruction {
  return {
    programId: instruction.programAddress,
    keys: (instruction.accounts ?? []).map((account) => ({
      pubkey: account.address,
      isSigner: isSignerRole(account.role),
      isWritable: isWritableRole(account.role),
    })),
    data: base64.decode(instruction.data ?? new Uint8Array()),
  };
}

function toKit(group: SerializedInstruction[], feePayer: Address, coSigner?: Address): Instruction[] {
  let instructions: Instruction[];
  try {
    instructions = toKitInstructions(group);
  } catch {
    throw new TradeRefusal("The prepared transaction has an address Plunko can't read, so it won't ask your wallet to sign it.");
  }
  for (const instruction of instructions) {
    for (const account of instruction.accounts ?? []) {
      if (isSignerRole(account.role) && account.address !== feePayer && account.address !== coSigner) {
        throw new TradeRefusal("This transaction would need a second signature besides your wallet's, so Plunko won't send it.");
      }
    }
  }
  return instructions;
}

async function readTables(groups: TableGroup[], deps: CompileDeps, requireTables: boolean): Promise<AddressesByLookupTableAddress> {
  const named = [...new Set(groups.flatMap((group) => group.addressLookupTableAddresses ?? []))];
  if (named.length === 0) return {};
  let addresses: Address[];
  try {
    addresses = named.map((entry) => address(entry));
  } catch {
    throw new TradeRefusal("The route names a lookup table Plunko can't read, so it won't ask your wallet to sign it.");
  }
  let tables: AddressesByLookupTableAddress;
  try {
    tables = await deps.fetchTables(addresses);
  } catch {
    throw new TradeRefusal("Plunko couldn't read the route's lookup tables from Solana, so it won't ask your wallet to sign it.");
  }
  if (requireTables && addresses.some((entry) => !Array.isArray(tables[entry]) || tables[entry].length === 0)) {
    throw new TradeRefusal("A lookup table the route needs could not be read, so Plunko won't ask your wallet to sign it.");
  }
  return tables;
}

/** 32 bytes of 0xff: an address no instruction names, standing in for a masked table entry. */
const MASKED = getAddressDecoder().decode(new Uint8Array(32).fill(255));

export const STATIC_ACCOUNT_REFUSAL =
  "An account Plunko checks would be read from a lookup table instead of being fixed by your signature, so Plunko won't ask your wallet to sign it.";

function compileOne(group: TableGroup, deps: CompileDeps, latest: LatestBlockhash, tables: AddressesByLookupTableAddress): CompiledGroup {
  const instructions = toKit(group.instructions, deps.feePayer.address, deps.coSigner);
  const keepStatic = requiredStaticAccounts(group.instructions);
  const own: AddressesByLookupTableAddress = {};
  const masked: AddressesByLookupTableAddress = {};
  for (const entry of group.addressLookupTableAddresses ?? []) {
    const table = tables[entry as Address];
    if (!table) continue;
    own[entry as Address] = table;
    // Same indexes, but a guarded account can never be matched to a table entry.
    masked[entry as Address] = table.map((key) => (keepStatic.has(key) ? MASKED : key));
  }
  const message = compressTransactionMessageUsingAddressLookupTables(buildMessage(instructions, deps.feePayer, latest), masked);
  const transaction = compileTransaction(message);
  const sizeBytes = getTransactionSize(transaction);
  const compiled = compileTransactionMessage(message);
  const staticAccounts = compiled.staticAccounts.map(String);
  for (const key of keepStatic) {
    if (!staticAccounts.includes(key)) throw new TradeRefusal(STATIC_ACCOUNT_REFUSAL);
  }
  const lookups = "addressTableLookups" in compiled ? (compiled.addressTableLookups ?? []) : [];
  const loaded = { writable: [] as string[], readonly: [] as string[] };
  for (const lookup of lookups) {
    const table = own[lookup.lookupTableAddress] ?? [];
    loaded.writable.push(...lookup.writableIndexes.map((index) => String(table[index])));
    loaded.readonly.push(...lookup.readonlyIndexes.map((index) => String(table[index])));
  }
  const decompiled = decompileTransactionMessage(compiled, { addressesByLookupTableAddress: own });
  return {
    message,
    sizeBytes,
    instructions: decompiled.instructions.map(fromKitInstruction),
    staticAccounts,
    loaded,
    wireBase64: getBase64EncodedWireTransaction(transaction),
    shape: messageShape(compiled),
  };
}

/**
 * Steps 1 to 3 without the wallet: the review screen calls this to show the size and run the
 * guard before anyone taps. `requireTables: false` exists only to measure a message without
 * its tables.
 */
export async function compileWithTables(
  groups: TableGroup[],
  deps: CompileDeps,
  options: { requireTables?: boolean } = {},
): Promise<CompiledGroup[]> {
  if (groups.length === 0) throw new TradeRefusal("There is no transaction to sign.");
  const tables = await readTables(groups, deps, options.requireTables ?? true);
  let latest: LatestBlockhash;
  try {
    latest = await deps.getLatestBlockhash();
  } catch {
    throw new TradeRefusal("Plunko couldn't reach Solana to build the transaction. Nothing was sent.");
  }
  return groups.map((group) => compileOne(group, deps, latest, tables));
}

function assertSizes(compiled: CompiledGroup[]) {
  for (const group of compiled) {
    if (group.sizeBytes > MAX_TRANSACTION_BYTES) {
      throw new TradeRefusal(
        `The transaction is ${group.sizeBytes} bytes; Solana accepts at most ${MAX_TRANSACTION_BYTES}. Nothing was sent.`,
      );
    }
  }
}

/** Compile, measure and check; throws TradeRefusal on any failure. Never opens the wallet. */
export async function compileAndCheck(groups: TableGroup[], deps: CompileDeps & { check: TradeCheck }): Promise<CompiledGroup[]> {
  const compiled = await compileWithTables(groups, deps);
  assertSizes(compiled);
  const result = await deps.check({
    groups: compiled.map((group) => group.instructions),
    transactionBytes: compiled.map((group) => group.sizeBytes),
    staticAccounts: compiled.map((group) => group.staticAccounts),
    wireTransactions: compiled.map((group) => group.wireBase64),
  });
  if (!result.ok) throw new TradeRefusal(result.reason);
  return compiled;
}

const base58 = getBase58Decoder();

/**
 * The whole path: compile with tables, refuse over 1232 bytes, run the check on the decompiled
 * messages, then let the wallet sign and send each one in order. The wallet is asked only after
 * every transaction has passed. Later transactions get a fresh blockhash just before they are
 * sent; their instructions and size do not change with it.
 */
export async function signAndSendWithTables(groups: TableGroup[], deps: SendDeps): Promise<SentTransaction[]> {
  const compiled = await compileAndCheck(groups, deps);
  const signatures: SentTransaction[] = [];
  for (const [index, group] of compiled.entries()) {
    let message = group.message;
    if (index > 0) {
      const latest = await deps.getLatestBlockhash();
      message = setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: toBlockhash(latest.blockhash), lastValidBlockHeight: latest.lastValidBlockHeight },
        message,
      );
    }
    const sent: SentTransaction = { signature: base58.decode(await signAndSendTransactionMessageWithSigners(message)), expected: group.shape };
    signatures.push(sent);
    deps.onSent?.(sent, index);
  }
  return signatures;
}
