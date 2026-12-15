// Which copy of the saver's plan wins, the phone's or the server's. Pure: the provider in
// components/kobby/profile-sync.tsx only wires these rules to the network.
//
// Why: on 12 Dec 2026 signing in on the web (or a new phone) with the same Google account started
// onboarding from zero, because the plan lived only on the device it was made on.
import { INITIAL_STATE, parseStoredState, type KobbyState } from "./kobby-state";

/**
 * The fields that stay on the device. Receipts and the last reading are about what this device
 * signed and read (and 200 receipts would not fit the request limit); lastOpenDay is "welcome
 * back" for this device; updatedAt and syncedFor are the sync's own bookkeeping; signStartChoice is
 * this device's half-made choice on Sign.
 */
export const DEVICE_ONLY_FIELDS = ["receipts", "lastReading", "lastOpenDay", "updatedAt", "syncedFor", "signStartChoice"] as const;
type DeviceOnly = (typeof DEVICE_ONLY_FIELDS)[number];

/** What is saved on the server under the wallet: the plan, the progress and the choices. */
export type SyncedProfile = Omit<KobbyState, DeviceOnly>;

export const SYNCED_FIELDS = Object.freeze(
  (Object.keys(INITIAL_STATE) as (keyof KobbyState)[]).filter((key) => !(DEVICE_ONLY_FIELDS as readonly string[]).includes(key)),
) as readonly (keyof SyncedProfile)[];

export function syncedView(state: KobbyState): SyncedProfile {
  const out: Record<string, unknown> = {};
  for (const key of SYNCED_FIELDS) out[key] = state[key];
  return out as SyncedProfile;
}

function sameSynced(a: KobbyState, b: KobbyState): boolean {
  return JSON.stringify(syncedView(a)) === JSON.stringify(syncedView(b));
}

/**
 * The state a commit keeps: `updatedAt` moves to `now` only when a field that follows the wallet
 * changed. A new reading or a new receipt on one device must not make its older goal win.
 */
export function stampCommit(prev: KobbyState, next: KobbyState, now: number): KobbyState {
  if (sameSynced(prev, next)) return next;
  // Never backwards, even when this device's clock is behind the copy it adopted.
  return { ...next, updatedAt: Math.max(now, (prev.updatedAt ?? 0) + 1) };
}

export type RemoteProfile = { state: unknown; updatedAt: number };

export type MergeResult = {
  next: KobbyState;
  /** True when the server should get `next` (the phone's copy is the newer one). */
  push: boolean;
  /** True when the server's copy replaced the phone's plan. */
  adopted: boolean;
};

/** The server's copy read through the same checks as a stored record; null when it can't be read. */
function readRemote(remote: RemoteProfile): SyncedProfile | null {
  if (!remote.state || typeof remote.state !== "object" || Array.isArray(remote.state)) return null;
  const parsed = parseStoredState(JSON.stringify(remote.state));
  if (parsed.backup !== null) return null;
  return syncedView(parsed.state);
}

function adopt(local: KobbyState, remote: SyncedProfile, updatedAt: number, address: string): KobbyState {
  return {
    ...INITIAL_STATE,
    ...remote,
    // A server copy that never picked a language keeps the one picked on this phone's sign-in
    // screen; otherwise the country step would switch an English reader to Spanish (13 Dec 2026).
    language: remote.language ?? local.language,
    receipts: local.receipts,
    lastReading: local.lastReading,
    lastOpenDay: local.lastOpenDay,
    signStartChoice: local.signStartChoice,
    updatedAt,
    syncedFor: address,
  };
}

/**
 * The merge rule, run when a device opens its saved plan:
 * 1. The phone's record belongs to another wallet (syncedFor differs): it is never pushed. The
 *    server's copy replaces it, or a fresh start when this wallet has none.
 * 2. The server has a plan and the phone is not onboarded (new phone, new browser): adopt it, so
 *    onboarding is skipped.
 * 3. Both have one: the newer `updatedAt` wins. A tie changes nothing.
 * 4. Only the phone has one: push it.
 */
export function mergeProfile(local: KobbyState, remote: RemoteProfile | null, address: string, now: number): MergeResult {
  const theirs = remote ? readRemote(remote) : null;
  const remoteAt = remote && theirs ? remote.updatedAt : 0;

  if (local.syncedFor !== null && local.syncedFor !== address) {
    if (theirs) return { next: adopt(local, theirs, remoteAt, address), push: false, adopted: true };
    return {
      next: { ...INITIAL_STATE, language: local.language, lastOpenDay: local.lastOpenDay, syncedFor: address },
      push: false,
      adopted: false,
    };
  }

  if (!theirs) {
    if (!local.onboarded) return { next: local, push: false, adopted: false };
    return { next: { ...local, updatedAt: local.updatedAt ?? now, syncedFor: address }, push: true, adopted: false };
  }

  if (!local.onboarded && theirs.onboarded) return { next: adopt(local, theirs, remoteAt, address), push: false, adopted: true };

  const localAt = local.updatedAt ?? 0;
  if (remoteAt > localAt) return { next: adopt(local, theirs, remoteAt, address), push: false, adopted: true };
  if (localAt > remoteAt) return { next: { ...local, syncedFor: address }, push: true, adopted: false };
  return { next: local.syncedFor === address ? local : { ...local, syncedFor: address }, push: false, adopted: false };
}
