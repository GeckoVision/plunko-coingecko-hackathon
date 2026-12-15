// Badges Plunko puts in the user's own wallet (Metaplex Core, frozen by the collection). Pure:
// the kinds, the words, the signed request text and the public metadata. The server mints
// (server/services/badges.ts); the phone only signs a short note. A second kind is one more
// entry in ONCHAIN_BADGE_KINDS and ONCHAIN_BADGES here, one eligibility check on the server
// and one JSON + image in public/badges.
import { getBase58Decoder } from "@solana/kit";

import { makeNonce, walletBytes } from "../lib/wallet/siws";
import { explorerUrl } from "./buy";
import { PLUNKO_SITE_URL } from "./site";
import { CommitmentError, verifyWalletSignature } from "./commitment";
import type { Tr } from "./i18n/catalog";

export const ONCHAIN_BADGE_KINDS = ["goal-signed"] as const;
export type OnchainBadgeKind = (typeof ONCHAIN_BADGE_KINDS)[number];

export type BadgeCluster = "devnet" | "mainnet";

export interface OnchainBadgeDef {
  kind: OnchainBadgeKind;
  /** The name written on-chain and in the metadata. */
  name: string;
  /** One sentence for the metadata: what the wallet did, with no personal detail. */
  description: string;
  /** What to do while the badge is locked. */
  locked: string;
  /**
   * Where the proof lives. "commitment": the signed goal text, kept only on the phone, sent
   * with the mint request and checked again by the server.
   */
  proof: "commitment";
}

export const ONCHAIN_BADGES: Record<OnchainBadgeKind, OnchainBadgeDef> = {
  "goal-signed": {
    kind: "goal-signed",
    name: "Goal signed",
    description: "This wallet signed a savings goal in Plunko AI. The badge can't be sold or sent, and it has no money value.",
    locked: "Sign your goal to get this.",
    proof: "commitment",
  },
};

export function isOnchainBadgeKind(value: string): value is OnchainBadgeKind {
  return (ONCHAIN_BADGE_KINDS as readonly string[]).includes(value);
}

// ---- words ------------------------------------------------------------------------------------

export const ONCHAIN_BADGE_COPY = {
  title: "Badges you hold on-chain",
  intro: "Plunko puts these in your own wallet. You pay nothing.",
  smallPrint: "A badge can't be sold or sent. It has no money value. Anyone can see it in your wallet.",
  devnet: "Test run: these badges are on Solana's test network (devnet) for now.",
  noWallet: "Connect your wallet to hold badges on-chain.",
  comingSoon: "Coming soon: badges you hold in your own wallet. Today your badges are kept on this phone.",
  unread: "Plunko couldn't read your badges right now.",
  action: "Put it in my wallet",
  actionNote: "Your wallet signs a short note. No fee.",
  signing: "Waiting for your wallet…",
  minting: "Adding it to your wallet…",
  minted: "In your wallet.",
  seeIt: "See it on Solscan",
  failed: "That didn't work. Nothing was sent to your wallet. Try again later.",
  pending: "We sent it. It can take a minute to show.",
  paused: "Badges are paused right now. Nothing was sent. Your progress is kept.",
  cancelled: "You closed the wallet before signing. Nothing was sent.",
  otherWallet: "This wallet did not sign your goal. Sign your goal with this wallet first.",
  unreachable: "Plunko couldn't reach its server. Nothing was sent. Try again.",
  trackTitle: "Your goal is signed",
  trackLead: "Plunko can put a Goal signed badge in your wallet.",
} as const;

/**
 * The badge words a screen shows, in English (collected as en.home.badges). The on-chain name and
 * the metadata stay English: they are written once into every holder's badge.
 */
export const ONCHAIN_BADGE_SCREEN_COPY = {
  ...ONCHAIN_BADGE_COPY,
  names: { "goal-signed": ONCHAIN_BADGES["goal-signed"].name } as Record<OnchainBadgeKind, string>,
  locked: { "goal-signed": ONCHAIN_BADGES["goal-signed"].locked } as Record<OnchainBadgeKind, string>,
  tryAgain: "Try again",
  openInWallet: "Open Plunko inside a Solana wallet to sign.",
  reading: "Reading your badges from Solana…",
  walletCouldntSign: "The wallet couldn't sign right now. Nothing was sent. Try again.",
  notConfirmed: "Plunko couldn't confirm it yet. Checking your wallet…",
} as const;

// ---- states -----------------------------------------------------------------------------------

/** What the server can say about one badge from the wallet address alone. */
export type BadgeServerState = "locked" | "eligible" | "minted" | "paused";

export interface BadgeStatusRow {
  kind: OnchainBadgeKind;
  state: BadgeServerState;
  /** The badge's address, once it exists. */
  asset?: string;
  /** The transaction that made it, when the node still lists it. */
  signature?: string;
}

export interface BadgeStatus {
  enabled: boolean;
  cluster: BadgeCluster;
  badges: BadgeStatusRow[];
}

export type BadgeMintResult =
  | { state: "minted"; asset: string; signature?: string }
  | { state: "failed" | "paused" | "pending"; reason: string };

/** What a row shows. "signing" and "minting" are the phone's own steps. */
export type BadgeRowState = "locked" | "eligible" | "signing" | "minting" | "minted" | "pending" | "failed" | "paused";

/**
 * The server cannot see a proof that lives on the phone, so it answers "locked" for those
 * kinds until the badge exists. The phone turns that into "eligible" when it holds the proof.
 */
export function badgeRowState(server: BadgeServerState, hasLocalProof: boolean): BadgeRowState {
  if (server === "locked" && hasLocalProof) return "eligible";
  return server;
}

