// The saver's plan on the server, under their wallet, so it follows them to the web or a new phone.
// Per wallet only: one record per address, never pooled, never counted, deletable by its owner.
// It holds the plan the saver typed and chose (goal, amounts, lessons, choices), never a key, a
// signature or a token. Reading or writing it takes a session token that only a wallet signature
// opens: the phone signs one text (shared/profile-sync.ts), dated within 10 minutes, nonce used
// once, and gets back an HMAC token over (address, session id, expiry) that lasts 30 days. The
// session id is a row in `profile_sessions`, so an erase signs every device out.
//
// Where: the plan in MongoDB (database `plunko`, collections `profiles` and `profile_sessions`;
// server/services/db.ts). The used nonces and the per-wallet session counter in Upstash (profn:,
// plunko:profsess:): short-lived keys stay there, user data does not. The state is personal data
// (the goal's name is the saver's own words): it is never logged and never put in an error.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { SyncedProfile } from "../../lib/state/profile-merge";
import { verifyWalletSignature } from "../../shared/commitment";
import { POT_ID, POT_MAX_PER_WALLET } from "../../shared/pots";
import {
  PROFILE_MAX_BYTES,
  PROFILE_SESSION_DAYS,
  PROFILE_SIGNATURE_WINDOW_MS,
  buildProfileSessionMessage,
} from "../../shared/profile-sync";
import { UserFacingError } from "../_core/errors";
import {
  DbError,
  dbReady,
  profileSessionsCollection,
  profilesCollection,
  type DbEnv,
  type ProfileSessionsCollection,
  type ProfilesCollection,
} from "./db";
import { defaultKvDeps, kvCall, KvError, type KvDeps, type KvEnv } from "./kv";

export type ProfileEnv = KvEnv & DbEnv & { PROFILE_SESSION_SECRET?: string };
export type ProfileDeps = KvDeps & {
  env: ProfileEnv;
  now: () => Date;
  /** The `profiles` collection; a light fake in tests. */
  profiles: () => Promise<ProfilesCollection>;
  /** The `profile_sessions` collection; a light fake in tests. */
  sessions: () => Promise<ProfileSessionsCollection>;
};

/**
 * A refusal the saver may read, as a code (shared/i18n/sections/errors.*.ts), so the app says it in
 * the screen's language. Never carries the secret, a token or a signature.
 */
export class ProfileError extends UserFacingError {}
/** The token is forged, expired or signed out (erased): the device must sign again. */
export class ProfileSessionError extends ProfileError {}

const NONCE_TTL_S = 24 * 60 * 60;
const SESSION_TTL_S = PROFILE_SESSION_DAYS * 24 * 60 * 60;
/** Sessions one wallet may open per day, across every server instance. */
export const PROFILE_SESSIONS_PER_DAY = 20;
/** A device clock further ahead than this is rewritten to the server's clock. */
export const PROFILE_CLOCK_SKEW_MS = 5 * 60_000;
/** A shorter secret is treated as unset: an HMAC key that can be guessed opens every plan. */
const SECRET_MIN_LENGTH = 32;
const TOKEN_VERSION = "v2";
const WALLET = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{22}$/;

const nonceKey = (nonce: string) => `profn:${nonce}`;
const dailyKey = (wallet: string, now: Date) => `plunko:profsess:${wallet}:${now.toISOString().slice(0, 10)}`;


function setUp(env: ProfileEnv): void {
  secretOf(env);
  if (!dbReady(env)) throw new ProfileError("profileNotSetUp");
}

function secretOf(env: ProfileEnv): string {
  const secret = env.PROFILE_SESSION_SECRET?.trim();
  if (!secret || secret.length < SECRET_MIN_LENGTH) throw new ProfileError("profileNotSetUp");
  return secret;
}

function mac(secret: string, address: string, sid: string, exp: number): string {
  return createHmac("sha256", secret).update(`plunko-profile.${TOKEN_VERSION}\n${address}\n${sid}\n${exp}`).digest("base64url");
}

/** The token: version, wallet, session id, expiry (unix seconds) and the HMAC over the rest. */
export function signProfileToken(input: { address: string; sid: string; exp: number }, env: ProfileEnv): string {
  return `${TOKEN_VERSION}.${input.address}.${input.sid}.${input.exp}.${mac(secretOf(env), input.address, input.sid, input.exp)}`;
}

/** The token's wallet and session id when its HMAC holds and it has not expired; no database read. */
export function readProfileToken(token: string, deps: Pick<ProfileDeps, "env" | "now">): { address: string; sid: string } {
  const secret = secretOf(deps.env);
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== TOKEN_VERSION) throw new ProfileSessionError("profileSignAgain");
  const [, address, sid, expText, given] = parts;
  if (!WALLET.test(address) || !SESSION_ID.test(sid) || !/^\d{1,12}$/.test(expText)) throw new ProfileSessionError("profileSignAgain");
  const exp = Number(expText);
  const expected = Buffer.from(mac(secret, address, sid, exp));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new ProfileSessionError("profileSignAgain");
  if (exp * 1000 <= deps.now().getTime()) throw new ProfileSessionError("profileSignAgain");
  return { address, sid };
}

