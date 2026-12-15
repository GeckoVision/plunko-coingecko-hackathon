// The phone's half of "the plan follows the wallet", with the network, the signer and the storage
// passed in, so every step is testable without React. The provider that wires it up is
// components/kobby/profile-sync.tsx.
import { PROFILE_PUSH_DELAY_MS, buildProfileSessionMessage } from "../../shared/profile-sync";
import type { KobbyState } from "./kobby-state";
import { mergeProfile, syncedView, type MergeResult, type RemoteProfile, type SyncedProfile } from "./profile-merge";
import type { SessionStorage } from "./session";

/**
 * Where the session token is kept: the session storage (Android secure storage where available,
 * the browser's storage on the web). The token opens this wallet's saved plan for 30 days and
 * nothing else: it cannot sign or move money. Removed on sign-out and by "Erase my data".
 */
export const PROFILE_TOKEN_KEY = "kobby.profile.v1";

type StoredToken = { address: string; token: string; expiresAt: number };

/** True for the error the server sends when a token is expired or was erased (sign again). */
export function isSignedOutError(error: unknown): boolean {
  return (error as { data?: { code?: unknown } } | null)?.data?.code === "UNAUTHORIZED";
}

/**
 * After an erase (on any device) the server signs every device out. This device then remembers it
 * for that wallet, so the Plunko account does not quietly sign again and save the plan back: the
 * saver chooses to, from Me. Stored in the token's place, with an empty token.
 */
export async function markProfileSignedOut(storage: SessionStorage, address: string): Promise<void> {
  await storage.setItem(PROFILE_TOKEN_KEY, JSON.stringify({ address, token: "", expiresAt: 0, signedOut: true }));
}

export async function wasProfileSignedOut(storage: SessionStorage, address: string): Promise<boolean> {
  try {
    const raw = await storage.getItem(PROFILE_TOKEN_KEY);
    const value = raw ? (JSON.parse(raw) as { address?: unknown; signedOut?: unknown }) : null;
    return value?.address === address && value.signedOut === true;
  } catch {
    return false;
  }
}

/** The stored token for this wallet, or null; one for another wallet, or expired, is removed. */
export async function loadProfileToken(storage: SessionStorage, address: string, now: number): Promise<string | null> {
  let stored: StoredToken | null = null;
  try {
    const raw = await storage.getItem(PROFILE_TOKEN_KEY);
    const value = raw ? (JSON.parse(raw) as Partial<StoredToken>) : null;
    if (value && typeof value.address === "string" && typeof value.token === "string" && typeof value.expiresAt === "number") {
      stored = { address: value.address, token: value.token, expiresAt: value.expiresAt };
    }
  } catch {
    stored = null;
  }
  if (stored && stored.address === address && stored.expiresAt > now && stored.token) return stored.token;
  // The signed-out marker of this wallet stays; anything else that can't be used goes.
  if (stored && !(stored.address === address && !stored.token)) await storage.removeItem(PROFILE_TOKEN_KEY).catch(() => {});
  return null;
}

export async function saveProfileToken(storage: SessionStorage, value: StoredToken): Promise<void> {
  await storage.setItem(PROFILE_TOKEN_KEY, JSON.stringify(value));
}

export async function clearProfileToken(storage: SessionStorage): Promise<void> {
  await storage.removeItem(PROFILE_TOKEN_KEY);
}

export type ProfilePutResult = { accepted: true; updatedAt: number } | { accepted: false; state: unknown; updatedAt: number };

/** The four server calls (server/routers/kobby.ts profile*). */
export interface ProfileApi {
  session(input: { address: string; date: string; nonce: string; signature: string }): Promise<{ token: string; expiresAt: number }>;
  get(token: string): Promise<RemoteProfile | null>;
  put(token: string, state: SyncedProfile, updatedAt: number): Promise<ProfilePutResult>;
  remove(token: string): Promise<{ deleted: boolean }>;
}

/** Signs a text for `address` and returns the signature in base58. */
export type ProfileSign = (build: (address: string) => string) => Promise<{ address: string; signature: string }>;

/**
 * Signs the "open my saved plan" text once and keeps the token. The signer may answer for a
 * different wallet than expected (a wallet app with another account): the token is for the wallet
 * that actually signed, and the caller compares.
 */
export async function openProfileToken(deps: {
  storage: SessionStorage;
  api: ProfileApi;
  sign: ProfileSign;
  nonce: string;
  now: () => Date;
}): Promise<{ address: string; token: string }> {
  const date = deps.now();
  const signed = await deps.sign((address) => buildProfileSessionMessage({ address, date, nonce: deps.nonce }));
  const session = await deps.api.session({ address: signed.address, date: date.toISOString(), nonce: deps.nonce, signature: signed.signature });
  await saveProfileToken(deps.storage, { address: signed.address, token: session.token, expiresAt: session.expiresAt }).catch(() => {
    // Storage failing only means signing again next launch.
  });
  return { address: signed.address, token: session.token };
}

/** Reads the server's copy and merges it with the phone's (lib/state/profile-merge.ts). */
export async function pullProfile(api: ProfileApi, token: string, local: KobbyState, address: string, now: number): Promise<MergeResult> {
  const remote = await api.get(token);
  return mergeProfile(local, remote, address, now);
}

/**
 * Saves the plan. When the server holds a newer one it comes back, merged the same way, and the
 * caller takes it. Resolves to the state the phone should hold now (the same object when unchanged).
 */
export async function pushProfile(api: ProfileApi, token: string, local: KobbyState, address: string, now: number): Promise<KobbyState> {
  const result = await api.put(token, syncedView(local), local.updatedAt ?? now);
  // The server may rewrite a clock that runs ahead; the phone keeps the time the server kept.
  if (result.accepted) return result.updatedAt === local.updatedAt ? local : { ...local, updatedAt: result.updatedAt };
  return mergeProfile(local, { state: result.state, updatedAt: result.updatedAt }, address, now).next;
}

/**
 * Debounces saves: the last state wins, failures retry later (never thrown, never shown), and a
 * new change resets the clock. `flush` is for tests.
 */
export function createPusher(run: () => Promise<void>, timers: { set: typeof setTimeout; clear: typeof clearTimeout } = { set: setTimeout, clear: clearTimeout }) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  const RETRY_MS = [10_000, 30_000, 120_000];
  const fire = async () => {
    timer = null;
    try {
      await run();
      failures = 0;
    } catch {
      // Offline or the store is down: try again later; the next change or the next open also retries.
      if (failures < RETRY_MS.length) {
        timer = timers.set(() => void fire(), RETRY_MS[failures]);
        failures += 1;
      }
    }
  };
  return {
    schedule(delayMs: number = PROFILE_PUSH_DELAY_MS) {
      if (timer) timers.clear(timer);
      failures = 0;
      timer = timers.set(() => void fire(), delayMs);
    },
    cancel() {
      if (timer) timers.clear(timer);
      timer = null;
    },
    flush: fire,
  };
}
