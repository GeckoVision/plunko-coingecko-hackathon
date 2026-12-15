// The restored-session bug (12 Dec 2026): a saver already signed in with Google updated the app
// to the build with profile sync, used it for 90 minutes, and the server saw no profileSession,
// profileGet or profilePut at all. CDP restores its signed-in user a moment after the app
// mounts; until then its message signer throws "User is not authenticated", and nothing ran the
// sync again once it could sign. A fresh sign-in worked because CDP was signed in first.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { INITIAL_STATE, type KobbyState } from "../lib/state/kobby-state";
import { createProfileSync, CHECK_TIMEOUT_MS, type ProfileSyncInput, type ProfileSyncStatus } from "../lib/state/profile-sync-controller";
import type { ProfileApi, ProfileSign } from "../lib/state/profile-sync";
import type { SessionStorage } from "../lib/state/session";
import { COMMITMENT_UNAVAILABLE, commitmentRoute, commitmentSignedBy } from "../lib/wallet/commitment-route";

const SAVER = "AD4Hsaver1111111111111111111111111111111111";

/** The founder's phone: onboarded on a build before sync, so no updatedAt and no syncedFor. */
const PLAN: KobbyState = { ...INITIAL_STATE, onboarded: true, goal: "trip", goalName: "Thailand", target: 2000, updatedAt: null, syncedFor: null };

function memoryStorage(): SessionStorage {
  const map = new Map<string, string>();
  return {
    getItem: async (key) => map.get(key) ?? null,
    setItem: async (key, value) => void map.set(key, value),
    removeItem: async (key) => void map.delete(key),
  };
}

/** Records the calls in order; the server holds no plan for this wallet yet. */
function fakeApi() {
  const calls: string[] = [];
  const puts: { state: unknown; updatedAt: number }[] = [];
  const api: ProfileApi = {
    session: async () => (calls.push("profileSession"), { token: "tok", expiresAt: Date.now() + 86_400_000 }),
    get: async () => (calls.push("profileGet"), null),
    put: async (_token, state, updatedAt) => (calls.push("profilePut"), puts.push({ state, updatedAt }), { accepted: true, updatedAt }),
    remove: async () => (calls.push("profileDelete"), { deleted: true }),
  };
  return { api, calls, puts };
}

/** CDP: throws until its user is restored, as useEnforceAuthenticated does. */
function fakeCdp() {
  const cdp = { signedIn: false, signs: 0 };
  const sign: ProfileSign = async (build) => {
    cdp.signs += 1;
    if (!cdp.signedIn) throw new Error("User is not authenticated");
    build(SAVER);
    return { address: SAVER, signature: "sig" };
  };
  return { cdp, sign };
}

function setup() {
  const { api, calls, puts } = fakeApi();
  const { cdp, sign } = fakeCdp();
  let state = PLAN;
  const statuses: ProfileSyncStatus[] = [];
  const sync = createProfileSync({
    storage: memoryStorage(),
    api,
    sign,
    nonce: () => "abcdef0123456789",
    getState: () => state,
    adopt: (next) => {
      state = next;
    },
    onStatus: (status) => statuses.push(status),
  });
  return { sync, calls, puts, cdp, statuses, state: () => state };
}

const loading: ProfileSyncInput = { ready: true, address: SAVER, signedBy: "plunko", available: false };
const canSign: ProfileSyncInput = { ...loading, available: true };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("profile sync: a session restored from storage", () => {
  it("opens and pushes the local plan once the Plunko signer becomes available after mount", async () => {
    const t = setup();
    // First render: the signer was reported as a wallet that can't sign yet.
    t.sync.update({ ready: true, address: SAVER, signedBy: "wallet", available: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toEqual([]);
    t.cdp.signedIn = true;
    t.sync.update(canSign);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toEqual(["profileSession", "profileGet", "profilePut"]);
    expect(t.puts[0]?.state).toMatchObject({ onboarded: true, goalName: "Thailand", target: 2000 });
    expect(t.sync.status).toBe("on");
  });

  it("waits while the Plunko account loads, and still pushes when it can sign after the 8 s timeout", async () => {
    const t = setup();
    t.sync.update(loading);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.sync.status).toBe("checking");
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    expect(t.sync.status).toBe("failed");
    expect(t.cdp.signs).toBe(0);
    t.cdp.signedIn = true;
    t.sync.update(canSign);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toEqual(["profileSession", "profileGet", "profilePut"]);
    expect(t.sync.status).toBe("on");
  });

  it("a failed open retries when the app returns to the foreground, once per return", async () => {
    const t = setup();
    // The signer said it could sign but CDP was not signed in yet: the old dead end.
    t.sync.update(canSign);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.sync.status).toBe("failed");
    expect(t.calls).toEqual([]);
    // Same inputs again (a re-render) never retries on its own: no loop.
    t.sync.update(canSign);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.cdp.signs).toBe(1);
    t.cdp.signedIn = true;
    t.sync.foreground();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toEqual(["profileSession", "profileGet", "profilePut"]);
    expect(t.sync.status).toBe("on");
    t.sync.foreground();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.cdp.signs).toBe(2);
  });

  it("keeps saving later changes once open", async () => {
    const t = setup();
    t.cdp.signedIn = true;
    t.sync.update(canSign);
    await vi.advanceTimersByTimeAsync(0);
    t.calls.length = 0;
    t.sync.stateChanged();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.calls).toEqual([]);
    // A change to the plan: saved 2 s later.
    (t.state() as { updatedAt: number | null }).updatedAt = (t.state().updatedAt ?? 0) + 1;
    t.sync.stateChanged();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.calls).toEqual(["profilePut"]);
  });
});

describe("profile sync: a wallet-app saver keeps ask-once", () => {
  it("never signs on its own, at mount or on return to the foreground", async () => {
    const t = setup();
    t.sync.update({ ready: true, address: SAVER, signedBy: "wallet", available: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.sync.status).toBe("ask");
    t.sync.foreground();
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    expect(t.cdp.signs).toBe(0);
    expect(t.calls).toEqual([]);
  });

  it("a failed 'save my plan' stays failed on return to the foreground (the wallet app is not reopened)", async () => {
    const t = setup();
    t.sync.update({ ready: true, address: SAVER, signedBy: "wallet", available: true });
    await vi.advanceTimersByTimeAsync(0);
    await t.sync.signNow();
    expect(t.sync.status).toBe("failed");
    t.sync.foreground();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.cdp.signs).toBe(1);
    expect(t.sync.status).toBe("failed");
  });
});

describe("the signer on a restored Plunko session", () => {
  const base = { source: "plunko" as const, address: SAVER, method: "google" as const, cdpReady: true, platform: "native" as const };

  it("is not available until CDP has restored its signed-in user", () => {
    const route = commitmentRoute({ ...base, cdpSignedIn: false });
    expect(route).toEqual({ kind: "unavailable", reason: COMMITMENT_UNAVAILABLE.embeddedLoading });
    expect(commitmentRoute({ ...base, cdpSignedIn: true })).toEqual({ kind: "embedded", address: SAVER });
  });

  it("still reads as the Plunko account while it loads, so profile sync waits instead of asking", () => {
    expect(commitmentSignedBy("plunko", commitmentRoute({ ...base, cdpSignedIn: false }))).toBe("plunko");
    expect(commitmentSignedBy("plunko", commitmentRoute({ ...base, cdpSignedIn: true }))).toBe("plunko");
    expect(commitmentSignedBy("wallet-app", { kind: "mwa" })).toBe("wallet");
    expect(commitmentSignedBy(null, { kind: "mwa" })).toBe("wallet");
  });
});