/**
 * The wallet a token opens. The HMAC is checked first, so a forged id never reaches the database;
 * then the session row must still exist (an erase deletes every row of the wallet).
 */
export async function verifyProfileToken(token: string, deps: ProfileDeps): Promise<string> {
  const { address, sid } = readProfileToken(token, deps);
  setUp(deps.env);
  const row = await db(deps, deps.sessions, (sessions) => sessions.findOne({ _id: sid, wallet: address }));
  if (!row || row.expireAt.getTime() <= deps.now().getTime()) throw new ProfileSessionError("profileSignAgain");
  return address;
}

export type ProfileSessionInput = { address: string; date: string; nonce: string; signature: string };

/** Checks the signed text and opens a 30-day session for that wallet. */
export async function openProfileSession(input: ProfileSessionInput, deps: ProfileDeps): Promise<{ token: string; expiresAt: number }> {
  // Refuse before anything is spent on a nonce when the server can't keep a plan anyway.
  setUp(deps.env);
  const now = deps.now();
  const date = new Date(input.date);
  if (Number.isNaN(date.getTime()) || Math.abs(now.getTime() - date.getTime()) > PROFILE_SIGNATURE_WINDOW_MS) {
    throw new ProfileError("profileSignatureOld");
  }
  try {
    const message = buildProfileSessionMessage({ address: input.address, date, nonce: input.nonce });
    verifyWalletSignature({ messageBytes: new TextEncoder().encode(message), signature: input.signature, address: input.address });
  } catch {
    // A text that can't be built (bad nonce) and a signature that doesn't verify read the same.
    throw new ProfileError("profileSignatureMismatch");
  }
  const fresh = (await kv(deps, ["SET", nonceKey(input.nonce), "1", "NX", "EX", NONCE_TTL_S])) === "OK";
  if (!fresh) throw new ProfileError("profileSignatureUsed");
  // Per wallet, across instances: the express limiter is per instance only.
  const key = dailyKey(input.address, now);
  const opened = Number(await kv(deps, ["INCR", key]));
  if (opened === 1) await kv(deps, ["EXPIRE", key, 2 * 24 * 60 * 60]);
  if (!Number.isFinite(opened) || opened > PROFILE_SESSIONS_PER_DAY) throw new ProfileError("profileDailyLimit");
  const sid = randomBytes(16).toString("base64url");
  const exp = Math.floor(now.getTime() / 1000) + SESSION_TTL_S;
  await db(deps, deps.sessions, (sessions) => sessions.insertOne({ _id: sid, wallet: input.address, createdAt: now, expireAt: new Date(exp * 1000) }));
  return { token: signProfileToken({ address: input.address, sid, exp }, deps.env), expiresAt: exp * 1000 };
}

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const word = (max: number) => z.string().max(max);
const amount = z.number().finite().nonnegative().max(1_000_000_000);
const count = (max: number) => z.number().int().nonnegative().max(max);

/**
 * The plan as the server accepts it: every field known, every string capped (the goal's name and
 * the draft are the saver's own text), no extra key. The phone reads it back through its own
 * checks (parseStoredState) as well, so this is the outer wall, not the only one.
 */
export const profileStateSchema = z
  .object({
    version: z.literal(3),
    onboarded: z.boolean(),
    goal: word(16).nullable(),
    goalName: word(40).nullable(),
    goalPicture: word(32).nullable(),
    currency: word(8),
    country: word(8).nullable(),
    language: word(8).nullable(),
    goalBy: month.nullable(),
    goalReachedFor: word(200).nullable(),
    target: amount.nullable(),
    profile: word(24).nullable(),
    pretendSaved: amount,
    practiceOption: word(24).nullable(),
    streak: count(100_000),
    freezeTokens: count(1_000),
    lastActiveDay: day.nullable(),
    xp: count(10_000_000),
    completedLessons: z.array(word(64)).max(200),
    badges: z.array(word(64)).max(100),
    jarTried: z.boolean(),
    seekerPromptSeen: z.boolean(),
    onboardingDraft: z
      .object({
        goal: word(16).nullable(),
        name: word(40),
        target: amount.nullable(),
        typed: word(16),
        typing: z.boolean(),
        currency: word(8),
        entry: word(8),
        when: word(16).nullable(),
        whenTyped: word(3),
      })
      .strict()
      .nullable(),
    moments: z.array(word(32)).max(32),
    depositMonths: z.array(month).max(240),
    firstDepositDay: day.nullable(),
    missedAck: month.nullable(),
    pots: z.array(z.string().regex(POT_ID)).max(POT_MAX_PER_WALLET),
  })
  .strict();

export type StoredProfileState = z.infer<typeof profileStateSchema>;
export type StoredProfile = { state: StoredProfileState; updatedAt: number };
export type PutResult = { accepted: true; updatedAt: number } | { accepted: false; state: StoredProfileState; updatedAt: number };

