import { create, mplCore, MPL_CORE_PROGRAM_ID } from "@metaplex-foundation/mpl-core";
import { createSignerFromKeypair, publicKey, signerIdentity, type Umi } from "@metaplex-foundation/umi";
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { getBase58Decoder } from "@solana/kit";

import { CommitmentError, verifyCommitment, type StoredCommitment } from "../../shared/commitment";
import {
  BadgeRequestError,
  ONCHAIN_BADGE_COPY,
  ONCHAIN_BADGE_KINDS,
  ONCHAIN_BADGES,
  badgeUri,
  verifyBadgeRequest,
  type BadgeCluster,
  type BadgeMintResult,
  type BadgeServerState,
  type BadgeStatus,
  type BadgeStatusRow,
  type OnchainBadgeKind,
} from "../../shared/onchain-badges";
import { redactForLog } from "../_core/errors";
import { seekerGenesisDeps, seekerSaver, type SeekerGenesisDeps } from "./seeker-genesis";
import {
  BADGE_COST_SOL,
  LAMPORTS_PER_SOL,
  badgeAssetSeed,
  badgeCluster,
  badgeCollection,
  badgeDailySol,
  badgeMinBalanceSol,
  badgeMinterSecret,
  badgeSeedSecret,
  badgesEnabled,
  type BadgeEnv,
} from "./badge-config";

/**
 * On-chain badges: who may have one, the address it lives at, and the one transaction that
 * makes it. Plunko's minter key signs and pays; the user's wallet is the owner and signs only a
 * short request text. Every network read and the send go through BadgeDeps, so the tests run
 * offline with a fake and the transaction is still built by the real mpl-core builder.
 */

export const CORE_PROGRAM = String(MPL_CORE_PROGRAM_ID);

export type BadgeAccount = { owner: string; lamports: number };
export type BadgeSignature = { signature: string; blockTime: number | null; failed: boolean };
export type BadgeBlockhash = { blockhash: string; lastValidBlockHeight: number };

export interface BadgeRpc {
  /** null when no account exists at the address. */
  getAccountInfo(address: string): Promise<BadgeAccount | null>;
  /** Lamports. */
  getBalance(address: string): Promise<number>;
  /** Newest first, up to `limit`. */
  getSignaturesForAddress(address: string, limit: number): Promise<BadgeSignature[]>;
  getLatestBlockhash(): Promise<BadgeBlockhash>;
  getBlockHeight(): Promise<number>;
  /** Which chain the node is on. */
  getGenesisHash(): Promise<string>;
}

/**
 * The cluster setting and the node must agree before anything is built: a devnet setting with a
 * mainnet RPC URL (or the reverse) would send the badge to the wrong chain.
 */
export const GENESIS_HASH: Record<BadgeCluster, string> = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
};

export interface BadgeDeps {
  env: BadgeEnv;
  now: () => Date;
  rpc: BadgeRpc;
  /** Sends the signed transaction and waits until it is confirmed. Throws BadgeSendError otherwise. */
  send(transaction: Uint8Array): Promise<string>;
}

/**
 * Why a send did not end in a confirmed transaction. "rejected": the node refused it before
 * broadcast. "landed-failed": it landed and the program refused it. "timeout": unknown, it may
 * still land. Only the first two mean nothing can arrive.
 */
export class BadgeSendError extends Error {
  constructor(
    readonly kind: "rejected" | "landed-failed" | "timeout",
    message: string,
  ) {
    super(message);
  }
}

// ---- the address and the transaction --------------------------------------------------------------

let offlineUmi: Umi | null = null;

/** Umi for keys and building only. Its endpoint is invalid on purpose: the network is BadgeDeps' job. */
function builderUmi(): Umi {
  if (!offlineUmi) offlineUmi = createUmi("http://badge-build.invalid").use(mplCore());
  return offlineUmi;
}

