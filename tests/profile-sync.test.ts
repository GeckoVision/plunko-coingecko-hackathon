import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";
import { describe, expect, it, vi } from "vitest";

import { INITIAL_STATE, parseStoredState, type KobbyState } from "../lib/state/kobby-state";
import { SYNCED_FIELDS, mergeProfile, stampCommit, syncedView } from "../lib/state/profile-merge";
import {
  PROFILE_TOKEN_KEY,
  createPusher,
  isSignedOutError,
  loadProfileToken,
  markProfileSignedOut,
  openProfileToken,
  pushProfile,
  saveProfileToken,
  wasProfileSignedOut,
  type ProfileApi,
} from "../lib/state/profile-sync";
import { SECURE_KEYS, deleteEverything } from "../lib/state/reset";
import { SESSION_STORAGE_KEY, gateRedirect, makeSession, type SessionStorage } from "../lib/state/session";
import type { ProfileSessionsCollection, ProfilesCollection } from "../server/services/db";
import type { KvFetch } from "../server/services/kv";
import {
  PROFILE_SESSIONS_PER_DAY,
  ProfileError,
  ProfileSessionError,
  deleteProfile,
  getProfile,
  openProfileSession,
  profileStateSchema,
  putProfile,
  readProfileToken,
  signProfileToken,
  type ProfileDeps,
} from "../server/services/profile";
import { PROFILE_MAX_BYTES, buildProfileSessionMessage } from "../shared/profile-sync";

const b58 = getBase58Decoder();
const NOW = new Date("2026-12-12T12:00:00.000Z");
const SECRET = "s3cret-profile-session-key-0123456789abcdef";

function keypair(seed: number) {
  const secret = new Uint8Array(32).fill(seed);
  return { secret, address: b58.decode(ed25519.getPublicKey(secret)) };
}
const ALICE = keypair(3);
const BOB = keypair(4);

