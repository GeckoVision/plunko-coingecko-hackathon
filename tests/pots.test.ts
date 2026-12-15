import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { INITIAL_STATE, parseStoredState, withPot, withoutPot } from "../lib/state/kobby-state";
import { isOnboardingExempt } from "../lib/navigation";
import type { KvFetch } from "../server/services/kv";
import { createPot, joinPot, leavePot, potsReady, readPot, type PotsDeps } from "../server/services/pots";
import {
  POT_COPY,
  POT_MAX_MEMBERS,
  PotError,
  buildJoinMessage,
  buildLeaveMessage,
  potIdFrom,
  potIdFromText,
  potInviteText,
  potTotals,
} from "../shared/pots";

const b58 = getBase58Decoder();
const root = join(__dirname, "..");

function keypair(seed: number) {
  const secret = new Uint8Array(32).fill(seed);
  const pub = ed25519.getPublicKey(secret);
  return { secret, address: b58.decode(pub) };
}

const POT_ID = potIdFrom(new Uint8Array(16).fill(7));
const NOW = new Date("2026-12-10T12:00:00.000Z");
const TERMS = { id: POT_ID, name: "Family trip", targetUsd: 1000, byMonth: "2027-06" };

/** An in-memory Upstash: the handful of commands the pots use, over the same REST shape. */
function fakeKv() {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const sets = new Map<string, Set<string>>();
  const calls: string[][] = [];
  const run = (cmd: string[]): unknown => {
    const [op, key, ...rest] = cmd;
    switch (op) {
      case "SET": {
        if (rest.includes("NX") && strings.has(key)) return null;
        strings.set(key, rest[0]);
        return "OK";
      }
      case "GET":
        return strings.get(key) ?? null;
      case "DEL":
        for (const k of [key, ...rest]) {
          strings.delete(k);
          hashes.delete(k);
        }
        return 1;
      case "HSET":
        (hashes.get(key) ?? hashes.set(key, new Map()).get(key)!).set(rest[0], rest[1]);
        return 1;
      case "HEXISTS":
        return hashes.get(key)?.has(rest[0]) ? 1 : 0;
      case "HLEN":
        return hashes.get(key)?.size ?? 0;
      case "HDEL":
        return hashes.get(key)?.delete(rest[0]) ? 1 : 0;
      case "HGETALL":
        return [...(hashes.get(key) ?? new Map()).entries()].flat();
      case "SADD":
        (sets.get(key) ?? sets.set(key, new Set()).get(key)!).add(rest[0]);
        return 1;
      case "SREM":
        return sets.get(key)?.delete(rest[0]) ? 1 : 0;
      case "SCARD":
        return sets.get(key)?.size ?? 0;
      default:
        throw new Error(`fake kv: ${op}`);
    }
  };
  const fetch: KvFetch = async (_url, init) => {
    const cmd = JSON.parse(init.body) as string[];
    calls.push(cmd);
    return { status: 200, text: async () => JSON.stringify({ result: run(cmd) }) };
  };
  return { fetch, calls, strings, hashes };
}

function deps(kv = fakeKv(), saved: Record<string, number | null> = {}): PotsDeps & { kv: ReturnType<typeof fakeKv> } {
  return {
    kv,
    env: { KV_REST_API_URL: "https://kv.example.com", KV_REST_API_TOKEN: "secret-token-123" },
    fetch: kv.fetch,
    now: () => NOW,
    savedUsd: async (wallet) => (wallet in saved ? saved[wallet] : 10),
  };
}

let nonceCounter = 0;
function signedJoin(seed: number, memberName: string, terms = TERMS, date = NOW) {
  const key = keypair(seed);
  const nonce = `nonce${String(++nonceCounter).padStart(8, "0")}`;
  const message = buildJoinMessage({ pot: terms, memberName, address: key.address, date, nonce });
  const signature = b58.decode(ed25519.sign(new TextEncoder().encode(message), key.secret));
  return { pot: terms, memberName, address: key.address, date: date.toISOString(), nonce, signature };
}

function signedLeave(seed: number, potId = POT_ID) {
  const key = keypair(seed);
  const nonce = `leave${String(++nonceCounter).padStart(8, "0")}`;
  const message = buildLeaveMessage({ potId, address: key.address, date: NOW, nonce });
  return { potId, address: key.address, date: NOW.toISOString(), nonce, signature: b58.decode(ed25519.sign(new TextEncoder().encode(message), key.secret)) };
}

