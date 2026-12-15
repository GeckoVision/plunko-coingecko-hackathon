import { createContext, useContext } from "react";

import { isOnboardingExempt, safeNext } from "../navigation";
import { ME_COPY } from "../../shared/login-copy";

/**
 * Who signed in, how, and when. This is ALL that is stored: no signature, no signed message,
 * no token, no key. The signature proves the wallet answered at sign-in time and is dropped
 * once it has been checked.
 */
export type SessionMethod = "wallet" | "email" | "google" | "apple" | "preview";

/** The ways in that run through Coinbase CDP and end with Plunko's embedded wallet, not the user's own. */
export const EMBEDDED_METHODS: readonly SessionMethod[] = ["email", "google", "apple"];

export type Session = {
  method: SessionMethod;
  /** The user's own wallet (wallet), the CDP embedded wallet (email, google, apple), or null. */
  address: string | null;
  /** Milliseconds since the epoch. */
  signedAt: number;
};

export const SESSION_STORAGE_KEY = "kobby.session.v1";
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** A clock a little ahead of ours is fine; a session signed far in the future is not. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const METHODS: readonly SessionMethod[] = ["wallet", "email", "google", "apple", "preview"];

export function makeSession(method: SessionMethod, address: string | null, now: number = Date.now()): Session {
  return { method, address: address && address.trim() ? address.trim() : null, signedAt: now };
}

export function isSessionValid(session: Session | null, now: number = Date.now()): session is Session {
  if (!session) return false;
  if (session.signedAt > now + CLOCK_SKEW_MS) return false;
  return now - session.signedAt < SESSION_MAX_AGE_MS;
}

/** Only the three fields leave memory, whatever else the object carries. */
export function serializeSession(session: Session): string {
  const stored: Session = { method: session.method, address: session.address, signedAt: session.signedAt };
  return JSON.stringify(stored);
}

/** Strict parse: anything malformed, or a wallet session without an address, reads as signed out. */
export function parseSession(raw: string | null | undefined): Session | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const method = record.method;
  const address = record.address;
  const signedAt = record.signedAt;
  if (typeof method !== "string" || !(METHODS as readonly string[]).includes(method)) return null;
  if (typeof signedAt !== "number" || !Number.isFinite(signedAt)) return null;
  if (address !== null && typeof address !== "string") return null;
  if (method === "wallet" && !address) return null;
  return { method: method as SessionMethod, address: address as string | null, signedAt };
}

export interface SessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Reads the stored session; an expired or malformed one is removed and reads as none. */
export async function loadSession(storage: SessionStorage, now: number = Date.now()): Promise<Session | null> {
  const session = parseSession(await storage.getItem(SESSION_STORAGE_KEY));
  if (isSessionValid(session, now)) return session;
  await storage.removeItem(SESSION_STORAGE_KEY);
  return null;
}

export async function saveSession(storage: SessionStorage, session: Session): Promise<void> {
  await storage.setItem(SESSION_STORAGE_KEY, serializeSession(session));
}

/**
 * Sign out: run every registered cleanup (wallet disconnect, CDP sign-out) and clear storage.
 * A failing cleanup never keeps the session alive.
 */
export async function clearSession(storage: SessionStorage, cleanups: (() => Promise<void> | void)[]): Promise<void> {
  for (const cleanup of cleanups) {
    try {
      await cleanup();
    } catch {
      // Signing out locally still has to happen.
    }
  }
  await storage.removeItem(SESSION_STORAGE_KEY);
}

export type GateTarget =
  | { pathname: "/login"; params?: { next: string } }
  | { pathname: "/onboarding"; params?: { next: string } }
  | { pathname: string };

/**
 * Where the root navigator must send the user, or null to stay. Sign-in comes first (founder,
 * 11 Dec 2026): with no valid session every screen opens /login, which offers Google, email, a
 * wallet, or the read-only preview (a "preview" session), so nobody dead-ends. Shared claim, pool,
 * token, position and pot links still open directly, and the OAuth return page always opens.
 * With a session, /login hands over to onboarding (if not done) or the Goal tab, keeping any
 * in-app path the user was headed to. Not onboarded means Welcome first.
 */
