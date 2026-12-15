// "Delete my data": everything Plunko kept on this phone goes, in one step. The goal and lessons,
// the receipts, the moments, the last reading, the signed commitment (which holds the wallet
// address), the sign-in session and any backup of an unreadable record.
// The plan saved on Plunko's server under the wallet is erased first. The wallet is disconnected. No money moves: it was never here. Pure, with its storage and its
// side effects passed in, so a test can prove that no Plunko key is left.
import { COMMITMENT_STORAGE_KEY } from "../../shared/commitment";
import { BACKUP_KEY_PREFIX, STORAGE_KEY } from "./kobby-state";
import { LAST_METHOD_KEY } from "./last-method";
import { PROFILE_TOKEN_KEY } from "./profile-sync";
import { SESSION_STORAGE_KEY } from "./session";

/** Every key Plunko writes starts with one of these ("kobby:state:v1", "kobby.session.v1"). */
export const PLUNKO_KEY_PREFIXES = Object.freeze(["kobby:", "kobby."] as const);

/** The keys that are removed even when the storage cannot list what it holds. */
// LAST_METHOD_KEY: the sign-in screen's "Last time: Google" hint (AsyncStorage, method name only).
export const PLUNKO_KEYS = Object.freeze([STORAGE_KEY, COMMITMENT_STORAGE_KEY, SESSION_STORAGE_KEY, PROFILE_TOKEN_KEY, LAST_METHOD_KEY] as const);

/** The keys the session storage may hold in Android's secure store, out of `getAllKeys`' sight. */
export const SECURE_KEYS = Object.freeze([SESSION_STORAGE_KEY, PROFILE_TOKEN_KEY] as const);

export function isPlunkoKey(key: string): boolean {
  return PLUNKO_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)) || key.startsWith(BACKUP_KEY_PREFIX);
}

export interface KeyStore {
  getAllKeys(): Promise<readonly string[]>;
  multiRemove(keys: string[]): Promise<unknown>;
}

export interface DeleteDeps {
  storage: KeyStore;
  /**
   * The session storage (lib/state/session-storage*): on Android it is the secure store, which
   * `storage` cannot list, and it holds the session and the saved-plan token.
   */
  sessionStorage?: { removeItem(key: string): Promise<void> };
  /** Erases the plan saved on the server under the wallet; needs the session, so it runs first. */
  eraseServerProfile?: () => Promise<void> | void;
  /** Signs out: clears the session (secure storage included) and logs out of the email provider. */
  signOut: () => Promise<void> | void;
  /** Disconnects the wallet session. */
  disconnect: () => Promise<void> | void;
  /** Drops what the app read and still holds in memory (wallet balances, vault positions). */
  clearCache: () => void;
  /** Cancels the local reminders scheduled on this phone (lib/notifications). */
  cancelReminders?: () => Promise<void> | void;
}

/**
 * Deletes everything Plunko kept on the device. Each step runs even when the one before it
 * failed, and the keys are removed last, after the steps that might still write. Resolves to the
 * keys it removed. The caller then resets the in-memory store, which must not write a new record.
 */
export async function deleteEverything(deps: DeleteDeps): Promise<{ removed: string[] }> {
  const attempt = async (step: () => Promise<unknown> | unknown) => {
    try {
      await step();
    } catch {
      // A step that fails never keeps the rest of the data alive.
    }
  };
  if (deps.eraseServerProfile) await attempt(deps.eraseServerProfile);
  await attempt(deps.disconnect);
  await attempt(deps.signOut);
  await attempt(deps.clearCache);
  if (deps.cancelReminders) await attempt(deps.cancelReminders);
  let listed: readonly string[] = [];
  await attempt(async () => {
    listed = await deps.storage.getAllKeys();
  });
  const removed = [...new Set([...PLUNKO_KEYS, ...listed.filter(isPlunkoKey)])];
  await attempt(() => deps.storage.multiRemove(removed));
  const secure = deps.sessionStorage;
  if (secure) for (const key of SECURE_KEYS) await attempt(() => secure.removeItem(key));
  return { removed };
}

// The line Welcome shows once after a delete. In memory only: it is gone when the app closes.
let deleted = false;

export function markDeleted(): void {
  deleted = true;
}

export function wasJustDeleted(): boolean {
  return deleted;
}

export function clearDeleted(): void {
  deleted = false;
}