describe("the signed texts", () => {
  it("say what the others will see and that the money stays in the member's wallet", () => {
    const text = buildJoinMessage({ pot: TERMS, memberName: "Ana", address: keypair(1).address, date: NOW, nonce: "abcdef0123456789" });
    expect(text.split("\n")[0]).toBe("Plunko AI shared pot");
    expect(text).toContain('I join "Family trip": 1,000 USD by June 2027.');
    expect(text).toContain("will see my name and what this wallet holds");
    expect(text).toContain("My money stays in my own wallet.");
    expect(text).toContain(`Pot: ${POT_ID}`);
  });

  it("cannot be stretched by a name: line breaks and quotes are flattened", () => {
    const text = buildJoinMessage({ pot: { ...TERMS, name: 'Trip"\nWallet: x' }, memberName: "Ana\nPot: other", address: keypair(1).address, date: NOW, nonce: "abcdef0123456789" });
    expect(text.split("\n").filter((l) => l.startsWith("Pot: "))).toHaveLength(1);
    expect(text.split("\n").filter((l) => l.startsWith("Wallet: "))).toHaveLength(1);
  });

  it("refuse terms a pot can't have", () => {
    expect(() => buildJoinMessage({ pot: { ...TERMS, targetUsd: 5 }, memberName: "Ana", address: "x", date: NOW, nonce: "abcdef0123456789" })).toThrow(PotError);
    expect(() => buildJoinMessage({ pot: { ...TERMS, id: "short" }, memberName: "Ana", address: "x", date: NOW, nonce: "abcdef0123456789" })).toThrow(PotError);
    expect(() => buildJoinMessage({ pot: TERMS, memberName: "  ", address: "x", date: NOW, nonce: "abcdef0123456789" })).toThrow(PotError);
  });
});

