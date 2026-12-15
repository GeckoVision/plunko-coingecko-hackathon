import { address, createNoopSigner } from "@solana/kit";

import type { Tr } from "../../shared/i18n/catalog";
import { formatNumber } from "../../shared/i18n/format";
import { buildSendInstructions, checkSendMessage, usdcAccountOf, type SendRequest } from "../../shared/send";
import { formatSolShown } from "../../shared/send-sol";
import { USDC_MINT } from "../../shared/trade";
import type { KaminoVault } from "../../shared/vault";
import { guardView } from "./relay-send";
import { tokenAmount, viewFromWatched, type OwnerAccounts, type WatchedAccount } from "./trade-balances";
import type { PhoneSimulator } from "./trade-phone";
import { compileWithTables, type LatestBlockhash } from "./trade-send";

/**
 * "Checked on this phone": what a fee-relayed transaction moves, read from this phone's own
 * simulation of the bytes the relay sends (Kora in the fee-payer slot, the saver co-signing).
 *
 * Why it exists: Kora signs first (lib/wallet/relay-send.ts, step 4), and some wallets (the Seeker
 * wallet, Dec 2026) then refuse to preview a transaction that already carries a signature, so their
 * sheet says it "couldn't be simulated". The review card shows Plunko's own numbers right before
 * the wallet opens. Display only: nothing here builds, signs, orders or sends what the wallet gets.
 *
 * Every reader returns null when anything is missing or unreadable, and the card then shows
 * nothing extra: it never fills a gap with the amount the saver asked for.
 */

export type RelayPreview = {
  /** The saver's USDC, post minus pre, atomic (negative: it leaves). */
  usdcChange: bigint;
  /** A send: what the recipient's USDC account gains, atomic. */
  recipient?: { address: string; usdcChange: bigint };
  /** A vault step: the saver's share balance, post minus pre (shown without a number). */
  sharesChange?: bigint;
  /** The saver's SOL (wallet plus wrapped SOL), post minus pre, lamports. */
  solChange: bigint;
};

type Side = "pre" | "post";

function stateOf(watched: WatchedAccount[], who: string, side: Side) {
  const entry = watched.find((account) => account.address === who);
  if (!entry) throw new Error("not watched");
  return entry[side];
}

/** A USDC send's watched accounts (saver, saver's USDC, recipient's USDC) as a preview. */
export function sendPreviewFromWatched(
  watched: WatchedAccount[] | null,
  accounts: { owner: string; ownerUsdc: string; recipient: string; recipientUsdc: string },
): RelayPreview | null {
  if (!watched) return null;
  try {
    const usdc = (account: string, holder: string, side: Side) => tokenAmount(stateOf(watched, account, side), USDC_MINT, holder);
    const lamports = (side: Side) => stateOf(watched, accounts.owner, side)?.lamports ?? 0n;
    return {
      usdcChange: usdc(accounts.ownerUsdc, accounts.owner, "post") - usdc(accounts.ownerUsdc, accounts.owner, "pre"),
      recipient: {
        address: accounts.recipient,
        usdcChange: usdc(accounts.recipientUsdc, accounts.recipient, "post") - usdc(accounts.recipientUsdc, accounts.recipient, "pre"),
      },
      solChange: lamports("post") - lamports("pre"),
    };
  } catch {
    return null;
  }
}

/** A vault deposit's or withdraw's watched accounts (vault-phone.ts watches them) as a preview. */
export function vaultPreviewFromWatched(watched: WatchedAccount[] | null, accounts: OwnerAccounts, vault: KaminoVault): RelayPreview | null {
  if (!watched) return null;
  try {
    const view = viewFromWatched(watched, accounts);
    const usdc = view.tokens[vault.tokenMint];
    const shares = view.tokens[vault.sharesMint];
    if (!usdc || !shares) return null;
    return { usdcChange: usdc.post - usdc.pre, sharesChange: shares.post - shares.pre, solChange: view.solPost - view.solPre };
  } catch {
    return null;
  }
}