/** The one address a wallet's badge of this kind can live at. */
export function badgeAssetAddress(seedSecret: Uint8Array, kind: OnchainBadgeKind, wallet: string): string {
  return String(builderUmi().eddsa.createKeypairFromSeed(badgeAssetSeed(seedSecret, kind, wallet)).publicKey);
}

export function minterAddress(minterSecret: Uint8Array): string {
  return String(builderUmi().eddsa.createKeypairFromSecretKey(minterSecret).publicKey);
}

export type BuiltBadgeMint = {
  asset: string;
  /** The signed wire transaction. */
  transaction: Uint8Array;
  /** Its first signature (the minter's), which is the transaction's id. */
  signature: string;
};

/**
 * One Core `create`: the badge goes into the collection, owned by the wallet. The signers are
 * the minter (payer and collection delegate) and the badge's own derived key; the wallet does
 * not sign. The collection's PermanentFreezeDelegate freezes it. No Royalties plugin.
 */
export async function buildBadgeMint(input: {
  minterSecret: Uint8Array;
  seedSecret: Uint8Array;
  kind: OnchainBadgeKind;
  wallet: string;
  collection: string;
  blockhash: BadgeBlockhash;
  /** UTC day, "2026-12-14". */
  earned: string;
}): Promise<BuiltBadgeMint> {
  const umi = createUmi("http://badge-build.invalid").use(mplCore());
  const minter = createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSecretKey(input.minterSecret));
  umi.use(signerIdentity(minter));
  const asset = createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSeed(badgeAssetSeed(input.seedSecret, input.kind, input.wallet)));
  const transaction = await create(umi, {
    asset,
    collection: { publicKey: publicKey(input.collection) },
    authority: minter,
    payer: minter,
    owner: publicKey(input.wallet),
    name: ONCHAIN_BADGES[input.kind].name,
    uri: badgeUri(input.kind),
    plugins: [
      {
        type: "Attributes",
        attributeList: [
          { key: "badge", value: input.kind },
          { key: "earned", value: input.earned },
        ],
      },
    ],
  })
    .setBlockhash(input.blockhash)
    .buildAndSign(umi);
  return {
    asset: String(asset.publicKey),
    transaction: umi.transactions.serialize(transaction),
    signature: getBase58Decoder().decode(transaction.signatures[0]),
  };
}

// ---- checks ---------------------------------------------------------------------------------------

type Ready = { cluster: BadgeCluster; collection: string; minterSecret: Uint8Array; seedSecret: Uint8Array; minter: string };

/** Everything minting needs from the environment, or null while any part is missing. */
function readiness(env: BadgeEnv): Ready | null {
  const collection = badgeCollection(env);
  const minterSecret = badgeMinterSecret(env);
  const seedSecret = badgeSeedSecret(env);
  if (!collection || !minterSecret || !seedSecret) return null;
  try {
    return { cluster: badgeCluster(env), collection, minterSecret, seedSecret, minter: minterAddress(minterSecret) };
  } catch {
    return null;
  }
}

/** Successful minter transactions since 00:00 UTC. A row with no time counts: the cap errs low. */
export function mintsToday(signatures: BadgeSignature[], now: Date): number {
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000;
  return signatures.filter((row) => !row.failed && (row.blockTime === null || row.blockTime >= dayStart)).length;
}

/** True when the payer is low or today's spend has reached the cap. Reads the chain; no database. */
async function paused(ready: Ready, deps: BadgeDeps): Promise<boolean> {
  const balance = await deps.rpc.getBalance(ready.minter);
  if (balance < badgeMinBalanceSol(deps.env) * LAMPORTS_PER_SOL) return true;
  const signatures = await deps.rpc.getSignaturesForAddress(ready.minter, 1000);
  return mintsToday(signatures, deps.now()) * BADGE_COST_SOL >= badgeDailySol(deps.env);
}

type EligibilityInput = { wallet: string; commitment?: StoredCommitment };

