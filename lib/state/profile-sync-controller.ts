// When the saver's plan is opened, saved and retried. No React here, so the order of events on
// a real phone (a session restored from storage, a signer that loads late, the app coming back
// to the foreground) is testable with fakes. components/kobby/profile-sync.tsx feeds it.
//
// Why: on 12 Dec 2026 a Google saver who was already signed in updated the app to the first
// build with sync and used it for 90 minutes; the server saw no profile call at all. CDP restores
// its user a moment after mount and refuses to sign until then; the sync tried once, failed, and
// nothing ran it again.
import type { KobbyState } from "./kobby-state";
import {
  clearProfileToken,
  createPusher,
  isSignedOutError,
  loadProfileToken,
  markProfileSignedOut,
  openProfileToken,
  pullProfile,
  pushProfile,
  wasProfileSignedOut,
  type ProfileApi,
  type ProfileSign,
} from "./profile-sync";
import type { SessionStorage } from "./session";

/** How long sign-in waits for the saved plan before onboarding starts anyway. */
export const CHECK_TIMEOUT_MS = 8_000;

/**
 * "off": preview, signed out or no wallet. "checking": opening the saved plan. "ask": a wallet app
 * must sign once and the saver has not answered. "declined": they chose "Not now". "on": synced.
 * "failed": the server or the signer did not answer; the plan stays on the device.
 */
export type ProfileSyncStatus = "off" | "checking" | "ask" | "declined" | "on" | "failed";

/** What the provider reads on every render. */
export type ProfileSyncInput = {
  /** The plan and the session are both read from storage. */
  ready: boolean;
  /** The signed-in wallet, or null (signed out, preview). */
  address: string | null;
  signedBy: "plunko" | "wallet";
  available: boolean;
};

export interface ProfileSyncDeps {
  storage: SessionStorage;
  api: ProfileApi;
  sign: ProfileSign;
  nonce: () => string;
  getState: () => KobbyState;
  adopt: (next: KobbyState) => void;
  onStatus: (status: ProfileSyncStatus) => void;
  /** The server's plan replaced the phone's; onboarding may be open and should give way. */
  onAdopted?: (next: KobbyState) => void;
  now?: () => number;
}

export class WrongWalletError extends Error {
  constructor() {
    super("The wallet that signed is not the one signed in.");
    this.name = "WrongWalletError";
  }
}