export type SendPreviewDeps = {
  /** Kora's address: the fee payer the relay compiles with. */
  feePayer: string;
  getLatestBlockhash: () => Promise<LatestBlockhash>;
  simulate: PhoneSimulator;
};

/**
 * A USDC send compiled the way the relay compiles it (no lookup tables, Kora pays, the saver
 * co-signs), held to the send guard, then simulated on this phone. Null on any failure.
 */
export async function previewRelaySend(request: SendRequest, deps: SendPreviewDeps): Promise<RelayPreview | null> {
  try {
    const instructions = await buildSendInstructions(request);
    const [compiled] = await compileWithTables([{ instructions, addressLookupTableAddresses: [] }], {
      feePayer: createNoopSigner(address(deps.feePayer)),
      coSigner: address(request.owner),
      getLatestBlockhash: deps.getLatestBlockhash,
      fetchTables: async () => ({}),
    });
    if (!compiled) return null;
    const guard = await checkSendMessage(request, guardView([compiled.instructions], request.owner, deps.feePayer, undefined));
    if (!guard.ok) return null;
    const [ownerUsdc, recipientUsdc] = await Promise.all([usdcAccountOf(request.owner), usdcAccountOf(request.recipient)]);
    const run = await deps.simulate(compiled.wireBase64, [request.owner, ownerUsdc, recipientUsdc]);
    if (!run.ok) return null;
    return sendPreviewFromWatched(run.watched, { owner: request.owner, ownerUsdc, recipient: request.recipient, recipientUsdc });
  } catch {
    return null;
  }
}

export type PreviewLine = { key: string; text: string };

const usdcShown = (atomic: bigint, t: Tr) => formatNumber(Number(atomic) / 1e6, t.locale, { decimals: 2 });

/**
 * The block's lines, in the screen's language. `recipientLabel` is the .skr name or the short
 * address the review already shows. An empty list means the card shows nothing extra.
 */
export function relayPreviewLines(preview: RelayPreview | null, t: Tr, recipientLabel?: string): PreviewLine[] {
  if (!preview) return [];
  const words = t.copy.review.relayPreview;
  const lines: PreviewLine[] = [];
  if (preview.usdcChange < 0n) lines.push({ key: "usdc-out", text: words.usdcOut(usdcShown(-preview.usdcChange, t)) });
  if (preview.usdcChange > 0n) lines.push({ key: "usdc-in", text: words.usdcIn(usdcShown(preview.usdcChange, t)) });
  if (preview.recipient && preview.recipient.usdcChange > 0n && recipientLabel) {
    lines.push({ key: "usdc-to", text: words.usdcTo(usdcShown(preview.recipient.usdcChange, t), recipientLabel) });
  }
  if (preview.sharesChange !== undefined && preview.sharesChange > 0n) lines.push({ key: "shares-in", text: words.sharesIn });
  if (preview.sharesChange !== undefined && preview.sharesChange < 0n) lines.push({ key: "shares-out", text: words.sharesOut });
  // Nothing of the saver's moved: there is nothing checked to show.
  if (lines.length === 0) return [];
  // SOL that left the saver's wallet (an account's rent, say); none arrives on these paths.
  if (preview.solChange > 0n) return [];
  lines.push({ key: "fee", text: words.feePaid(preview.solChange === 0n ? "0" : formatSolShown(-preview.solChange, t)) });
  return lines;
}

/**
 * Whether a review on the relay path shows the block. The sign-in wallet always goes through the
 * relay. A wallet app does on Android (MWA `signTransactions`); in a browser the relay also needs
 * a wallet that signs without sending, which the review cannot see yet, so it shows nothing
 * there rather than claim Plunko pays a fee it may not.
 */
export function relayPreviewShown(source: string | null, platform: string): boolean {
  if (source === "plunko") return true;
  return source === "wallet-app" && platform !== "web";
}

/** The line about the wallet's own sheet: only a wallet app opens one. */
export function relayWalletNoteShown(source: string | null): boolean {
  return source === "wallet-app";
}