/**
 * One entry per badge kind. `fromWallet` answers from the address alone (null when the proof
 * lives on the phone); `atMint` returns why the wallet may not have the badge, or null.
 */
const CHECKS: Record<
  OnchainBadgeKind,
  {
    fromWallet: ((wallet: string, deps: BadgeDeps) => Promise<boolean>) | null;
    atMint: (input: EligibilityInput, deps: BadgeDeps) => Promise<string | null>;
  }
> = {
  "goal-signed": {
    fromWallet: null,
    atMint: async ({ wallet, commitment }) => {
      if (!commitment) return "Sign your goal first.";
      if (commitment.address !== wallet) return "This wallet did not sign your goal.";
      try {
        verifyCommitment({ message: commitment.message, signature: commitment.signature, address: wallet });
      } catch (error) {
        return error instanceof CommitmentError ? error.message : "Plunko couldn't read your signed goal.";
      }
      return null;
    },
  },
};

const isBadge = (account: BadgeAccount | null): account is BadgeAccount => account?.owner === CORE_PROGRAM;

/** The create transaction of a badge, when the node still lists it. Best effort. */
async function creationSignature(asset: string, deps: BadgeDeps): Promise<string | undefined> {
  try {
    const rows = await deps.rpc.getSignaturesForAddress(asset, 20);
    return rows.filter((row) => !row.failed).at(-1)?.signature;
  } catch {
    return undefined;
  }
}

// ---- status ---------------------------------------------------------------------------------------

/**
 * What Plunko can say about this wallet's badges. Reads only; never builds or signs. With no
 * wallet it answers only whether badges are on, so the app can say "connect your wallet".
 */
export async function badgeStatus(wallet: string | null, deps: BadgeDeps): Promise<BadgeStatus> {
  const cluster = badgeCluster(deps.env);
  if (!badgesEnabled(deps.env)) return { enabled: false, cluster, badges: [] };
  if (!wallet) return { enabled: true, cluster, badges: [] };
  const ready = readiness(deps.env);
  if (!ready) return { enabled: true, cluster, badges: ONCHAIN_BADGE_KINDS.map((kind) => ({ kind, state: "paused" as const })) };
  let isPaused: boolean | null = null;
  const badges: BadgeStatusRow[] = [];
  for (const kind of ONCHAIN_BADGE_KINDS) {
    const asset = badgeAssetAddress(ready.seedSecret, kind, wallet);
    if (isBadge(await deps.rpc.getAccountInfo(asset))) {
      badges.push({ kind, state: "minted", asset, signature: await creationSignature(asset, deps) });
      continue;
    }
    isPaused ??= await paused(ready, deps);
    const fromWallet = CHECKS[kind].fromWallet;
    const state: BadgeServerState = isPaused ? "paused" : fromWallet && (await fromWallet(wallet, deps)) ? "eligible" : "locked";
    badges.push({ kind, state });
  }
  return { enabled: true, cluster, badges };
}

// ---- mint -----------------------------------------------------------------------------------------

export type BadgeMintInput = {
  wallet: string;
  kind: OnchainBadgeKind;
  request: { message: string; signature: string };
  commitment?: StoredCommitment;
};

const NOTHING_SENT = "Nothing was sent to your wallet.";
const pausedResult: BadgeMintResult = { state: "paused", reason: ONCHAIN_BADGE_COPY.paused };
const failed = (why: string): BadgeMintResult => ({ state: "failed", reason: `${why} ${NOTHING_SENT}` });

function warn(context: string, error: unknown): void {
  // The detail may be RPC or SDK text; URLs are stripped. The signed texts and keys are never passed here.
  console.warn(`[kobby] badge ${context}: ${redactForLog(error instanceof Error ? error.message : String(error))}`);
}

/**
 * Mint one badge into the wallet. The order is fixed and nothing is built until every check
 * passes: switch, keys, the node's cluster, payer balance, daily cap, the wallet's signed request,
 * eligibility, already there.
 */
