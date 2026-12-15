import {
  address as toAddress,
  createNoopSigner,
  decompileTransactionMessage,
  getBase58Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Address,
  type AddressesByLookupTableAddress,
  type Instruction,
} from "@solana/kit";

import type { SerializedInstruction } from "../../shared/portfolio";
import { isShareCreate, swapSharePayer } from "../../shared/relay-rent";
import { messageShape } from "./message-shape";
import { compileAndCheck, fromKitInstruction, TradeRefusal, type CompileDeps, type SentTransaction, type TableGroup, type TradeCheck } from "./trade-send";

/**
 * The sign-in wallet's signing path (Google, Apple or email: a Coinbase CDP wallet with no SOL).
 * Plunko's Kora pays the network fee, and on a vault deposit the rent of the saver's share
 * account (founder, 11 Dec 2026). Every step the wallet-app path takes still happens, in order:
 *
 *   1. ask the server who pays (Kora's address); off means a plain refusal, nothing built;
 *   2. on a deposit, make Kora the payer of the ONE share-account create for this saver;
 *   3. compile and run the caller's own check (trade, vault or send guard, and the phone's
 *      simulation of the exact bytes). The guard sees the saver in Kora's one payer slot, so no
 *      guard is loosened; any other appearance of Kora is refused before the guard runs;
 *   4. the server checks the caller and Kora signs as fee payer (Kora may append its Lighthouse
 *      balance assertion, which changes the bytes);
 *   5. the phone decompiles Kora's bytes and refuses anything but the checked instructions plus
 *      appended Lighthouse assertions, with the same fee payer, signers and blockhash;
 *   6. CDP signs as the saver; the message must come back byte for byte; then the phone sends.
 *
 * Pure: every network and key step is injected, so tests run it with light fakes.
 */

export const LIGHTHOUSE_PROGRAM_ID = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
export const RELAY_OFF = "Plunko can't pay the network fee for your Plunko wallet right now. Nothing was sent.";
export const RELAY_CHANGED = "The fee service returned a different transaction than the one Plunko checked, so it was not signed. Nothing was sent.";
const ONE_TRANSACTION = "From your Plunko wallet this takes one transaction at a time. Nothing was sent.";

export type RelaySendDeps = Pick<CompileDeps, "getLatestBlockhash" | "fetchTables"> & {
  /** The saver's CDP Solana address: the only key of theirs that signs. */
  owner: string;
  /** Kora's fee-payer address from the server, or null when the relay is off. */
  relayFeePayer: () => Promise<string | null>;
  /** The server route: checks the caller's CDP session, then Kora signs. Returns base64 wire. */
  relaySign: (wire: string) => Promise<string>;
  /** CDP signs as the saver. Returns base64 wire. */
  signAsOwner: (wire: string) => Promise<string>;
  /** Sends a fully signed base64 transaction. */
  sendWire: (wire: string) => Promise<void>;
};

export type RelaySendOptions = {
  check: TradeCheck;
  onSent?: (sent: SentTransaction, index: number) => void;
  /** A deposit's share mint: Kora may pay that one account's rent. */
  sponsorRentMint?: string;
};

/** Step 2: Kora becomes the payer of the saver's one share-account create; nothing else moves. */
export function sponsorShareRent(groups: TableGroup[], owner: string, feePayer: string, mint: string | undefined): TableGroup[] {
  for (const group of groups) {
    for (const instruction of group.instructions) {
      if (instruction.keys.some((key) => key.pubkey === feePayer)) throw new TradeRefusal(RELAY_CHANGED);
    }
  }
  if (!mint) return groups;
  let sponsored = 0;
  const out = groups.map((group) => {
    const swap = swapSharePayer(group.instructions, owner, mint, owner, feePayer);
    sponsored += swap.swapped;
    return { ...group, instructions: swap.instructions };
  });
  if (sponsored > 1) throw new TradeRefusal("The transaction creates more than one share account.");
  return out;
}

/**
 * Step 3's view for the guard: Kora's one payer slot reads as the saver (who pays it on the
 * wallet-app path). Kora anywhere else is refused here, before any guard runs.
 */
export function guardView(groups: SerializedInstruction[][], owner: string, feePayer: string, mint: string | undefined): SerializedInstruction[][] {
  return groups.map((group) =>
    group.map((instruction) => {
      const keys = instruction.keys.map((key, index) => {
        if (key.pubkey !== feePayer) return key;
        if (index === 0 && mint && isShareCreate(instruction, owner, mint)) return { pubkey: owner, isSigner: true, isWritable: true };
        throw new TradeRefusal(RELAY_CHANGED);
      });
      return { ...instruction, keys };
    }),
  );
}

const b64Encoder = getBase64Encoder();
const base58 = getBase58Decoder();

function decodeWire(wire: string) {
  try {
    const transaction = getTransactionDecoder().decode(b64Encoder.encode(wire));
    const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
    return { transaction, message };
  } catch {
    throw new TradeRefusal(RELAY_CHANGED);
  }
}

const sameKeys = (a: SerializedInstruction, b: SerializedInstruction) =>
  a.programId === b.programId &&
  a.data === b.data &&
  a.keys.length === b.keys.length &&
  a.keys.every((key, index) => key.pubkey === b.keys[index].pubkey && key.isSigner === b.keys[index].isSigner);

