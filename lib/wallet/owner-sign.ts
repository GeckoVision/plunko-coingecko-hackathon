import {
  getBase64Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  getTransactionEncoder,
  type Address,
  type SignatureBytes,
  type Transaction,
} from "@solana/kit";

import { relaySendWithTables, type RelaySendDeps, type RelaySendOptions } from "./relay-send";
import { TradeRefusal, type SentTransaction, type TableGroup } from "./trade-send";

/**
 * A wallet app on the fee relay (founder, 11 Dec 2026): Kora signs first as fee payer, then the
 * wallet signs ONLY as the saver (MWA `signTransactions`, Wallet Standard `solana:signTransaction`)
 * and Plunko sends the bytes through the same path as the sign-in wallet (relay-send.ts). The
 * wallet is never asked to sign AND send here: it would broadcast before Plunko's checks of
 * Kora's signature, and a wallet sending a Kora-paid transaction is not what the guard checked.
 *
 * Only the saver's signature is taken from what the wallet returns, and only when the message
 * bytes came back unchanged; Kora's signature stays the one Kora gave. A wallet that edits the
 * message (some add their own assertions) is refused as WalletAltered: nothing was sent, so the
 * phone may fall back to the wallet paying its own fee.
 */

export class WalletAltered extends TradeRefusal {
  constructor() {
    super("Your wallet changed the transaction while signing, so Plunko did not send it. Nothing was sent.");
  }
}

const b64 = getBase64Encoder();
const toB64 = getBase64Decoder();

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, index) => byte === b[index]);

/** Keep the input's signatures, add the saver's from the wallet's copy; refuse a changed message. */
export function mergeOwnerSignature(input: Transaction, fromWallet: Transaction, owner: string): Transaction {
  if (!sameBytes(new Uint8Array(input.messageBytes), new Uint8Array(fromWallet.messageBytes))) throw new WalletAltered();
  const own = fromWallet.signatures[owner as Address];
  if (!own) throw new WalletAltered();
  return { ...input, signatures: { ...input.signatures, [owner]: own as SignatureBytes } };
}

/** MWA's `signTransactions` (wallet-ui): kit Transaction in, the signed Transaction out. */
export type MwaSignTransactions = (transaction: Transaction) => Promise<Transaction>;

/** The relay's `signAsOwner` over a Mobile Wallet Adapter wallet. Base64 wire in and out. */
export function mwaOwnerSigner(signTransactions: MwaSignTransactions, owner: string): (wire: string) => Promise<string> {
  return async (wire) => {
    const transaction = getTransactionDecoder().decode(b64.encode(wire));
    const signed = await signTransactions(transaction);
    return toB64.decode(getTransactionEncoder().encode(mergeOwnerSignature(transaction, signed, owner)));
  };
}

/** The relay's `signAsOwner` over raw bytes (a Wallet Standard `solana:signTransaction`). */
export function bytesOwnerSigner(signBytes: (transaction: Uint8Array) => Promise<Uint8Array>, owner: string): (wire: string) => Promise<string> {
  return async (wire) => {
    const bytes = new Uint8Array(b64.encode(wire));
    const transaction = getTransactionDecoder().decode(bytes);
    // A throw from the wallet itself (declined, closed) propagates as is.
    const out = await signBytes(bytes);
    let signed: Transaction;
    try {
      signed = getTransactionDecoder().decode(out);
    } catch {
      throw new WalletAltered();
    }
    return toB64.decode(getTransactionEncoder().encode(mergeOwnerSignature(transaction, signed, owner)));
  };
}

/**
 * A wallet app's send on the relay, falling back to the wallet paying its own fee (`selfPaid`,
 * the old path) only while NOTHING can have been sent or approved by the user:
 *   - the relay is off, Kora or the server refused (a second share account, the daily budget),
 *     the check refused, Kora's reply did not match: fall back;
 *   - the wallet returned a changed message (WalletAltered): fall back, it cannot land;
 *   - the user declined in the wallet: no fallback, they said no;
 *   - sending started: no fallback, the first one may land, and a second would pay twice.
 */
export async function relayThenSelfPaid(
  groups: TableGroup[],
  deps: RelaySendDeps,
  options: RelaySendOptions,
  selfPaid: () => Promise<SentTransaction[]>,
): Promise<SentTransaction[]> {
  let declined = false;
  let sending = false;
  const watched: RelaySendDeps = {
    ...deps,
    signAsOwner: async (wire) => {
      try {
        return await deps.signAsOwner(wire);
      } catch (caught) {
        if (!(caught instanceof WalletAltered)) declined = true;
        throw caught;
      }
    },
    sendWire: async (wire) => {
      sending = true;
      await deps.sendWire(wire);
    },
  };
  try {
    return await relaySendWithTables(groups, watched, options);
  } catch (caught) {
    if (declined || sending) throw caught;
    return selfPaid();
  }
}
