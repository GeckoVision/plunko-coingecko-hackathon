// "Who can freeze this?" (R1-b, founder 11 Dec 2026; Figma "6b"). The USDC mint's freeze authority
// is read live from the chain each time the screen opens, and the rows are built from that read.
// Every digital dollar's issuer (USDC, USDT, USDG) can freeze one account; this screen reads USDC's,
// the one Plunko uses. Never "nobody can freeze it", never "only USDC's issuer can". Pure, no React.
import { getAddressDecoder } from "@solana/kit";

import type { Tr } from "./i18n/catalog";
import { USDC_MINT } from "./trade";

export type FreezeRead = { ok: true; authority: string | null; readAt: string } | { ok: false; readAt: string };

/** SPL mint layout: the freeze authority's option tag is a u32 at byte 46, the key at bytes 50..82. */
const FREEZE_OPTION_OFFSET = 46;
const FREEZE_KEY_OFFSET = 50;
const MINT_SIZE = 82;

/**
 * The freeze authority from a mint account's raw bytes: its address when set, null when switched
 * off. Throws on bytes that are not a mint, so a bad read is never shown as "none".
 */
export function mintFreezeAuthority(data: Uint8Array): string | null {
  if (data.length < MINT_SIZE) throw new Error("Not a token mint.");
  const tag = data[FREEZE_OPTION_OFFSET] | (data[FREEZE_OPTION_OFFSET + 1] << 8) | (data[FREEZE_OPTION_OFFSET + 2] << 16) | (data[FREEZE_OPTION_OFFSET + 3] << 24);
  if (tag === 0) return null;
  if (tag !== 1) throw new Error("Not a token mint.");
  return getAddressDecoder().decode(data.slice(FREEZE_KEY_OFFSET, FREEZE_KEY_OFFSET + 32));
}

export type FreezeRow = { who: string; answer: string };

function hhmm(at: string): string | null {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Every word of the "Who can freeze this?" screen and card; the catalog gathers it as `freeze`. */
export const FREEZE_WORDS = Object.freeze({
  title: "Who can freeze this?",
  reading: "Reading the Solana chain…",
  readFailed: "Plunko couldn't read the Solana chain just now, so this screen doesn't say who can freeze USDC. Try again in a moment.",
  readAt: (time: string) => `Read live from the Solana chain at ${time}.`,
  readNoTime: "Read live from the Solana chain.",
  who: { plunko: "Plunko", bank: "A bank or cooperative", circle: "Circle, which issues USDC", sol: "SOL, for comparison" },
  cant: "Can't",
  oneWallet: "This one wallet",
  switchedOff: "Can't (switched off)",
  noOne: "No one",
  explainerTitle: "Every digital dollar's issuer can block one account. For USDC, the one Plunko uses, that is Circle.",
  explainerBody: "Circle's freeze applies to one wallet at a time, for example on a court order. Plunko, banks and cooperatives can't touch the money in your own wallet.",
  readAgain: "Read it again",
  readLessons: "Read the lessons",
});

type FreezeWords = typeof FREEZE_WORDS;
const words = (tr?: Tr): FreezeWords => (tr?.copy.freeze as FreezeWords | undefined) ?? FREEZE_WORDS;

/** "Read live from the Solana chain at 14:02." or why it couldn't be. */
export function freezeReadLine(read: FreezeRead | null, tr?: Tr): string {
  const w = words(tr);
  if (!read) return w.reading;
  const at = hhmm(read.readAt);
  if (!read.ok) return w.readFailed;
  return at ? w.readAt(at) : w.readNoTime;
}

/** The four rows. Null when the read failed: no row is claimed without it. */
export function freezeRows(read: FreezeRead | null, tr?: Tr): FreezeRow[] | null {
  if (!read || !read.ok) return null;
  const w = words(tr);
  return [
    { who: w.who.plunko, answer: w.cant },
    { who: w.who.bank, answer: w.cant },
    { who: w.who.circle, answer: read.authority ? w.oneWallet : w.switchedOff },
    { who: w.who.sol, answer: w.noOne },
  ];
}

export const FREEZE_EXPLAINER_TITLE = FREEZE_WORDS.explainerTitle;
export const FREEZE_EXPLAINER_BODY = FREEZE_WORDS.explainerBody;

/** "Token: USDC · EPjF…Dt1v · freeze authority: set". */
export function freezeTokenLine(mint: string, read: FreezeRead | null): string {
  const short = `${mint.slice(0, 4)}…${mint.slice(-4)}`;
  const state = !read ? "reading" : !read.ok ? "couldn't read" : read.authority ? "set" : "none";
  return `Token: USDC · ${short} · freeze authority: ${state}`;
}

/** The Goal home card's words, in English (collected as en.home.freezeCard). */
export const FREEZE_CARD_COPY = {
  reading: "Reading the Solana chain…",
  tapToRead: "Tap to read it live from the chain",
  canBlock: "Circle can block one wallet",
  switchedOff: "USDC's freeze authority is switched off",
  /** "Circle can block one wallet · checked 14:02". */
  checked: (what: string, at: string) => `${what} · checked ${at}`,
} as const;

/** The Goal home's card line: "Circle can block one wallet · checked 14:02". */
export function freezeCardLine(read: FreezeRead | null, t?: Tr): string {
  const words = t?.copy.home.freezeCard ?? FREEZE_CARD_COPY;
  if (!read) return words.reading;
  if (!read.ok) return words.tapToRead;
  const at = hhmm(read.readAt);
  const what = read.authority ? words.canBlock : words.switchedOff;
  return at ? words.checked(what, at) : what;
}

/** One live read of the USDC mint through `read` (the phone's own RPC); any failure is a failed read. */
export async function readUsdcFreeze(read: (account: string) => Promise<Uint8Array | null>, now: () => Date = () => new Date()): Promise<FreezeRead> {
  const readAt = now().toISOString();
  try {
    const data = await read(USDC_MINT);
    if (!data) return { ok: false, readAt };
    return { ok: true, authority: mintFreezeAuthority(data), readAt };
  } catch {
    return { ok: false, readAt };
  }
}