export function gateRedirect(input: {
  session: Session | null;
  onboarded: boolean;
  first: string | undefined;
  pathname: string;
  next?: string | string[] | null;
  /** "1" when the preview came to /login to sign in for real (upgradeHref). */
  upgrade?: string | string[] | null;
  now?: number;
}): GateTarget | null {
  const now = input.now ?? Date.now();
  const onLogin = input.first === "login";
  if (onLogin && !isSessionValid(input.session, now)) return null;
  const upgrading = (Array.isArray(input.upgrade) ? input.upgrade[0] : input.upgrade) === "1";
  if (onLogin && upgrading && isPreviewSession(input.session)) return null;
  if (!onLogin && !isSessionValid(input.session, now) && input.first !== "oauth-callback" && !isOnboardingExempt(input.first)) {
    const next = safeLoginNext(input.pathname);
    return next && next !== "/" ? { pathname: "/login", params: { next } } : { pathname: "/login" };
  }
  if (onLogin) {
    const next = safeLoginNext(input.next);
    if (!input.onboarded) return next ? { pathname: "/onboarding", params: { next } } : { pathname: "/onboarding" };
    return { pathname: next ?? "/" };
  }
  // The OAuth return page finishes the sign-in itself, then hands over to /login.
  if (!input.onboarded && input.first !== "onboarding" && input.first !== "oauth-callback" && !isOnboardingExempt(input.first)) {
    const next = safeNext(input.pathname);
    return next ? { pathname: "/onboarding", params: { next } } : { pathname: "/onboarding" };
  }
  return null;
}

/** safeNext, and never back to /login. */
export function safeLoginNext(next: string | string[] | undefined | null): string | null {
  const value = safeNext(next);
  if (!value || /^\/login(\/|\?|$)/.test(value)) return null;
  return value;
}

export interface SessionContextValue {
  session: Session | null;
  /** False until storage has been read; the navigator waits for it. */
  ready: boolean;
  signIn: (method: SessionMethod, address: string | null) => Promise<void>;
  signOut: () => Promise<void>;
  /** Providers register what signing out must undo (CDP sign-out); returns an unregister. */
  registerSignOut: (cleanup: () => Promise<void> | void) => () => void;
}

export const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside SessionProvider");
  return context;
}

/** True for a Google, Apple or email session: Plunko's embedded wallet, not one the user brought. */
export function isEmbeddedSession(session: Session | null): boolean {
  return session !== null && EMBEDDED_METHODS.includes(session.method);
}

/** "Signed in with your wallet ab12…cd34" and friends, for the Me tab. */
/** How the user signed in, in the screen's language (`words`: useCopy().me.session); English when left out. */
export function sessionLabel(session: Session | null, words: SessionWords = ME_COPY.session): string {
  if (!session) return words.none;
  if (session.method === "wallet" && session.address) {
    return words.wallet(`${session.address.slice(0, 4)}…${session.address.slice(-4)}`);
  }
  if (session.method === "google") return words.google;
  if (session.method === "apple") return words.apple;
  if (session.method === "email") return words.email;
  return words.start;
}

export type SessionWords = { none: string; wallet: (short: string) => string; google: string; apple: string; email: string; start: string };

/** True for "Look around first": the read-only preview, with no wallet behind it. */
export function isPreviewSession(session: Session | null): boolean {
  return session?.method === "preview";
}

/**
 * Where "Connect your wallet" goes in the preview: sign-in, with the way back. `upgrade=1` keeps a
 * preview session on /login (gateRedirect) until a real sign-in replaces it.
 */
export function upgradeHref(next: string): string {
  return `/login?next=${encodeURIComponent(next)}&upgrade=1`;
}
