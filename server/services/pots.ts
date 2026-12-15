// Shared pots, v0, on the server: who is in which pot, and how much each member's own wallet holds.
// Nothing here moves money or holds a key. Every write is a wallet-signed text the server rebuilds
// from the request and checks byte for byte (shared/pots.ts), dated within 10 minutes and with a
// nonce used once. What is stored, per pot: its terms, and each member's wallet and chosen name.
// The signed texts are checked and dropped. A pot is deleted when its last member leaves.
//
// Keys: pot:<id> (terms), pot:<id>:m (hash wallet -> member), potw:<wallet> (set of pot ids),
// potn:<nonce> (used nonces, one day).
import { verifyWalletSignature, CommitmentError } from "../../shared/commitment";
import {
  POT_MAX_MEMBERS,
  POT_MAX_PER_WALLET,
  PotError,
  buildJoinMessage,
  buildLeaveMessage,
  checkFresh,
  checkTerms,
  cleanMemberName,
  isPotId,
  potTotals,
  type PotMemberView,
  type PotTerms,
  type PotView,
} from "../../shared/pots";
import { truncateAddress } from "../../shared/kobby";
import { kvCall, kvReady, KvError, type KvDeps, type KvEnv } from "./kv";

export type PotsEnv = KvEnv & { KOBBY_POTS_ENABLED?: string };

export type PotsDeps = KvDeps & {
  env: PotsEnv;
  now: () => Date;
  /** USDC plus Plunko vaults held by this wallet, in dollars; null when it can't be read now. */
  savedUsd: (wallet: string) => Promise<number | null>;
};

type PotRow = { name: string; targetUsd: number; byMonth: string; createdAt: string; creator: string };
type MemberRow = { name: string; joinedAt: string };

const NONCE_TTL_S = 24 * 60 * 60;
const potKey = (id: string) => `pot:${id}`;
const membersKey = (id: string) => `pot:${id}:m`;
const walletKey = (wallet: string) => `potw:${wallet}`;
const nonceKey = (nonce: string) => `potn:${nonce}`;

/** On unless switched off, and only with the store set. */
export function potsReady(env: PotsEnv): boolean {
  return env.KOBBY_POTS_ENABLED?.trim().toLowerCase() !== "off" && kvReady(env);
}

export type SignedJoin = { pot: PotTerms; memberName: string; address: string; date: string; nonce: string; signature: string };
export type SignedLeave = { potId: string; address: string; date: string; nonce: string; signature: string };

function checkSignature(message: string, signature: string, address: string): void {
  try {
    verifyWalletSignature({ messageBytes: new TextEncoder().encode(message), signature, address });
  } catch (error) {
    if (error instanceof CommitmentError) throw new PotError("potSignatureMismatch");
    throw error;
  }
}

async function useNonce(deps: PotsDeps, nonce: string): Promise<void> {
  const fresh = (await kvCall(deps, ["SET", nonceKey(nonce), "1", "NX", "EX", NONCE_TTL_S])) === "OK";
  if (!fresh) throw new PotError("potSignatureUsed");
}

async function readRow(deps: PotsDeps, id: string): Promise<PotRow | null> {
  const raw = await kvCall(deps, ["GET", potKey(id)]);
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as PotRow;
  } catch {
    return null;
  }
}

function sameTerms(row: PotRow, terms: PotTerms): boolean {
  return row.name === terms.name && row.targetUsd === terms.targetUsd && row.byMonth === terms.byMonth;
}

/** Adds the member, keeping both caps even when two joins race: over a cap, the add is undone. */
async function addMember(deps: PotsDeps, id: string, wallet: string, name: string): Promise<void> {
  const already = await kvCall(deps, ["HEXISTS", membersKey(id), wallet]);
  if (Number(already) === 1) {
    await kvCall(deps, ["HSET", membersKey(id), wallet, JSON.stringify({ name, joinedAt: deps.now().toISOString() } satisfies MemberRow)]);
    return;
  }
  if (Number(await kvCall(deps, ["SCARD", walletKey(wallet)])) >= POT_MAX_PER_WALLET) {
    throw new PotError("potWalletLimit", { max: POT_MAX_PER_WALLET });
  }
  await kvCall(deps, ["HSET", membersKey(id), wallet, JSON.stringify({ name, joinedAt: deps.now().toISOString() } satisfies MemberRow)]);
  if (Number(await kvCall(deps, ["HLEN", membersKey(id)])) > POT_MAX_MEMBERS) {
    await kvCall(deps, ["HDEL", membersKey(id), wallet]);
    throw new PotError("potFull", { max: POT_MAX_MEMBERS });
  }
  await kvCall(deps, ["SADD", walletKey(wallet), id]);
}

function storeFailure(error: unknown): never {
  if (error instanceof KvError) throw new PotError("potUnavailable");
  throw error;
}