export function createProfileSync(deps: ProfileSyncDeps) {
  const now = deps.now ?? Date.now;
  let status: ProfileSyncStatus = "off";
  let input: ProfileSyncInput | null = null;
  let lastKey: string | null = null;
  let token: string | null = null;
  let lastPushed: number | null = null;
  let run = 0;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  const declined = new Set<string>();

  const silent = () => input?.signedBy === "plunko" && input.available;

  function setStatus(next: ProfileSyncStatus) {
    if (timeout) clearTimeout(timeout);
    timeout = null;
    // Sign-in never waits long: a slow server or a Plunko account that never loads lets onboarding
    // start. A plan that arrives later still lands (open() hands it to onAdopted).
    if (next === "checking") timeout = setTimeout(() => status === "checking" && setStatus("failed"), CHECK_TIMEOUT_MS);
    if (next === status) return;
    status = next;
    deps.onStatus(next);
  }

  async function signedOut(wallet: string) {
    token = null;
    await markProfileSignedOut(deps.storage, wallet).catch(() => {});
    setStatus("ask");
  }

  const pusher = createPusher(async () => {
    const value = token;
    const wallet = input?.address;
    if (!value || !wallet) return;
    const local = deps.getState();
    let next: KobbyState;
    try {
      next = await pushProfile(deps.api, value, local, wallet, now());
    } catch (error) {
      if (isSignedOutError(error)) return signedOut(wallet);
      throw error;
    }
    lastPushed = next.updatedAt;
    if (next !== local) deps.adopt(next);
  });

  async function openToken(wallet: string): Promise<string> {
    const opened = await openProfileToken({ storage: deps.storage, api: deps.api, sign: deps.sign, nonce: deps.nonce(), now: () => new Date(now()) });
    // A wallet app that answered with another account must not open (or fill) this wallet's plan.
    if (opened.address !== wallet) {
      await clearProfileToken(deps.storage).catch(() => {});
      throw new WrongWalletError();
    }
    return opened.token;
  }

  async function open(wallet: string, value: string, id: number) {
    let result: Awaited<ReturnType<typeof pullProfile>>;
    try {
      result = await pullProfile(deps.api, value, deps.getState(), wallet, now());
    } catch (error) {
      if (isSignedOutError(error) && run === id) return signedOut(wallet);
      throw error;
    }
    if (run !== id) return;
    token = value;
    if (result.next !== deps.getState()) deps.adopt(result.next);
    lastPushed = result.push ? null : result.next.updatedAt;
    setStatus("on");
    if (result.push) pusher.schedule(0);
    if (result.adopted && result.next.onboarded) deps.onAdopted?.(result.next);
  }

  function start() {
    if (!input?.ready) return;
    const id = ++run;
    token = null;
    pusher.cancel();
    const address = input.address;
    if (!address) return setStatus("off");
    const plunko = input.signedBy === "plunko";
    const canSignNow = silent();
    void (async () => {
      const stored = await loadProfileToken(deps.storage, address, now());
      if (run !== id) return;
      if (stored) {
        setStatus("checking");
        await open(address, stored, id);
        return;
      }
      // After an erase the Plunko account does not sign again on its own: the saver chooses, from Me.
      if (await wasProfileSignedOut(deps.storage, address)) {
        if (run === id) setStatus(declined.has(address) ? "declined" : "ask");
        return;
      }
      if (run !== id) return;
      if (canSignNow) {
        setStatus("checking");
        await open(address, await openToken(address), id);
        return;
      }
      // The Plunko account is still loading: update() runs this again once it can sign.
      if (plunko) return setStatus("checking");
      setStatus(declined.has(address) ? "declined" : "ask");
    })().catch(() => {
      if (run === id) setStatus("failed");
    });
  }

  return {
    get status(): ProfileSyncStatus {
      return status;
    },

    /** Called on every render; runs again only when something that decides the path changed. */
    update(next: ProfileSyncInput) {
      input = next;
      const key = JSON.stringify([next.ready, next.address, next.signedBy, next.signedBy === "plunko" && next.available]);
      if (key === lastKey) return;
      lastKey = key;
      start();
    },

    /**
     * The app came back to the foreground: a failed open tries again, once per return. Only when
     * the Plunko account can sign without a prompt; a wallet app is never opened on its own.
     */
    foreground() {
      if (status === "failed" && input?.address && silent()) start();
    },

    /** The plan changed on the phone: saved a moment later. A failed save retries on its own. */
    stateChanged() {
      if (status !== "on" || !token) return;
      const updatedAt = deps.getState().updatedAt;
      if (updatedAt === null || updatedAt === lastPushed) return;
      pusher.schedule();
    },

    /** Signs once (a wallet app may prompt) and opens the saved plan. */
    async signNow() {
      const address = input?.address;
      if (!address) return;
      const id = ++run;
      setStatus("checking");
      try {
        await open(address, await openToken(address), id);
      } catch {
        if (run === id) setStatus("failed");
      }
    },

    decline() {
      if (input?.address) declined.add(input.address);
      setStatus("declined");
    },

    /** Deletes the server copy, for "Delete my data". Never throws. */
    async erase() {
      pusher.cancel();
      const address = input?.address;
      if (!address) return;
      try {
        const value = token ?? (await loadProfileToken(deps.storage, address, now())) ?? (silent() ? await openToken(address) : null);
        if (value) await deps.api.remove(value);
      } catch {
        // Delete still goes on on the phone; the server copy is erased the next time it can be.
      }
      token = null;
      await clearProfileToken(deps.storage).catch(() => {});
    },

    /** Unmount: stops the timers. A later update() starts again from the top. */
    dispose() {
      run += 1;
      pusher.cancel();
      if (timeout) clearTimeout(timeout);
      timeout = null;
      lastKey = null;
    },
  };
}

export type ProfileSync = ReturnType<typeof createProfileSync>;