/** A saver who finished onboarding on their phone: the plan the bug lost on the web. */
function onboardedPlan(overrides: Partial<KobbyState> = {}): KobbyState {
  return {
    ...INITIAL_STATE,
    onboarded: true,
    goal: "trip",
    goalName: "Lisbon",
    goalPicture: "plane",
    currency: "USD",
    country: "BR",
    language: "pt-BR",
    goalBy: "2027-10",
    target: 3000,
    profile: "balanced",
    completedLessons: ["what-is-usdc"],
    streak: 3,
    updatedAt: Date.parse("2026-12-10T10:00:00Z"),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------
// The bug, at the store level: a new device with the same wallet started onboarding again.
// ---------------------------------------------------------------------------------------------
describe("profile merge: the plan follows the wallet", () => {
  it("new device, same wallet: adopts the saved plan, so the gate no longer sends the saver to onboarding", () => {
    const phone = onboardedPlan();
    const remote = { state: syncedView(phone), updatedAt: phone.updatedAt as number };
    const freshBrowser: KobbyState = { ...INITIAL_STATE, lastOpenDay: "2026-12-12" };
    const session = makeSession("google", ALICE.address, NOW.getTime());

    // Before: what a fresh browser did on its own (the founder's report).
    expect(gateRedirect({ session, onboarded: freshBrowser.onboarded, first: "login", pathname: "/login", now: NOW.getTime() })).toEqual({ pathname: "/onboarding" });

    const merged = mergeProfile(freshBrowser, remote, ALICE.address, NOW.getTime());
    expect(merged.adopted).toBe(true);
    expect(merged.push).toBe(false);
    expect(merged.next.onboarded).toBe(true);
    expect(merged.next.goalName).toBe("Lisbon");
    expect(merged.next.target).toBe(3000);
    expect(merged.next.language).toBe("pt-BR");
    expect(merged.next.updatedAt).toBe(remote.updatedAt);
    expect(merged.next.syncedFor).toBe(ALICE.address);
    // This device's own "welcome back" day is kept.
    expect(merged.next.lastOpenDay).toBe("2026-12-12");
    expect(gateRedirect({ session, onboarded: merged.next.onboarded, first: "login", pathname: "/login", now: NOW.getTime() })).toEqual({ pathname: "/" });
  });

  it("adopts even when the new device has a newer half-done onboarding", () => {
    const remote = { state: syncedView(onboardedPlan()), updatedAt: 1 };
    const halfway: KobbyState = { ...INITIAL_STATE, updatedAt: NOW.getTime(), goal: "phone" };
    expect(mergeProfile(halfway, remote, ALICE.address, NOW.getTime()).next.goalName).toBe("Lisbon");
  });

  it("keeps this device's receipts and last reading when it adopts", () => {
    const receipt = { kind: "deposit" as const, part: "steady" as const, usd: 5, at: "2026-12-11T10:00:00.000Z", signature: "5".repeat(88) };
    const local: KobbyState = { ...INITIAL_STATE, receipts: [receipt] };
    const merged = mergeProfile(local, { state: syncedView(onboardedPlan()), updatedAt: 5 }, ALICE.address, NOW.getTime());
    expect(merged.next.receipts).toEqual([receipt]);
  });

  it("both have a plan: the newer updatedAt wins, either way; a tie changes nothing", () => {
    const older = onboardedPlan({ goalName: "Old", updatedAt: 100 });
    const newer = onboardedPlan({ goalName: "New", updatedAt: 200 });
    const pulled = mergeProfile(older, { state: syncedView(newer), updatedAt: 200 }, ALICE.address, NOW.getTime());
    expect(pulled).toMatchObject({ adopted: true, push: false });
    expect(pulled.next.goalName).toBe("New");
    const pushed = mergeProfile(newer, { state: syncedView(older), updatedAt: 100 }, ALICE.address, NOW.getTime());
    expect(pushed).toMatchObject({ adopted: false, push: true });
    expect(pushed.next.goalName).toBe("New");
    const tie = mergeProfile({ ...newer, syncedFor: ALICE.address }, { state: syncedView(newer), updatedAt: 200 }, ALICE.address, NOW.getTime());
    expect(tie).toMatchObject({ adopted: false, push: false });
  });

  it("only the phone has a plan: push it (a record from before sync gets a timestamp)", () => {
    const local = onboardedPlan({ updatedAt: null });
    const merged = mergeProfile(local, null, ALICE.address, NOW.getTime());
    expect(merged.push).toBe(true);
    expect(merged.next.updatedAt).toBe(NOW.getTime());
    expect(mergeProfile(INITIAL_STATE, null, ALICE.address, NOW.getTime())).toMatchObject({ push: false, adopted: false });
  });

  it("a record matched with another wallet is never pushed to this one (a shared phone)", () => {
    const bobs = onboardedPlan({ goalName: "Bob's car", syncedFor: BOB.address, updatedAt: NOW.getTime() });
    const none = mergeProfile(bobs, null, ALICE.address, NOW.getTime());
    expect(none.push).toBe(false);
    expect(none.next.onboarded).toBe(false);
    expect(none.next.goalName).toBeNull();
    const alices = mergeProfile(bobs, { state: syncedView(onboardedPlan()), updatedAt: 1 }, ALICE.address, NOW.getTime());
    expect(alices).toMatchObject({ push: false, adopted: true });
    expect(alices.next.goalName).toBe("Lisbon");
  });

  it("a server copy that can't be read counts as none", () => {
    const merged = mergeProfile(onboardedPlan(), { state: "not an object", updatedAt: 9e15 }, ALICE.address, NOW.getTime());
    expect(merged).toMatchObject({ push: true, adopted: false });
  });

  it("stamps updatedAt only when a field that follows the wallet changes, and never backwards", () => {
    const prev = onboardedPlan({ updatedAt: 1_000 });
    const reading = { ...prev, lastOpenDay: "2026-12-12" };
    expect(stampCommit(prev, reading, 5_000).updatedAt).toBe(1_000);
    expect(stampCommit(prev, { ...prev, goalName: "Porto" }, 5_000).updatedAt).toBe(5_000);
    expect(stampCommit(prev, { ...prev, goalName: "Porto" }, 10).updatedAt).toBe(1_001);
  });

  it("keeps receipts, the last reading and the sync's bookkeeping off the server", () => {
    for (const key of ["receipts", "lastReading", "lastOpenDay", "updatedAt", "syncedFor"]) expect(SYNCED_FIELDS).not.toContain(key);
    expect(SYNCED_FIELDS).toContain("goalName");
  });

  it("an old record reads updatedAt and syncedFor as null", () => {
    const { state } = parseStoredState(JSON.stringify({ ...INITIAL_STATE, updatedAt: undefined, syncedFor: undefined }));
    expect(state.updatedAt).toBeNull();
    expect(state.syncedFor).toBeNull();
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, updatedAt: -4, syncedFor: "x" })).state).toMatchObject({ updatedAt: null, syncedFor: null });
  });
});