/** The creator's signed join text starts the pot. The id is the creator's, signed in that text. */
export async function createPot(input: SignedJoin, deps: PotsDeps): Promise<{ id: string }> {
  try {
    const terms = checkTerms(input.pot);
    const date = new Date(input.date);
    checkFresh(date, deps.now());
    const message = buildJoinMessage({ pot: terms, memberName: input.memberName, address: input.address, date, nonce: input.nonce });
    checkSignature(message, input.signature, input.address);
    await useNonce(deps, input.nonce);
    if (Number(await kvCall(deps, ["SCARD", walletKey(input.address)])) >= POT_MAX_PER_WALLET) {
      throw new PotError("potWalletLimit", { max: POT_MAX_PER_WALLET });
    }
    const row: PotRow = { name: terms.name, targetUsd: terms.targetUsd, byMonth: terms.byMonth, createdAt: deps.now().toISOString(), creator: input.address };
    const made = (await kvCall(deps, ["SET", potKey(terms.id), JSON.stringify(row), "NX"])) === "OK";
    if (!made) throw new PotError("potCodeTaken");
    await addMember(deps, terms.id, input.address, cleanMemberName(input.memberName));
    return { id: terms.id };
  } catch (error) {
    return storeFailure(error);
  }
}

/** A member joins on the terms they read: a pot whose terms differ from the signed text is refused. */
export async function joinPot(input: SignedJoin, deps: PotsDeps): Promise<{ id: string }> {
  try {
    const terms = checkTerms(input.pot);
    const date = new Date(input.date);
    checkFresh(date, deps.now());
    const message = buildJoinMessage({ pot: terms, memberName: input.memberName, address: input.address, date, nonce: input.nonce });
    checkSignature(message, input.signature, input.address);
    const row = await readRow(deps, terms.id);
    if (!row) throw new PotError("potNotFound");
    if (!sameTerms(row, terms)) throw new PotError("potTermsChanged");
    await useNonce(deps, input.nonce);
    await addMember(deps, terms.id, input.address, cleanMemberName(input.memberName));
    return { id: terms.id };
  } catch (error) {
    return storeFailure(error);
  }
}

/** The member leaves; the last one out deletes the pot. */
export async function leavePot(input: SignedLeave, deps: PotsDeps): Promise<{ left: true; deleted: boolean }> {
  try {
    const date = new Date(input.date);
    checkFresh(date, deps.now());
    checkSignature(buildLeaveMessage({ potId: input.potId, address: input.address, date, nonce: input.nonce }), input.signature, input.address);
    await useNonce(deps, input.nonce);
    await kvCall(deps, ["HDEL", membersKey(input.potId), input.address]);
    await kvCall(deps, ["SREM", walletKey(input.address), input.potId]);
    const left = Number(await kvCall(deps, ["HLEN", membersKey(input.potId)]));
    if (left === 0) {
      await kvCall(deps, ["DEL", potKey(input.potId), membersKey(input.potId)]);
      return { left: true, deleted: true };
    }
    return { left: true, deleted: false };
  } catch (error) {
    return storeFailure(error);
  }
}

function parseMembers(raw: unknown): { wallet: string; row: MemberRow }[] {
  // HGETALL over REST answers a flat list: field, value, field, value.
  if (!Array.isArray(raw)) return [];
  const out: { wallet: string; row: MemberRow }[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    try {
      const row = JSON.parse(String(raw[i + 1])) as MemberRow;
      if (typeof row.name === "string" && typeof row.joinedAt === "string") out.push({ wallet: String(raw[i]), row });
    } catch {
      // A member row that can't be read is left out rather than shown wrong.
    }
  }
  return out.sort((a, b) => a.row.joinedAt.localeCompare(b.row.joinedAt));
}

/**
 * The pot as its members see it. Wallets go out as first 4 + last 4 only; `you` says whether the
 * viewer's own wallet is a member. Anyone with the code can read it: the code is the invite.
 */
export async function readPot(input: { id: string; viewer?: string }, deps: PotsDeps): Promise<PotView | null> {
  if (!isPotId(input.id)) return null;
  try {
    const row = await readRow(deps, input.id);
    if (!row) return null;
    const members = parseMembers(await kvCall(deps, ["HGETALL", membersKey(input.id)]));
    const saved = await Promise.all(members.map((m) => deps.savedUsd(m.wallet).catch(() => null)));
    const views: PotMemberView[] = members.map((m, i) => ({
      name: m.row.name,
      wallet: truncateAddress(m.wallet, 4),
      savedUsd: saved[i] === null ? null : Math.round((saved[i] as number) * 100) / 100,
      creator: m.wallet === row.creator,
      you: input.viewer !== undefined && m.wallet === input.viewer,
    }));
    return { id: input.id, name: row.name, targetUsd: row.targetUsd, byMonth: row.byMonth, members: views, ...potTotals(views, row.targetUsd), readAt: deps.now().toISOString() };
  } catch (error) {
    return storeFailure(error);
  }
}