export async function mintBadge(input: BadgeMintInput, deps: BadgeDeps): Promise<BadgeMintResult> {
  if (!badgesEnabled(deps.env)) return pausedResult;
  const ready = readiness(deps.env);
  if (!ready) return pausedResult;

  let asset: string;
  let latest: BadgeBlockhash;
  try {
    if ((await deps.rpc.getGenesisHash()) !== GENESIS_HASH[ready.cluster]) {
      warn("cluster", `the node is not on ${ready.cluster}`);
      return pausedResult;
    }
    if (await paused(ready, deps)) return pausedResult;
    try {
      verifyBadgeRequest({ ...input.request, wallet: input.wallet, kind: input.kind, now: deps.now() });
    } catch (error) {
      return failed(error instanceof BadgeRequestError ? error.message : "Plunko couldn't read the request.");
    }
    const refusal = await CHECKS[input.kind].atMint(input, deps);
    if (refusal) return failed(refusal);
    asset = badgeAssetAddress(ready.seedSecret, input.kind, input.wallet);
    if (isBadge(await deps.rpc.getAccountInfo(asset))) return { state: "minted", asset, signature: await creationSignature(asset, deps) };
    latest = await deps.rpc.getLatestBlockhash();
  } catch (error) {
    warn("checks", error);
    return failed("Plunko couldn't reach Solana right now.");
  }

  let built: BuiltBadgeMint;
  try {
    built = await buildBadgeMint({
      minterSecret: ready.minterSecret,
      seedSecret: ready.seedSecret,
      kind: input.kind,
      wallet: input.wallet,
      collection: ready.collection,
      blockhash: latest,
      earned: deps.now().toISOString().slice(0, 10),
    });
  } catch (error) {
    warn("build", error);
    return failed("Plunko couldn't prepare the badge.");
  }

  try {
    const signature = await deps.send(built.transaction);
    return { state: "minted", asset, signature };
  } catch (error) {
    warn("send", error);
    return settle({ asset, built, latest, error }, deps);
  }
}

/**
 * After a send error or a timeout, read the badge's address again before saying anything:
 * it exists -> minted; the node refused it, the program refused it, or the blockhash has
 * expired -> failed, and only then "nothing was sent"; anything else -> pending.
 */
async function settle(input: { asset: string; built: BuiltBadgeMint; latest: BadgeBlockhash; error: unknown }, deps: BadgeDeps): Promise<BadgeMintResult> {
  const pending: BadgeMintResult = { state: "pending", reason: ONCHAIN_BADGE_COPY.pending };
  try {
    if (isBadge(await deps.rpc.getAccountInfo(input.asset))) return { state: "minted", asset: input.asset, signature: input.built.signature };
    if (input.error instanceof BadgeSendError && input.error.kind !== "timeout") return failed("That didn't work.");
    if ((await deps.rpc.getBlockHeight()) > input.latest.lastValidBlockHeight) return failed("That didn't work.");
    return pending;
  } catch (error) {
    warn("re-read", error);
    return pending;
  }
}

// ---- the Seeker saver (read-only) ----------------------------------------------------------------

/**
 * "Seeker saver": shown when the connected wallet holds a Seeker Genesis Token. Read-only: nothing
 * is minted, nothing is charged, and it carries no fee or money perk. It does not depend on the
 * on-chain badge switch. A failed read is no badge (server/services/seeker-genesis.ts).
 */
export const SEEKER_SAVER_KIND = "seeker-saver" as const;

export async function seekerSaverBadge(wallet: string, deps: SeekerGenesisDeps = seekerGenesisDeps()): Promise<{ kind: typeof SEEKER_SAVER_KIND; held: boolean }> {
  const { held } = await seekerSaver(wallet, deps);
  return { kind: SEEKER_SAVER_KIND, held };
}
