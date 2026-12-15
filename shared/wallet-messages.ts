// The English sentences the wallet path writes (lib/wallet: the phone check, the compile, the
// relay, the wallet provider) and the screen's translation of each. The wallet modules keep
// throwing their English, which their tests read; a review screen passes what reached it through
// walletMessage(), which finds the sentence here and shows it in the screen's language. A
// sentence it does not know (a guard's technical reason, a wallet app's own text) shows one plain
// translated line with the original behind Details; a raw node error goes through plainRpcError.
// tests/wallet-messages.test.ts checks every sentence here still appears in its lib/wallet source.
// Pure, no React; en.ts collects WALLET_MESSAGES, so this never imports the catalog at run time.
import type { Tr } from "./i18n/catalog";
import { plainRpcError } from "./rpc-error";

export const WALLET_MESSAGES = {
  // trade-phone.ts
  simulationFailed: "This transaction failed when this phone simulated it, so Plunko won't ask your wallet to sign it. Nothing was sent.",
  simulationUnavailable: "Plunko couldn't simulate this transaction on this phone, so it won't ask your wallet to sign it. Nothing was sent.",
  buildMismatch: "The transaction Plunko built on this phone doesn't match what the server prepared.",
  notEverySimulation: "Not every transaction passed its simulation, so Plunko won't ask your wallet to sign.",
  couldntCheckSign: "Plunko couldn't check this transaction, so it won't ask your wallet to sign it.",
  // vault-phone.ts
  vaultMismatch: "The server prepared a different vault action than the one you asked for.",
  serverDidntPrepare: "The server did not prepare this transaction.",
  notOurVault: "This vault is not one Plunko saves in.",
  oneVaultTransaction: "A vault deposit or withdrawal is one transaction.",
  vaultSimulationFailed: "The transaction did not pass its simulation, so Plunko won't ask your wallet to sign.",
  // use-trade-review.ts
  couldntReadMarket: "Plunko couldn't read the market on this phone.",
  couldntCheck: "Plunko couldn't check this transaction.",
  walletDidntSend: "The wallet didn't send the transaction.",
  // trade-send.ts
  unreadableAddress: "The prepared transaction has an address Plunko can't read, so it won't ask your wallet to sign it.",
  secondSignature: "This transaction would need a second signature besides your wallet's, so Plunko won't send it.",
  unreadableTable: "The route names a lookup table Plunko can't read, so it won't ask your wallet to sign it.",
  tablesUnreachable: "Plunko couldn't read the route's lookup tables from Solana, so it won't ask your wallet to sign it.",
  tableMissing: "A lookup table the route needs could not be read, so Plunko won't ask your wallet to sign it.",
  staticAccount:
    "An account Plunko checks would be read from a lookup table instead of being fixed by your signature, so Plunko won't ask your wallet to sign it.",
  noTransaction: "There is no transaction to sign.",
  solanaUnreachable: "Plunko couldn't reach Solana to build the transaction. Nothing was sent.",
  // relay-send.ts and shared/vault.ts (the same sentence on both sides)
  relayOff: "Plunko can't pay the network fee for your Plunko wallet right now. Nothing was sent.",
  relayChanged: "The fee service returned a different transaction than the one Plunko checked, so it was not signed. Nothing was sent.",
  oneAtATime: "From your Plunko wallet this takes one transaction at a time. Nothing was sent.",
  // wallet-provider.tsx and wallet-provider.native.tsx
  noWebWallet:
    "No Solana wallet answered in this browser. On a phone, open Plunko inside your wallet app's browser (Phantom or Solflare). On a computer, install a wallet extension.",
  connectionCancelled: "Wallet connection was cancelled. Nothing changed.",
  couldntConnect: "The wallet couldn't connect. Is a Solana wallet installed?",
  noAccount: "The wallet connected without an account.",
  signInExpired: "Your sign-in has expired. Sign in again and retry. Nothing was sent.",
  plunkoWalletDidntSend: "Your Plunko wallet didn't send the transaction.",
  connectToSign: "Connect your wallet to sign.",
  signatureCancelled: "Signature cancelled. Nothing more was sent.",
} as const;

export type WalletMessageId = keyof typeof WALLET_MESSAGES;

/** The sentences with a number in them, and the generic lines for a sentence this table does not know. */
export const WALLET_MESSAGE_LINES = {
  /** "The transaction is 1300 bytes; Solana accepts at most 1232." (+ " Nothing was sent." when sent was tried). */
  tooBig: (bytes: number, max: number) => `The transaction is ${bytes} bytes; Solana accepts at most ${max}.`,
  nothingSent: "Nothing was sent.",
  /** A guard reason Plunko has no translation for: the plain verdict, the reason behind Details. */
  guardRefused: "Plunko's check on this phone did not pass, so it won't ask your wallet to sign. Nothing was sent.",
  /** A send that failed with words from outside Plunko (a wallet app's own message). */
  sendFailed: "The wallet didn't send the transaction.",
} as const;

const TOO_BIG = /^The transaction is (\d+) bytes; Solana accepts at most (\d+)\.( Nothing was sent\.)?$/;

const BY_TEXT: ReadonlyMap<string, WalletMessageId> = new Map(
  (Object.entries(WALLET_MESSAGES) as [WalletMessageId, string][]).map(([id, text]) => [text, id]),
);

export type ShownMessage = { line: string; details: string | null };

/**
 * What a review screen shows for a message from the wallet path. `kind` picks the generic line
 * for a sentence this table does not know: "guard" for a refused check, "send" for a failed send.
 * English shows a known or unknown sentence as it is; only a raw node error is reworded.
 */
export function walletMessage(raw: string | null | undefined, t?: Tr, kind: "guard" | "send" = "send"): ShownMessage {
  const text = (raw ?? "").trim();
  const words = t?.copy.review.messages ?? WALLET_MESSAGES;
  const lines = t?.copy.review.messageLines ?? WALLET_MESSAGE_LINES;
  if (!text) return { line: kind === "guard" ? lines.guardRefused : lines.sendFailed, details: null };
  const rpc = plainRpcError(text, t);
  if (rpc) return rpc;
  const id = BY_TEXT.get(text);
  if (id) return { line: words[id], details: null };
  const big = TOO_BIG.exec(text);
  if (big) return { line: `${lines.tooBig(Number(big[1]), Number(big[2]))}${big[3] ? ` ${lines.nothingSent}` : ""}`, details: null };
  if (!t || t.locale === "en") return { line: text, details: null };
  return { line: kind === "guard" ? lines.guardRefused : lines.sendFailed, details: text };
}