describe("a shared pot on the server", () => {
  it("is started by the creator's signature and read back with short wallets only", async () => {
    const d = deps();
    await createPot(signedJoin(1, "Ana"), d);
    const view = await readPot({ id: POT_ID, viewer: keypair(1).address }, d);
    expect(view?.name).toBe("Family trip");
    expect(view?.members).toHaveLength(1);
    expect(view?.members[0]).toMatchObject({ name: "Ana", creator: true, you: true, savedUsd: 10 });
    expect(view?.members[0].wallet).toMatch(/^.{4}….{4}$|^.{4}\.\.\..{4}$/);
    expect(JSON.stringify(view)).not.toContain(keypair(1).address);
  });

  it("adds a member who signed the same terms, and sums what each wallet holds", async () => {
    const d = deps(fakeKv(), { [keypair(1).address]: 120, [keypair(2).address]: 80.5 });
    await createPot(signedJoin(1, "Ana"), d);
    await joinPot(signedJoin(2, "Leo"), d);
    const view = await readPot({ id: POT_ID }, d);
    expect(view?.members.map((m) => m.name)).toEqual(["Ana", "Leo"]);
    expect(view?.totalUsd).toBe(200.5);
    expect(view?.progress).toBeCloseTo(0.2005);
  });

  it("refuses a join whose signed terms differ from the pot's", async () => {
    const d = deps();
    await createPot(signedJoin(1, "Ana"), d);
    await expect(joinPot(signedJoin(2, "Leo", { ...TERMS, targetUsd: 5000 }), d)).rejects.toThrow(/not what you signed/);
  });

  it("refuses a signature from another wallet, an old signature, and a reused one", async () => {
    const d = deps();
    const forged = { ...signedJoin(1, "Ana"), address: keypair(9).address };
    await expect(createPot(forged, d)).rejects.toThrow(/doesn't match/);
    await expect(createPot(signedJoin(1, "Ana", TERMS, new Date(NOW.getTime() - 11 * 60_000)), d)).rejects.toThrow(/too old/);
    const once = signedJoin(1, "Ana");
    await createPot(once, d);
    await expect(joinPot(once, d)).rejects.toThrow(/already used/);
  });

  it("refuses a pot code that is already taken and a join to a pot that doesn't exist", async () => {
    const d = deps();
    await createPot(signedJoin(1, "Ana"), d);
    await expect(createPot(signedJoin(2, "Leo"), d)).rejects.toThrow(/taken/);
    await expect(joinPot(signedJoin(3, "Bia", { ...TERMS, id: potIdFrom(new Uint8Array(16).fill(9)) }), d)).rejects.toThrow(/No pot/);
  });

  it(`stops at ${POT_MAX_MEMBERS} members`, async () => {
    const d = deps();
    await createPot(signedJoin(1, "M1"), d);
    for (let i = 2; i <= POT_MAX_MEMBERS; i += 1) await joinPot(signedJoin(i, `M${i}`), d);
    await expect(joinPot(signedJoin(50, "Late"), d)).rejects.toThrow(/full/);
    expect((await readPot({ id: POT_ID }, d))?.members).toHaveLength(POT_MAX_MEMBERS);
  });

  it("lets a member leave, and deletes the pot when the last one leaves", async () => {
    const d = deps();
    await createPot(signedJoin(1, "Ana"), d);
    await joinPot(signedJoin(2, "Leo"), d);
    expect(await leavePot(signedLeave(2), d)).toEqual({ left: true, deleted: false });
    expect((await readPot({ id: POT_ID }, d))?.members.map((m) => m.name)).toEqual(["Ana"]);
    expect(await leavePot(signedLeave(1), d)).toEqual({ left: true, deleted: true });
    expect(await readPot({ id: POT_ID }, d)).toBeNull();
  });

  it("leaves a wallet it can't read out of the total and says so", async () => {
    const d = deps(fakeKv(), { [keypair(1).address]: null, [keypair(2).address]: 40 });
    await createPot(signedJoin(1, "Ana"), d);
    await joinPot(signedJoin(2, "Leo"), d);
    const view = await readPot({ id: POT_ID }, d);
    expect(view?.totalUsd).toBe(40);
    expect(view?.unread).toBe(1);
  });

  it("is off without the store, and never puts the store token in an error", async () => {
    expect(potsReady({})).toBe(false);
    expect(potsReady({ KV_REST_API_URL: "https://kv.example.com", KV_REST_API_TOKEN: "t", KOBBY_POTS_ENABLED: "off" })).toBe(false);
    const broken: PotsDeps = { ...deps(), fetch: async () => ({ status: 500, text: async () => "boom" }) };
    await expect(createPot(signedJoin(1, "Ana"), broken)).rejects.toThrow(/aren't available/);
    await createPot(signedJoin(1, "Ana"), broken).catch((error: Error) => expect(error.message).not.toContain("secret-token-123"));
  });

  it("stores names and wallets only: no signed text, no signature", async () => {
    const d = deps();
    const join = signedJoin(1, "Ana");
    await createPot(join, d);
    const stored = JSON.stringify([...d.kv.strings.values(), ...[...d.kv.hashes.values()].map((h) => [...h.values()])]);
    expect(stored).not.toContain(join.signature);
    expect(stored).not.toContain("My money stays");
  });
});

describe("the pot on the phone", () => {
  it("keeps each pot code once, and an old record reads as no pots", () => {
    const one = withPot(INITIAL_STATE, POT_ID);
    expect(withPot(one, POT_ID)).toBe(one);
    expect(withPot(one, "not-a-pot")).toBe(one);
    expect(withoutPot(one, POT_ID).pots).toEqual([]);
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, pots: undefined })).state.pots).toEqual([]);
    expect(parseStoredState(JSON.stringify({ ...INITIAL_STATE, pots: [POT_ID, "x", POT_ID] })).state.pots).toEqual([POT_ID]);
  });

  it("opens an invite link before onboarding, and reads a code from any invite", () => {
    expect(isOnboardingExempt("pot")).toBe(true);
    const invite = potInviteText({ id: POT_ID, name: "Family trip" }, "https://plunkoai.vercel.app");
    expect(invite).toContain(`https://plunkoai.vercel.app/pot/${POT_ID}`);
    expect(potIdFromText(invite)).toBe(POT_ID);
    expect(potIdFromText(`kobby://pot/${POT_ID}`)).toBe(POT_ID);
    expect(potIdFromText("hello")).toBeNull();
  });

  it("adds what was read and caps progress at 100%", () => {
    expect(potTotals([{ savedUsd: 600 }, { savedUsd: 600 }], 1000)).toEqual({ totalUsd: 1200, unread: 0, progress: 1 });
  });

  it("has a screen for start, join and the pot, and the Goal tab shows the card", () => {
    for (const file of ["app/pot/new.tsx", "app/pot/join.tsx", "app/pot/[id].tsx"]) expect(existsSync(join(root, file)), file).toBe(true);
    expect(readFileSync(join(root, "app/(tabs)/index.tsx"), "utf8")).toMatch(/<SharedPotsCard \/>/);
  });

  it("never promises what it can't keep", () => {
    const copy = Object.values(POT_COPY).join(" ").toLowerCase();
    for (const word of ["safe", "guarantee", "low risk", "instant", "layer"]) expect(copy).not.toContain(word);
  });
});

describe("the local Redis stand-in", () => {
  it("is accepted only on this machine and only in development", async () => {
    const { kvReady } = await import("../server/services/kv");
    const local = { KV_REST_API_URL: "http://127.0.0.1:8079", KV_REST_API_TOKEN: "dev-local" };
    expect(kvReady({ ...local, NODE_ENV: "development" })).toBe(true);
    expect(kvReady({ ...local, NODE_ENV: "production" })).toBe(false);
    expect(kvReady(local)).toBe(false);
    expect(kvReady({ KV_REST_API_URL: "http://kv.example.com", KV_REST_API_TOKEN: "t", NODE_ENV: "development" })).toBe(false);
    expect(readFileSync(join(root, "package.json"), "utf8")).toMatch(/"dev:kv": "node scripts\/dev-kv\.mjs"/);
  });
});
