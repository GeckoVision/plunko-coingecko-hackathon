// `.skr` names in Send (11 Dec 2026), after solana-mobile/templates' cause-pots sample
// (features/domains, MIT). A Seeker owner can type "ana.skr" instead of an address. The name is
// read from the AllDomains name service on mainnet; the address it names is what gets signed, and
// the review card shows both, so the saver sees where the money goes before signing.
import { isSolanaAddress, recipientFromText } from "./send";

/** A typed recipient: an address (or a solana: link), a .skr name, or neither. */
export type RecipientInput = { kind: "address"; address: string } | { kind: "skr"; name: string } | { kind: "invalid" } | { kind: "empty" };

/** One label, lowercase, letters, digits and hyphens, then ".skr". No subdomains. */
const SKR_NAME = /^[a-z0-9-]+\.skr$/;

export function isSkrName(text: string): boolean {
  return SKR_NAME.test(text.trim().toLowerCase());
}

export function readRecipientInput(text: string): RecipientInput {
  const trimmed = text.trim();
  if (!trimmed) return { kind: "empty" };
  if (isSkrName(trimmed)) return { kind: "skr", name: trimmed.toLowerCase() };
  const address = recipientFromText(trimmed);
  return address ? { kind: "address", address } : { kind: "invalid" };
}

/** Looks a .skr name up; resolves to the owner's address, or null when nobody holds the name. */
export type SkrResolver = (name: string) => Promise<string | null>;

export type ResolvedRecipient = { ok: true; address: string; name: string | null } | { ok: false; reason: string };

export const SKR_NOT_FOUND = (name: string) => `Nobody holds ${name} right now. Check the spelling, or paste the wallet address. Nothing was sent.`;
export const SKR_UNREADABLE = (name: string) => `Plunko couldn't look up ${name} just now. Try again, or paste the wallet address. Nothing was sent.`;
export const RECIPIENT_INVALID = "That doesn't look like a Solana address or a .skr name.";

export async function resolveRecipient(input: RecipientInput, resolve: SkrResolver): Promise<ResolvedRecipient> {
  if (input.kind === "address") return { ok: true, address: input.address, name: null };
  if (input.kind !== "skr") return { ok: false, reason: RECIPIENT_INVALID };
  let owner: string | null;
  try {
    owner = await resolve(input.name);
  } catch {
    // The package throws for a name wrapped as an NFT and for RPC failures; neither is sendable.
    return { ok: false, reason: SKR_UNREADABLE(input.name) };
  }
  if (!owner) return { ok: false, reason: SKR_NOT_FOUND(input.name) };
  if (!isSolanaAddress(owner)) return { ok: false, reason: SKR_UNREADABLE(input.name) };
  return { ok: true, address: owner, name: input.name };
}

/** "ana.skr → AbCd…WxYz" under the To field, and on the review card. */
export function skrLine(name: string, address: string, short: (address: string) => string): string {
  return `${name} → ${short(address)}`;
}

/**
 * The review card's "To" lines. With a .skr name the resolved address is always shown under it:
 * the address is what gets signed, so it must be on the card the saver approves.
 */
export function reviewToLines(name: string | null, address: string, short: (address: string) => string): string[] {
  return name ? [`To ${name}`, short(address)] : [`To ${short(address)}`];
}
