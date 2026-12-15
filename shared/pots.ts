// Shared pots, v0: one goal that several people save toward, each from their own wallet.
// The pot is a shared view, never a shared account: nobody sends money to it, and Plunko holds
// nothing. Each member's part is what their own wallet holds in USDC and Plunko's vaults, the
// same reading as their own goal. Joining and leaving are wallet-signed texts (no transaction,
// no SOL), built here and checked byte for byte on the server. Pure: no React, no network.
import { getBase58Decoder } from "@solana/kit";

import { cleanLine, formatByMonth, formatCommitmentAmount } from "./commitment";
import type { Tr } from "./i18n/catalog";
import { formatMoney as formatLocal } from "./i18n/format";
import { makeNonce } from "../lib/wallet/siws";
import { CodedError, serverErrorEnglish } from "./server-errors";

export const POT_HEADER = "Plunko AI shared pot";
export const POT_MAX_MEMBERS = 8;
export const POT_MAX_PER_WALLET = 10;
export const POT_MIN_TARGET_USD = 10;
export const POT_MAX_TARGET_USD = 100_000;
export const POT_NAME_MAX = 40;
export const MEMBER_NAME_MAX = 24;
/** A signed text older (or newer) than this is refused: it cannot be replayed later. */
export const POT_SIGNATURE_WINDOW_MS = 10 * 60_000;
export const POT_MONTH_CHOICES = [3, 6, 12, 24] as const;
export const POT_TARGET_CHOICES = [500, 1_000, 5_000] as const;

/** 16 random bytes in base58: 21 or 22 characters, never guessed. */
export const POT_ID = /^[1-9A-HJ-NP-Za-km-z]{20,24}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A refusal Plunko wrote for the pot screens: a code the app says in its own language (shared/server-errors.ts). */
export class PotError extends CodedError {}

/**
 * The pot refusals, in English. The server raises the same sentences, so the screen maps them back
 * to the reader's language with potErrorLine.
 */
export const POT_ERRORS = {
  codeUnreadable: "That pot code can't be read.",
  needsName: "The pot needs a name.",
  goalRange: (min: string, max: string) => `The goal must be between ${min} and ${max}.`,
  needsMonth: "The pot needs a month, like 2027-06.",
  memberName: "Add the name the others will see.",
  tooOld: "That signature is too old. Sign again.",
} as const;

// The goal-range refusal as the server and validatePotTerms raise it (a CodedError's English).
const goalRangeEnglish = () => serverErrorEnglish("potGoalRange", { min: POT_MIN_TARGET_USD, max: POT_MAX_TARGET_USD });

/** A pot refusal's English sentence in the screen's language; any other text comes back as it is. */
export function potErrorLine(message: string, t?: Tr): string {
  if (!t) return message;
  const words = t.copy.moneyMove.potErrors;
  if (message === goalRangeEnglish()) return words.goalRange(formatLocal(POT_MIN_TARGET_USD, "USD", t.locale), formatLocal(POT_MAX_TARGET_USD, "USD", t.locale));
  if (message === POT_ERRORS.codeUnreadable) return words.codeUnreadable;
  if (message === POT_ERRORS.needsName) return words.needsName;
  if (message === POT_ERRORS.needsMonth) return words.needsMonth;
  if (message === POT_ERRORS.memberName) return words.memberName;
  if (message === POT_ERRORS.tooOld) return words.tooOld;
  return message;
}

export interface PotTerms {
  id: string;
  name: string;
  targetUsd: number;
  /** "YYYY-MM". */
  byMonth: string;
}

export interface PotJoinInput {
  pot: PotTerms;
  memberName: string;
  address: string;
  date: Date;
  nonce: string;
}

export interface PotLeaveInput {
  potId: string;
  address: string;
  date: Date;
  nonce: string;
}

export function potIdFrom(randomBytes: Uint8Array): string {
  if (randomBytes.length !== 16) throw new PotError("potIdBytes");
  return getBase58Decoder().decode(randomBytes);
}

export function isPotId(value: unknown): value is string {
  return typeof value === "string" && POT_ID.test(value);
}