// ---------------------------------------------------------------------------------------------
// The server: session, token, put/get/delete. Upstash and Mongo are light in-memory fakes.
// ---------------------------------------------------------------------------------------------
function fakeKv() {
  const strings = new Map<string, string>();
  const fetch: KvFetch = async (_url, init) => {
    const [op, key, ...rest] = JSON.parse(init.body) as string[];
    let result: unknown = null;
    if (op === "SET") {
      if (rest.includes("NX") && strings.has(key)) result = null;
      else {
        strings.set(key, rest[0]);
        result = "OK";
      }
    } else if (op === "INCR") {
      const next = Number(strings.get(key) ?? 0) + 1;
      strings.set(key, String(next));
      result = next;
    } else if (op === "EXPIRE") result = 1;
    else throw new Error(`fake kv: ${op}`);
    return { status: 200, text: async () => JSON.stringify({ result }) };
  };
  return { fetch, strings };
}

type Doc = Record<string, unknown> & { _id: string };

/** The three profile calls over a Map, with the unique _id refusal (E11000) Mongo gives an upsert. */
function fakeProfiles() {
  const docs = new Map<string, Doc>();
  const collection = {
    async findOne(filter: { _id: string }) {
      return docs.get(filter._id) ?? null;
    },
    async updateOne(filter: { _id: string; updatedAt: { $lte: number } }, update: { $set: Doc; $setOnInsert: Doc }, options: { upsert?: boolean }) {
      const doc = docs.get(filter._id);
      if (doc && (doc.updatedAt as number) <= filter.updatedAt.$lte) {
        docs.set(filter._id, { ...doc, ...update.$set });
        return { matchedCount: 1 };
      }
      if (doc && options.upsert) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      if (!doc && options.upsert) docs.set(filter._id, { ...update.$setOnInsert, ...update.$set, _id: filter._id });
      return { matchedCount: 0 };
    },
    async deleteOne(filter: { _id: string }) {
      return { deletedCount: docs.delete(filter._id) ? 1 : 0 };
    },
  };
  return { docs, collection: collection as unknown as ProfilesCollection };
}

function fakeSessions() {
  const rows = new Map<string, { _id: string; wallet: string; createdAt: Date; expireAt: Date }>();
  const collection = {
    async findOne(filter: { _id: string; wallet: string }) {
      const row = rows.get(filter._id);
      return row && row.wallet === filter.wallet ? row : null;
    },
    async insertOne(row: { _id: string; wallet: string; createdAt: Date; expireAt: Date }) {
      rows.set(row._id, row);
      return { insertedId: row._id };
    },
    async deleteMany(filter: { wallet: string }) {
      let deletedCount = 0;
      for (const [id, row] of rows) if (row.wallet === filter.wallet && rows.delete(id)) deletedCount += 1;
      return { deletedCount };
    },
  };
  return { rows, collection: collection as unknown as ProfileSessionsCollection };
}

function deps(over: Partial<ProfileDeps["env"]> = {}, clock: { now: Date } = { now: NOW }) {
  const kv = fakeKv();
  const profiles = fakeProfiles();
  const sessions = fakeSessions();
  const value: ProfileDeps = {
    env: { KV_REST_API_URL: "https://kv.example.com", KV_REST_API_TOKEN: "kv-token", PROFILE_SESSION_SECRET: SECRET, PLUNKO_MONGODB_URI: "mongodb+srv://u:p@cluster.example.net/plunko", ...over },
    fetch: kv.fetch,
    now: () => clock.now,
    profiles: async () => profiles.collection,
    sessions: async () => sessions.collection,
  };
  return { deps: value, kv, profiles, sessions, clock };
}

let nonceCounter = 0;
function signed(key = ALICE, date = NOW, nonce = `nonce${String(++nonceCounter).padStart(8, "0")}`) {
  const message = buildProfileSessionMessage({ address: key.address, date, nonce });
  const signature = b58.decode(ed25519.sign(new TextEncoder().encode(message), key.secret));
  return { address: key.address, date: date.toISOString(), nonce, signature };
}

async function tokenFor(d: ProfileDeps, key = ALICE) {
  return (await openProfileSession(signed(key), d)).token;
}

