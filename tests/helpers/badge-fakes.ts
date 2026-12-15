import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";

import { buildCommitmentMessage, type StoredCommitment } from "../../shared/commitment";
import { buildBadgeRequestMessage, type OnchainBadgeKind } from "../../shared/onchain-badges";
import { CORE_PROGRAM, GENESIS_HASH, type BadgeAccount, type BadgeDeps, type BadgeSignature } from "../../server/services/badges";

const base58 = (bytes: Uint8Array) => getBase58Decoder().decode(bytes);

/** A throwaway wallet that signs texts the way a phone wallet does. */
export function testWallet(seedByte: number) {
  const secret = new Uint8Array(32).fill(seedByte);
  const address = base58(ed25519.getPublicKey(secret));
  const sign = (text: string) => base58(ed25519.sign(new TextEncoder().encode(text), secret));
  return { address, sign, secret };
}

export function signedCommitment(wallet: ReturnType<typeof testWallet>, at = new Date("2026-12-09T10:00:00.000Z")): StoredCommitment {
  const message = buildCommitmentMessage({
    goal: "A trip",
    amount: 1500,
    currency: "USD",
    byMonth: "2027-06",
    parts: [{ label: "Steakhouse USDC vault", pct: 100 }],
    address: wallet.address,
    nonce: "abcdef1234567890",
    date: at,
  });
  return { message, signature: wallet.sign(message), address: wallet.address, at: at.toISOString() };
}

export function signedRequest(wallet: ReturnType<typeof testWallet>, kind: OnchainBadgeKind, date: Date, nonce = "0123456789abcdef") {
  const message = buildBadgeRequestMessage({ kind, wallet: wallet.address, date, nonce });
  return { message, signature: wallet.sign(message) };
}

/** A 64-byte secret key (seed + public key) in the base58 form the env var takes. */
export function minterKey(seedByte = 7) {
  const seed = new Uint8Array(32).fill(seedByte);
  const publicKey = ed25519.getPublicKey(seed);
  const secret = new Uint8Array(64);
  secret.set(seed);
  secret.set(publicKey, 32);
  return { secretBase58: base58(secret), address: base58(publicKey) };
}

export const COLLECTION = "GQ3t25A2YGQampJUqQzaNhxdU7GnDrA754qsqgjAES2V";
export const SEED_HEX = "11".repeat(32);
export const NOW = new Date("2026-12-09T12:00:00.000Z");

export type FakeChain = {
  accounts: Map<string, BadgeAccount>;
  balance: number;
  signatures: Map<string, BadgeSignature[]>;
  blockHeight: number;
  genesis: string;
  sent: Uint8Array[];
  calls: string[];
};

/**
 * BadgeDeps with no network: a tiny chain in memory. `send` defaults to "it landed": the sent
 * list grows; the test decides what the chain looks like afterwards through `onSend`.
 */
export function fakeDeps(options: { env?: Record<string, string | undefined>; onSend?: (chain: FakeChain, transaction: Uint8Array) => Promise<string> | string } = {}) {
  const minter = minterKey();
  const chain: FakeChain = {
    accounts: new Map(),
    balance: 250_000_000,
    signatures: new Map(),
    blockHeight: 1_000,
    genesis: GENESIS_HASH.devnet,
    sent: [],
    calls: [],
  };
  const env = {
    KOBBY_BADGES_ENABLED: "on",
    KOBBY_BADGE_COLLECTION: COLLECTION,
    KOBBY_BADGE_MINTER_KEY: minter.secretBase58,
    KOBBY_BADGE_SEED_SECRET: SEED_HEX,
    ...options.env,
  };
  const deps: BadgeDeps = {
    env,
    now: () => NOW,
    rpc: {
      async getAccountInfo(address) {
        chain.calls.push(`getAccountInfo:${address}`);
        return chain.accounts.get(address) ?? null;
      },
      async getBalance() {
        chain.calls.push("getBalance");
        return chain.balance;
      },
      async getSignaturesForAddress(address) {
        chain.calls.push(`getSignaturesForAddress:${address}`);
        return chain.signatures.get(address) ?? [];
      },
      async getLatestBlockhash() {
        chain.calls.push("getLatestBlockhash");
        return { blockhash: "4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi", lastValidBlockHeight: chain.blockHeight + 150 };
      },
      async getBlockHeight() {
        chain.calls.push("getBlockHeight");
        return chain.blockHeight;
      },
      async getGenesisHash() {
        chain.calls.push("getGenesisHash");
        return chain.genesis;
      },
    },
    async send(transaction) {
      chain.sent.push(transaction);
      if (options.onSend) return options.onSend(chain, transaction);
      return "sent-signature";
    },
  };
  return { deps, chain, minter };
}

export const coreAccount = (): BadgeAccount => ({ owner: CORE_PROGRAM, lamports: 1_778_000 });