/** Step 5: what Kora signed is what the guard checked, plus only appended Lighthouse assertions. */
export async function checkKoraReturn(input: {
  checked: SerializedInstruction[];
  checkedWire: string;
  koraWire: string;
  feePayer: string;
  owner: string;
  fetchTables: CompileDeps["fetchTables"];
}) {
  const before = decodeWire(input.checkedWire).message;
  const { transaction, message } = decodeWire(input.koraWire);
  const keys = message.staticAccounts.map(String);
  if (keys[0] !== input.feePayer || message.header.numSignerAccounts !== 2 || keys[1] !== input.owner) throw new TradeRefusal(RELAY_CHANGED);
  if (String(message.lifetimeToken) !== String(before.lifetimeToken)) throw new TradeRefusal(RELAY_CHANGED);
  if (!transaction.signatures[input.feePayer as Address]) throw new TradeRefusal(RELAY_CHANGED);
  const allowedTables = new Set(("addressTableLookups" in before ? (before.addressTableLookups ?? []) : []).map((lookup) => String(lookup.lookupTableAddress)));
  const named = ("addressTableLookups" in message ? (message.addressTableLookups ?? []) : []).map((lookup) => String(lookup.lookupTableAddress));
  if (named.some((table) => !allowedTables.has(table))) throw new TradeRefusal(RELAY_CHANGED);
  let tables: AddressesByLookupTableAddress = {};
  if (named.length > 0) {
    try {
      tables = await input.fetchTables(named.map((table) => toAddress(table)));
    } catch {
      throw new TradeRefusal(RELAY_CHANGED);
    }
  }
  let instructions: SerializedInstruction[];
  try {
    const decompiled = decompileTransactionMessage(message, { addressesByLookupTableAddress: tables });
    instructions = (decompiled.instructions as readonly Instruction[]).map(fromKitInstruction);
  } catch {
    throw new TradeRefusal(RELAY_CHANGED);
  }
  if (instructions.length < input.checked.length) throw new TradeRefusal(RELAY_CHANGED);
  input.checked.forEach((want, index) => {
    if (!sameKeys(want, instructions[index])) throw new TradeRefusal(RELAY_CHANGED);
  });
  for (const extra of instructions.slice(input.checked.length)) {
    // Lighthouse asserts Kora's own balance: it may name Kora (a signer only because it pays the
    // fee), never the saver and never any other signer.
    if (extra.programId !== LIGHTHOUSE_PROGRAM_ID || extra.keys.some((key) => key.pubkey === input.owner || (key.isSigner && key.pubkey !== input.feePayer))) {
      throw new TradeRefusal(RELAY_CHANGED);
    }
  }
  return { transaction, message };
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, index) => byte === b[index]);

/** Steps 1 to 6 for one transaction. Returns the sent transaction the way the wallet-app path does. */
export async function relaySendWithTables(groups: TableGroup[], deps: RelaySendDeps, options: RelaySendOptions): Promise<SentTransaction[]> {
  if (groups.length !== 1) throw new TradeRefusal(ONE_TRANSACTION);
  let feePayer: string | null;
  try {
    feePayer = await deps.relayFeePayer();
  } catch {
    throw new TradeRefusal(RELAY_OFF);
  }
  if (!feePayer) throw new TradeRefusal(RELAY_OFF);
  const kora = feePayer;
  const mint = options.sponsorRentMint;
  const rewritten = sponsorShareRent(groups, deps.owner, kora, mint);

  const [compiled] = await compileAndCheck(rewritten, {
    feePayer: createNoopSigner(toAddress(kora)),
    coSigner: toAddress(deps.owner),
    getLatestBlockhash: deps.getLatestBlockhash,
    fetchTables: deps.fetchTables,
    check: async (view) => options.check({ ...view, groups: guardView(view.groups, deps.owner, kora, mint) }),
  });

  let koraWire: string;
  try {
    koraWire = await deps.relaySign(compiled.wireBase64);
  } catch (caught) {
    throw new TradeRefusal(caught instanceof Error && caught.message ? caught.message : RELAY_OFF);
  }
  const fromKora = await checkKoraReturn({
    checked: compiled.instructions,
    checkedWire: compiled.wireBase64,
    koraWire,
    feePayer: kora,
    owner: deps.owner,
    fetchTables: deps.fetchTables,
  });

  const signedWire = await deps.signAsOwner(koraWire);
  const signed = decodeWire(signedWire).transaction;
  const koraSignature = fromKora.transaction.signatures[kora as Address];
  const ownSignature = signed.signatures[deps.owner as Address];
  const feeSignature = signed.signatures[kora as Address];
  if (!sameBytes(new Uint8Array(signed.messageBytes), new Uint8Array(fromKora.transaction.messageBytes)) || !ownSignature || !feeSignature || !koraSignature) {
    throw new TradeRefusal(RELAY_CHANGED);
  }
  if (!sameBytes(new Uint8Array(feeSignature), new Uint8Array(koraSignature))) throw new TradeRefusal(RELAY_CHANGED);

  await deps.sendWire(signedWire);
  const sent: SentTransaction = { signature: base58.decode(new Uint8Array(feeSignature)), expected: messageShape(fromKora.message) };
  options.onSent?.(sent, 0);
  return [sent];
}