describe("profile server: opening a session", () => {
  it("opens a 30-day session for a good signature", async () => {
    const { deps: d, sessions } = deps();
    const opened = await openProfileSession(signed(), d);
    expect(opened.expiresAt).toBe(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
    expect(readProfileToken(opened.token, d).address).toBe(ALICE.address);
    expect([...sessions.rows.values()]).toEqual([expect.objectContaining({ wallet: ALICE.address })]);
  });

  it("refuses a signature from another wallet", async () => {
    const { deps: d } = deps();
    const forged = { ...signed(BOB), address: ALICE.address };
    await expect(openProfileSession(forged, d)).rejects.toThrow("The signature doesn't match this wallet. Sign again.");
  });

  it("refuses a nonce used twice", async () => {
    const { deps: d } = deps();
    const once = signed();
    await openProfileSession(once, d);
    await expect(openProfileSession(once, d)).rejects.toThrow("That signature was already used. Sign again.");
  });

  it("refuses a text dated more than 10 minutes away, either way", async () => {
    const { deps: d } = deps();
    await expect(openProfileSession(signed(ALICE, new Date(NOW.getTime() - 11 * 60_000)), d)).rejects.toThrow(/too old/);
    await expect(openProfileSession(signed(ALICE, new Date(NOW.getTime() + 11 * 60_000)), d)).rejects.toThrow(/too old/);
  });

  it("fails closed, before spending a nonce, when the secret or the database is not set", async () => {
    for (const env of [{ PROFILE_SESSION_SECRET: undefined }, { PROFILE_SESSION_SECRET: "short" }, { PLUNKO_MONGODB_URI: undefined }, { PLUNKO_MONGODB_URI: "https://not-mongo" }]) {
      const { deps: d, kv } = deps(env);
      const error = await openProfileSession(signed(), d).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProfileError);
      expect((error as Error).message).toBe("Saving your plan across devices isn't switched on yet. Your plan is still on this device.");
      expect(kv.strings.size).toBe(0);
    }
  });

  it("caps sessions per wallet per day across instances", async () => {
    const { deps: d } = deps();
    for (let i = 0; i < PROFILE_SESSIONS_PER_DAY; i += 1) await openProfileSession(signed(), d);
    await expect(openProfileSession(signed(), d)).rejects.toThrow(/Too many sign-ins/);
    await expect(openProfileSession(signed(BOB), d)).resolves.toBeTruthy();
  });
});

describe("profile server: the token", () => {
  it("refuses a forged, altered or expired token as signed out", async () => {
    const { deps: d, clock } = deps();
    const token = await tokenFor(d);
    const [v, address, sid, exp, mac] = token.split(".");
    const other = signProfileToken({ address, sid, exp: Number(exp) }, { ...d.env, PROFILE_SESSION_SECRET: "another-secret-another-secret-0123456789" });
    for (const bad of [other, [v, BOB.address, sid, exp, mac].join("."), [v, address, sid, String(Number(exp) + 999), mac].join("."), "v2.x.y.z", `${token}x`]) {
      await expect(getProfile({ token: bad }, d)).rejects.toBeInstanceOf(ProfileSessionError);
    }
    clock.now = new Date(NOW.getTime() + 31 * 24 * 60 * 60 * 1000);
    await expect(getProfile({ token }, d)).rejects.toBeInstanceOf(ProfileSessionError);
  });

  it("refuses a well-signed token whose session row is gone", async () => {
    const { deps: d, sessions } = deps();
    const token = await tokenFor(d);
    sessions.rows.clear();
    await expect(getProfile({ token }, d)).rejects.toBeInstanceOf(ProfileSessionError);
  });

  it("never puts the secret, the token or the database password in an error", async () => {
    const { deps: d } = deps();
    const token = await tokenFor(d);
    const errors = await Promise.all([
      getProfile({ token: `${token}x` }, d).catch((e: unknown) => e),
      putProfile({ token, state: { nope: 1 }, updatedAt: 1 }, d).catch((e: unknown) => e),
      getProfile({ token }, { ...d, profiles: async () => Promise.reject(new Error("connect mongodb+srv://u:p@cluster.example.net failed")) }).catch((e: unknown) => e),
    ]);
    for (const error of errors) {
      const text = String((error as Error).message);
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(token);
      expect(text).not.toContain("u:p@");
    }
  });
});