export function cleanPotName(text: string): string {
  return cleanLine(text.replace(/"/g, "'"), POT_NAME_MAX);
}

export function cleanMemberName(text: string): string {
  return cleanLine(text.replace(/"/g, "'"), MEMBER_NAME_MAX);
}

/** Throws PotError when the terms cannot be a pot. Returns the cleaned terms. */
export function checkTerms(terms: PotTerms): PotTerms {
  if (!isPotId(terms.id)) throw new PotError("potCodeUnreadable");
  const name = cleanPotName(terms.name);
  if (!name) throw new PotError("potNameMissing");
  if (!Number.isFinite(terms.targetUsd) || terms.targetUsd < POT_MIN_TARGET_USD || terms.targetUsd > POT_MAX_TARGET_USD) {
    throw new PotError("potGoalRange", { min: POT_MIN_TARGET_USD, max: POT_MAX_TARGET_USD });
  }
  if (!MONTH.test(terms.byMonth)) throw new PotError("potMonthMissing");
  return { id: terms.id, name, targetUsd: Math.round(terms.targetUsd), byMonth: terms.byMonth };
}

/**
 * The text a member signs to join (the creator signs the same text to start the pot). It names the
 * pot's terms, so a member never joins a pot whose name or goal changed after they read it, and
 * it says in plain words what the others will see.
 */
export function buildJoinMessage(input: PotJoinInput): string {
  const pot = checkTerms(input.pot);
  const memberName = cleanMemberName(input.memberName);
  if (!memberName) throw new PotError("potMemberNameMissing");
  return [
    POT_HEADER,
    `I join "${pot.name}": ${formatCommitmentAmount(pot.targetUsd)} USD by ${formatByMonth(pot.byMonth)}.`,
    "The others in this pot will see my name and what this wallet holds in USDC and Plunko's vaults.",
    "My money stays in my own wallet. Nobody can move it from this pot.",
    `Pot: ${pot.id}`,
    `Name: ${memberName}`,
    `Wallet: ${input.address.trim()}`,
    `Date: ${input.date.toISOString()}`,
    `Nonce: ${makeNonce(input.nonce)}`,
  ].join("\n");
}

export function buildLeaveMessage(input: PotLeaveInput): string {
  if (!isPotId(input.potId)) throw new PotError("potCodeUnreadable");
  return [
    POT_HEADER,
    "I leave this shared pot. My name and wallet come off it.",
    `Pot: ${input.potId}`,
    `Wallet: ${input.address.trim()}`,
    `Date: ${input.date.toISOString()}`,
    `Nonce: ${makeNonce(input.nonce)}`,
  ].join("\n");
}

/** Refuses a signed text dated outside the window around now. */
export function checkFresh(date: Date, now: Date): void {
  if (Number.isNaN(date.getTime()) || Math.abs(now.getTime() - date.getTime()) > POT_SIGNATURE_WINDOW_MS) {
    throw new PotError("potSignatureOld");
  }
}

export interface PotMemberView {
  name: string;
  /** First 4 and last 4 of the wallet. The full address is never sent to other members. */
  wallet: string;
  /** USDC plus Plunko vaults, in dollars. null when that wallet could not be read now. */
  savedUsd: number | null;
  creator: boolean;
  you: boolean;
}

export interface PotView {
  id: string;
  name: string;
  targetUsd: number;
  byMonth: string;
  members: PotMemberView[];
  /** Sum of the members read; members that could not be read are left out and counted in `unread`. */
  totalUsd: number;
  unread: number;
  /** 0..1, capped at 1. */
  progress: number;
  readAt: string;
}

export function potTotals(members: readonly Pick<PotMemberView, "savedUsd">[], targetUsd: number): { totalUsd: number; unread: number; progress: number } {
  let total = 0;
  let unread = 0;
  for (const member of members) {
    if (member.savedUsd === null || !Number.isFinite(member.savedUsd)) unread += 1;
    else total += Math.max(0, member.savedUsd);
  }
  const totalUsd = Math.round(total * 100) / 100;
  return { totalUsd, unread, progress: targetUsd > 0 ? Math.min(1, totalUsd / targetUsd) : 0 };
}

/** What the invite says: the code first (it works in any Plunko), then the link. */
export function potInviteText(pot: Pick<PotTerms, "id" | "name">, siteUrl: string, t?: Tr): string {
  const words = t?.copy.moneyMove.pots ?? POT_COPY;
  return [
    words.inviteJoin(cleanPotName(pot.name)),
    words.inviteHow,
    `${words.inviteCode} ${pot.id}`,
    `${siteUrl.replace(/\/+$/, "")}/pot/${pot.id}`,
  ].join("\n");
}

/** A pasted invite, link or bare code -> the pot id, or null. */
export function potIdFromText(text: string): string | null {
  const trimmed = text.trim();
  if (isPotId(trimmed)) return trimmed;
  const fromLink = /\/pot\/([1-9A-HJ-NP-Za-km-z]{20,24})(?![1-9A-HJ-NP-Za-km-z])/.exec(trimmed);
  if (fromLink) return fromLink[1];
  // "Code:" in English, "Código:" in a Portuguese or Spanish invite.
  const fromCode = /C(?:ode|ódigo):\s*([1-9A-HJ-NP-Za-km-z]{20,24})(?![1-9A-HJ-NP-Za-km-z])/.exec(trimmed);
  return fromCode ? fromCode[1] : null;
}

export const POT_COPY = Object.freeze({
  cardTitle: "Shared pots",
  cardEmpty: "Save toward one goal with family or friends. Each of you keeps your money in your own wallet.",
  start: "Start a shared pot",
  join: "Join with a code",
  whatYouSign: "You sign a message, not a payment. It costs no SOL and moves nothing.",
  howItWorks:
    "A shared pot is a goal you see together. Nobody sends money to it: each member saves in their own wallet, and the pot adds up what each wallet holds in USDC and Plunko's vaults. Plunko can't move anyone's money.",
  sameMoney: "A member's amount is the same reading as their own goal, so money saved for both shows in both.",
  leaveNote: "Leaving takes your name and wallet off the pot. \"Delete my data\" only clears this phone, so leave your pots first.",
  unread: "Some wallets couldn't be read just now; they are left out of the total.",
  /** The invite's lines (potInviteText). */
  inviteJoin: (name: string) => `Join my shared pot "${name}" on Plunko AI.`,
  inviteHow: "Each of us saves in our own wallet; the pot shows how far we are together.",
  inviteCode: "Code:",
  /** The Goal tab's row. */
  rowA11y: (name: string, pct: number) => `${name}, ${pct} percent`,
  rowFallback: "Shared pot",
  rowError: "Couldn't read this pot",
  reading: "Reading…",
  ofTarget: (total: string, target: string) => `${total} of ${target}`,
  justYou: "Just you so far",
  people: (count: number) => `${count} people`,
  /** The pot screen. */
  linkUnreadable: "That pot link can't be read.",
  readingPot: "Reading the pot…",
  noPot: "No pot has this code.",
  noPotBody: "Check it with the person who sent it. A pot closes when its last member leaves.",
  byMonth: (month: string) => `By ${month}`,
  of: (target: string) => `of ${target}`,
  together: (pct: number) => `${pct}% together`,
  whosIn: "Who's in",
  you: " (you)",
  startedIt: " · started it",
  inviteCopied: "Invite copied",
  invite: "Invite someone",
  hideQr: "Hide the QR code",
  showQr: "Show a QR code to scan",
  qrLabel: (name: string) => `QR code to join ${name}`,
  qrBody: (code: string) => `Your friend scans this with their phone's camera and Plunko opens on this pot. Code: ${code}`,
  joinThis: "Join this pot",
  namePlaceholder: "The name the others see",
  nameA11y: "Your name in the pot",
  waitingWallet: "Waiting for your wallet…",
  signJoin: "Sign and join",
  openInWallet: "Open Plunko inside a Solana wallet to sign.",
  detailsTitle: "Details: how a shared pot works",
  leave: "Leave this pot",
  /** Join with a code. */
  joinLead: "Paste the invite you got, or just its code. Or scan the pot's QR code with your phone's camera.",
  codePlaceholder: "Code or invite",
  codeA11y: "Pot code or invite",
  codeUnreadable: "That isn't a pot code Plunko can read.",
  open: "Open the pot",
  /** Start a pot. */
  newTitle: "What are you saving for together?",
  potName: "Pot name",
  potNamePlaceholder: "e.g. Family trip to Bariloche",
  goalDollars: "Goal, in dollars",
  byWhen: "By when",
  yourName: "Your name in the pot",
  yourNamePlaceholder: "e.g. Ana",
  howTitle: "How it works",
  signStart: "Sign and start the pot",
  whichWallet: (wallet: string) => `If your phone asks which wallet to use, pick the one you connected (${wallet})`,
});