// The server's schema and the phone's synced fields are one list. A field added to KobbyState
// without a line here fails `tsc` (and tests/profile-sync.test.ts), instead of every push being
// refused in silence.
type Drift = Exclude<keyof SyncedProfile, keyof StoredProfileState> | Exclude<keyof StoredProfileState, keyof SyncedProfile>;
const noDrift: [Drift] extends [never] ? true : never = true;
void noDrift;

async function kv(deps: ProfileDeps, command: (string | number)[]): Promise<unknown> {
  try {
    return await kvCall(deps, command);
  } catch (error) {
    if (error instanceof KvError) throw new ProfileError("profileUnreachable");
    throw error;
  }
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000;
}

/** Runs one database step; any driver failure becomes the same plain refusal, never its text. */
async function db<C, T>(deps: ProfileDeps, collection: () => Promise<C>, run: (c: C) => Promise<T>): Promise<T> {
  let handle: C;
  try {
    handle = await collection();
  } catch (error) {
    if (error instanceof DbError && error.reason === "unset") throw new ProfileError("profileNotSetUp");
    throw new ProfileError("profileUnreachable");
  }
  try {
    return await run(handle);
  } catch (error) {
    if (isDuplicateKey(error)) throw error;
    // The name only: a driver message can carry the host, and never the state.
    console.warn(`[profile] store failed: ${error instanceof Error ? error.name : "unknown"}`);
    throw new ProfileError("profileUnreachable");
  }
}

async function readStored(deps: ProfileDeps, address: string): Promise<StoredProfile | null> {
  const doc = await db(deps, deps.profiles, (profiles) => profiles.findOne({ _id: address }));
  if (!doc) return null;
  const state = profileStateSchema.safeParse(doc.state);
  if (!state.success || typeof doc.updatedAt !== "number") return null;
  return { state: state.data, updatedAt: doc.updatedAt };
}

export async function getProfile(input: { token: string }, deps: ProfileDeps): Promise<StoredProfile | null> {
  return readStored(deps, await verifyProfileToken(input.token, deps));
}

/**
 * Saves the plan unless the server holds a newer one; then the newer one comes back, so the phone
 * can take it. The size cap is on the JSON as stored. A device clock more than 5 minutes ahead of
 * the server is rewritten to the server's time, so a phone set to next year can't win every merge;
 * the answer carries the time kept, and the phone takes it.
 *
 * One conditional write: the filter matches only a document that is not newer, so when a newer
 * one exists the upsert tries to insert a second document with the same _id and the unique index
 * refuses it (E11000). That refusal is the "newer copy wins" answer, even for two devices saving
 * in the same instant.
 */
export async function putProfile(input: { token: string; state: unknown; updatedAt: number }, deps: ProfileDeps): Promise<PutResult> {
  const address = await verifyProfileToken(input.token, deps);
  const parsed = profileStateSchema.safeParse(input.state);
  if (!parsed.success || !Number.isSafeInteger(input.updatedAt) || input.updatedAt < 0) {
    throw new ProfileError("profileUnreadable");
  }
  const now = deps.now();
  const updatedAt = input.updatedAt > now.getTime() + PROFILE_CLOCK_SKEW_MS ? now.getTime() : input.updatedAt;
  const record = JSON.stringify({ state: parsed.data, updatedAt });
  if (new TextEncoder().encode(record).length > PROFILE_MAX_BYTES) throw new ProfileError("profileTooBig");
  try {
    await db(deps, deps.profiles, (profiles) =>
      profiles.updateOne(
        { _id: address, updatedAt: { $lte: updatedAt } },
        { $set: { state: parsed.data, updatedAt, serverUpdatedAt: now }, $setOnInsert: { createdAt: now } },
        { upsert: true },
      ),
    );
    return { accepted: true, updatedAt };
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
  const current = await readStored(deps, address);
  if (!current) throw new ProfileError("profileUnreachable");
  return { accepted: false, state: current.state, updatedAt: current.updatedAt };
}

/**
 * "Erase my data and start again": the server copy goes, and every session of the wallet with it,
 * so another device's token stops saving the plan back. Signing in there again is a new choice.
 */
export async function deleteProfile(input: { token: string }, deps: ProfileDeps): Promise<{ deleted: boolean }> {
  const address = await verifyProfileToken(input.token, deps);
  const result = await db(deps, deps.profiles, (profiles) => profiles.deleteOne({ _id: address }));
  await db(deps, deps.sessions, (sessions) => sessions.deleteMany({ wallet: address }));
  return { deleted: result.deletedCount > 0 };
}

export function profileDeps(): ProfileDeps {
  const env = process.env as ProfileEnv;
  return {
    ...defaultKvDeps(),
    env,
    now: () => new Date(),
    profiles: () => profilesCollection(env),
    sessions: () => profileSessionsCollection(env),
  };
}