describe("profile server: put, get, delete", () => {
  const state = () => syncedView(onboardedPlan());

  it("saves and reads back the plan, with the server's own times", async () => {
    const { deps: d, profiles } = deps();
    const token = await tokenFor(d);
    expect(await getProfile({ token }, d)).toBeNull();
    expect(await putProfile({ token, state: state(), updatedAt: 100 }, d)).toEqual({ accepted: true, updatedAt: 100 });
    expect(await getProfile({ token }, d)).toEqual({ state: state(), updatedAt: 100 });
    expect(profiles.docs.get(ALICE.address)).toMatchObject({ createdAt: NOW, serverUpdatedAt: NOW });
  });

  it("refuses an older plan and hands back the stored one", async () => {
    const { deps: d } = deps();
    const token = await tokenFor(d);
    await putProfile({ token, state: { ...state(), goalName: "New" }, updatedAt: 200 }, d);
    const answer = await putProfile({ token, state: { ...state(), goalName: "Old" }, updatedAt: 100 }, d);
    expect(answer).toMatchObject({ accepted: false, updatedAt: 200 });
    expect(answer.accepted === false && answer.state.goalName).toBe("New");
  });

  it("rewrites a device clock more than 5 minutes ahead to the server's time", async () => {
    const { deps: d } = deps();
    const token = await tokenFor(d);
    const nextYear = NOW.getTime() + 365 * 24 * 60 * 60 * 1000;
    expect(await putProfile({ token, state: state(), updatedAt: nextYear }, d)).toEqual({ accepted: true, updatedAt: NOW.getTime() });
    const slightlyAhead = NOW.getTime() + 60_000;
    expect(await putProfile({ token, state: state(), updatedAt: slightlyAhead }, d)).toEqual({ accepted: true, updatedAt: slightlyAhead });
  });

  it("refuses unknown fields, long strings and an oversized plan", async () => {
    const { deps: d } = deps();
    const token = await tokenFor(d);
    await expect(putProfile({ token, state: { ...state(), secretNote: "x" }, updatedAt: 1 }, d)).rejects.toThrow(/couldn't read that plan/);
    await expect(putProfile({ token, state: { ...state(), goalName: "x".repeat(41) }, updatedAt: 1 }, d)).rejects.toThrow(/couldn't read that plan/);
    await expect(putProfile({ token, state: { ...state(), receipts: [] }, updatedAt: 1 }, d)).rejects.toThrow(/couldn't read that plan/);
    const big = { ...state(), completedLessons: Array.from({ length: 200 }, (_, i) => `${"l".repeat(60)}${String(i).padStart(4, "0")}`) };
    expect(JSON.stringify(big).length).toBeGreaterThan(PROFILE_MAX_BYTES);
    await expect(putProfile({ token, state: big, updatedAt: 1 }, d)).rejects.toThrow("That plan is too big to save.");
  });

  it("erase deletes the plan and signs every device out, so another device can't save it back", async () => {
    const { deps: d } = deps();
    const phone = await tokenFor(d);
    const web = await tokenFor(d);
    const bob = await tokenFor(d, BOB);
    await putProfile({ token: phone, state: state(), updatedAt: 100 }, d);
    expect(await deleteProfile({ token: phone }, d)).toEqual({ deleted: true });
    await expect(putProfile({ token: web, state: state(), updatedAt: 999 }, d)).rejects.toBeInstanceOf(ProfileSessionError);
    await expect(getProfile({ token: phone }, d)).rejects.toBeInstanceOf(ProfileSessionError);
    // Another wallet's session is untouched.
    expect(await getProfile({ token: bob }, d)).toBeNull();
    // Signing in again is a new session, and the plan is gone.
    expect(await getProfile({ token: await tokenFor(d) }, d)).toBeNull();
  });

  it("one wallet's token never reads another wallet's plan", async () => {
    const { deps: d } = deps();
    await putProfile({ token: await tokenFor(d), state: state(), updatedAt: 1 }, d);
    expect(await getProfile({ token: await tokenFor(d, BOB) }, d)).toBeNull();
  });

  it("the server's schema and the phone's synced fields are the same list", () => {
    expect(Object.keys(profileStateSchema.shape).sort()).toEqual([...SYNCED_FIELDS].sort());
    expect(profileStateSchema.safeParse(syncedView(INITIAL_STATE)).success).toBe(true);
    expect(profileStateSchema.safeParse(syncedView(onboardedPlan())).success).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// The phone's half: the token, a save, the retries, and "Delete my data".
// ---------------------------------------------------------------------------------------------
function memoryStorage(): SessionStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => void map.set(key, value),
    removeItem: async (key) => void map.delete(key),
  };
}

/** The four calls straight into the server service, over the same fakes. */
function apiOver(d: ProfileDeps): ProfileApi {
  return {
    session: (input) => openProfileSession(input, d),
    get: (token) => getProfile({ token }, d),
    put: (token, state, updatedAt) => putProfile({ token, state, updatedAt }, d),
    remove: (token) => deleteProfile({ token }, d),
  };
}

describe("profile sync on the phone", () => {
  it("signs once, keeps the token for its wallet, and drops one for another wallet", async () => {
    const { deps: d } = deps();
    const storage = memoryStorage();
    const sign = async (build: (address: string) => string) => ({ address: ALICE.address, signature: b58.decode(ed25519.sign(new TextEncoder().encode(build(ALICE.address)), ALICE.secret)) });
    const opened = await openProfileToken({ storage, api: apiOver(d), sign, nonce: "abcdef0123456789", now: () => NOW });
    expect(await loadProfileToken(storage, ALICE.address, NOW.getTime())).toBe(opened.token);
    expect(await loadProfileToken(storage, BOB.address, NOW.getTime())).toBeNull();
    expect(storage.map.has(PROFILE_TOKEN_KEY)).toBe(false);
  });

  it("an expired stored token reads as none", async () => {
    const storage = memoryStorage();
    await saveProfileToken(storage, { address: ALICE.address, token: "t".repeat(30), expiresAt: NOW.getTime() - 1 });
    expect(await loadProfileToken(storage, ALICE.address, NOW.getTime())).toBeNull();
  });

  it("remembers a server sign-out for that wallet, so the Plunko account doesn't sign again on its own", async () => {
    const storage = memoryStorage();
    await markProfileSignedOut(storage, ALICE.address);
    expect(await wasProfileSignedOut(storage, ALICE.address)).toBe(true);
    expect(await loadProfileToken(storage, ALICE.address, NOW.getTime())).toBeNull();
    expect(await wasProfileSignedOut(storage, ALICE.address)).toBe(true);
    expect(await wasProfileSignedOut(storage, BOB.address)).toBe(false);
    expect(isSignedOutError({ data: { code: "UNAUTHORIZED" } })).toBe(true);
    expect(isSignedOutError({ data: { code: "BAD_REQUEST" } })).toBe(false);
  });

  it("a save the server rewrote keeps the server's time; a refused save takes the newer plan", async () => {
    const { deps: d } = deps();
    const token = await tokenFor(d);
    const api = apiOver(d);
    const ahead = onboardedPlan({ updatedAt: NOW.getTime() + 365 * 24 * 60 * 60 * 1000 });
    expect((await pushProfile(api, token, ahead, ALICE.address, NOW.getTime())).updatedAt).toBe(NOW.getTime());
    const stale = onboardedPlan({ goalName: "Stale", updatedAt: 5 });
    const after = await pushProfile(api, token, stale, ALICE.address, NOW.getTime());
    expect(after.goalName).toBe("Lisbon");
    expect(after.updatedAt).toBe(NOW.getTime());
  });

  it("debounces saves and retries a failed one quietly", async () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
      const pusher = createPusher(run);
      pusher.schedule();
      pusher.schedule();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(run).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(200_000);
      expect(run).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Delete my data erases the server copy first and clears the token from the secure store too", async () => {
    const order: string[] = [];
    const secure = memoryStorage();
    secure.map.set(PROFILE_TOKEN_KEY, "{}");
    secure.map.set(SESSION_STORAGE_KEY, "{}");
    const { removed } = await deleteEverything({
      storage: { getAllKeys: async () => [], multiRemove: async () => void order.push("storage") },
      sessionStorage: secure,
      eraseServerProfile: () => void order.push("erase"),
      signOut: () => void order.push("signOut"),
      disconnect: () => void order.push("disconnect"),
      clearCache: () => {},
    });
    expect(order[0]).toBe("erase");
    expect(removed).toContain(PROFILE_TOKEN_KEY);
    expect(SECURE_KEYS).toContain(PROFILE_TOKEN_KEY);
    expect(secure.map.size).toBe(0);
  });
});
