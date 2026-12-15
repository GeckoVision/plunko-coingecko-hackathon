import { NATIVE_MINT, TOKEN_PROGRAM_ID as SPL_TOKEN } from "@solana/spl-token";
import { PublicKey, SystemProgram } from "@solana/web3.js";

import { ata } from "./trade-builders";

/**
 * A pretend ledger for the owner's accounts: what getMultipleAccountsInfo returns before a
 * simulation, and what the node reports after it through the `accounts` option. Tests set the
 * post-state to an honest effect, or to a forged one the server must refuse.
 */

export type FakeAccount = { lamports: number; owner: PublicKey; data: Buffer; executable: false; rentEpoch: 0 };

export const ATA_RENT = 2_039_280;

export function tokenAccount(mint: PublicKey, owner: PublicKey, amount: bigint, lamports = ATA_RENT): FakeAccount {
  const data = Buffer.alloc(165);
  mint.toBuffer().copy(data, 0);
  owner.toBuffer().copy(data, 32);
  data.writeBigUInt64LE(amount, 64);
  data[108] = 1; // initialized
  return { lamports, owner: SPL_TOKEN, data, executable: false, rentEpoch: 0 };
}

export function wallet(lamports: number): FakeAccount {
  return { lamports, owner: SystemProgram.programId, data: Buffer.alloc(0), executable: false, rentEpoch: 0 };
}

export class Ledger {
  readonly pre = new Map<string, FakeAccount | null>();
  readonly post = new Map<string, FakeAccount | null>();
  /** Set to make the node ignore the `accounts` option (returns no post-state). */
  ignoreAccountsOption = false;

  set(address: PublicKey | string, pre: FakeAccount | null, post: FakeAccount | null = pre) {
    const key = typeof address === "string" ? address : address.toBase58();
    this.pre.set(key, pre);
    this.post.set(key, post);
  }

  getMultiple(keys: PublicKey[]) {
    return keys.map((key) => this.pre.get(key.toBase58()) ?? null);
  }

  simulated(addresses: string[] | undefined) {
    if (!addresses || this.ignoreAccountsOption) return undefined;
    return addresses.map((address) => {
      const account = this.post.has(address) ? this.post.get(address) : (this.pre.get(address) ?? null);
      if (!account) return null;
      return {
        lamports: account.lamports,
        owner: account.owner.toBase58(),
        data: [account.data.toString("base64"), "base64"],
        executable: false,
        rentEpoch: 0,
      };
    });
  }
}

export const WALLET_LAMPORTS = 1_000_000_000;
export const FEE = 5_000;

/**
 * The honest effect of a recorded swap: the input leaves, the quoted output arrives, the
 * network fee is paid. `inDebit` / `outCredit` override the amounts to forge an effect.
 */
export function swapLedger(
  fixture: { owner: string; quote: { inputMint: string; outputMint: string; inAmount: string; outAmount: string } },
  patch: { inDebit?: bigint; outCredit?: bigint; extraSolSpent?: number } = {},
): Ledger {
  const ledger = new Ledger();
  const owner = new PublicKey(fixture.owner);
  const input = new PublicKey(fixture.quote.inputMint);
  const output = new PublicKey(fixture.quote.outputMint);
  const inDebit = patch.inDebit ?? BigInt(fixture.quote.inAmount);
  const outCredit = patch.outCredit ?? BigInt(fixture.quote.outAmount);
  let lamports = WALLET_LAMPORTS - FEE - (patch.extraSolSpent ?? 0);
  ledger.set(ata(owner, NATIVE_MINT), null);
  if (input.equals(NATIVE_MINT)) lamports -= Number(inDebit);
  else ledger.set(ata(owner, input), tokenAccount(input, owner, 100_000_000n), tokenAccount(input, owner, 100_000_000n - inDebit));
  if (output.equals(NATIVE_MINT)) lamports += Number(outCredit);
  else {
    // The output account does not exist yet: the swap creates it and pays its rent.
    ledger.set(ata(owner, output), null, tokenAccount(output, owner, outCredit));
    lamports -= ATA_RENT;
  }
  ledger.set(owner, wallet(WALLET_LAMPORTS), wallet(lamports));
  return ledger;
}