/** The line under a row's name for each state. */
export function badgeRowLine(kind: OnchainBadgeKind, state: BadgeRowState, t?: Tr): string {
  const words = t?.copy.home.badges ?? ONCHAIN_BADGE_SCREEN_COPY;
  switch (state) {
    case "locked":
      return words.locked[kind];
    case "eligible":
      return words.actionNote;
    case "signing":
      return words.signing;
    case "minting":
      return words.minting;
    case "minted":
      return words.minted;
    case "pending":
      return words.pending;
    case "failed":
      return words.failed;
    case "paused":
      return words.paused;
  }
}

/** Solscan for the transaction when known, else for the badge's own address. */
export function badgeExplorerUrl(input: { asset: string; signature?: string; cluster: BadgeCluster }): string {
  const base = input.signature ? explorerUrl(input.signature) : `https://solscan.io/account/${input.asset}`;
  return input.cluster === "devnet" ? `${base}?cluster=devnet` : base;
}

// ---- the signed request -------------------------------------------------------------------------

export const BADGE_REQUEST_HEADER = "Plunko AI badge request";
/** How far the request's Date may be from the server's clock, either way. */
export const BADGE_REQUEST_MAX_AGE_MS = 5 * 60 * 1000;

export class BadgeRequestError extends Error {}

/** The short text the wallet signs to ask for a badge. Not a transaction; it costs nothing. */
export function buildBadgeRequestMessage(input: { kind: OnchainBadgeKind; wallet: string; date: Date; nonce: string }): string {
  return [
    BADGE_REQUEST_HEADER,
    `Badge: ${input.kind}`,
    `Wallet: ${input.wallet.trim()}`,
    `Date: ${input.date.toISOString()}`,
    `Nonce: ${makeNonce(input.nonce)}`,
  ].join("\n");
}

/**
 * What the phone sends after the wallet signed: the exact text and the signature in base58.
 * Some wallets return both as base64 text; walletBytes reads either form.
 */
export function badgeRequestRecord(signed: { message: Uint8Array; signature: Uint8Array }): { message: string; signature: string } {
  return {
    message: new TextDecoder().decode(walletBytes(signed.message)),
    signature: getBase58Decoder().decode(walletBytes(signed.signature, 64)),
  };
}

/**
 * Checks a badge request: it is ours, for this badge and this wallet, signed by that wallet,
 * and its Date is within five minutes of `now`. Throws BadgeRequestError otherwise. Without
 * this check anyone could make Plunko mint into a wallet that never asked.
 */
export function verifyBadgeRequest(input: {
  message: string;
  /** Base58 ed25519 signature over the UTF-8 message. */
  signature: string;
  wallet: string;
  kind: OnchainBadgeKind;
  now: Date;
}): void {
  const lines = input.message.split("\n");
  if (lines.length !== 5 || lines[0] !== BADGE_REQUEST_HEADER) throw new BadgeRequestError("The wallet signed something that is not a badge request.");
  if (lines[1] !== `Badge: ${input.kind}`) throw new BadgeRequestError("The request names a different badge.");
  if (lines[2] !== `Wallet: ${input.wallet}`) throw new BadgeRequestError("The request names a different wallet.");
  const date = /^Date: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/.exec(lines[3] ?? "");
  const at = date ? Date.parse(date[1]) : Number.NaN;
  if (!Number.isFinite(at)) throw new BadgeRequestError("The request has no readable date.");
  if (Math.abs(input.now.getTime() - at) > BADGE_REQUEST_MAX_AGE_MS) throw new BadgeRequestError("The request is too old. Ask again.");
  if (!/^Nonce: [A-Za-z0-9]{8,32}$/.test(lines[4] ?? "")) throw new BadgeRequestError("The request has no nonce.");
  try {
    verifyWalletSignature({ messageBytes: new TextEncoder().encode(input.message), signature: input.signature, address: input.wallet });
  } catch (error) {
    throw new BadgeRequestError(error instanceof CommitmentError ? error.message : "The signature does not match the wallet.");
  }
}

// ---- public metadata ----------------------------------------------------------------------------

/**
 * Where the badge JSON and images are served (public/badges in the web build). The address is
 * written into every badge on-chain, so it is one constant, never an env value.
 */
export const BADGE_METADATA_BASE = `${PLUNKO_SITE_URL}/badges`;
export const BADGE_SITE_URL = PLUNKO_SITE_URL;
export const BADGE_COLLECTION_NAME = "Plunko AI badges";
export const BADGE_SERIES = "v1";

export function badgeUri(kind: OnchainBadgeKind | "collection"): string {
  return `${BADGE_METADATA_BASE}/${kind}.json`;
}

function imageBlock(file: string) {
  const image = `${BADGE_METADATA_BASE}/${file}`;
  return { image, properties: { files: [{ uri: image, type: "image/png" }], category: "image" } };
}

/** One JSON per badge kind, the same for every holder: no wallet, no goal, no amount. */
export function badgeMetadata(kind: OnchainBadgeKind) {
  const def = ONCHAIN_BADGES[kind];
  const { image, properties } = imageBlock(`${kind}.png`);
  return {
    name: def.name,
    description: def.description,
    image,
    external_url: BADGE_SITE_URL,
    attributes: [
      { trait_type: "badge", value: kind },
      { trait_type: "series", value: BADGE_SERIES },
    ],
    properties,
  };
}

export function collectionMetadata() {
  const { image, properties } = imageBlock("collection.png");
  return {
    name: BADGE_COLLECTION_NAME,
    description: "Badges Plunko AI puts in a saver's own wallet. They can't be sold or sent, and they have no money value.",
    image,
    external_url: BADGE_SITE_URL,
    properties,
  };
}
