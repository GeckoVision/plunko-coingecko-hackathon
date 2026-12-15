// Adding a second way in (Google or email) to the CDP account the saver is in, so both open the same
// wallet (founder, 12 Dec 2026). CDP links when the start and verify calls carry the signed-in
// user's token; if that Google account or email already belongs to another CDP user it refuses with
// "already exists", which the Me tab says in plain words. Pure: the CDP calls and the storage are
// passed in, so a test runs it with fakes.
//
// Why a "pending" mark: a Google link leaves the app (the web page navigates to Google; the phone
// opens a browser) and comes back through the same doors as a Google sign-in. Without the mark, the
// web's return handler (app-providers.web.tsx) and the phone's /oauth-callback would record a new
// "google" session over the one in force, even when the link was refused.

export type LinkMethod = "google" | "email";
export type LinkFailure = "taken" | "cancelled" | "failed";
export type LinkOutcome = "linked" | LinkFailure;
export type LinkStep<T extends object = object> = ({ ok: true } & T) | { ok: false; outcome: LinkFailure };

/** A synchronous key-value store: localStorage on the web, memory on the phone. */
export interface SyncStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const LINK_PENDING_KEY = "kobby.linkPending.v1";
const PENDING_MAX_AGE_MS = 15 * 60 * 1000;

function textOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (!error || typeof error !== "object") return "";
  const record = error as Record<string, unknown>;
  return ["message", "errorMessage", "errorDescription", "error"]
    .map((key) => record[key])
    .filter((value): value is string => typeof value === "string")
    .join(" ");
}

/** CDP's refusal, read from APIError's fields or, on the web's OAuth return, from its description. */
export function classifyLinkError(error: unknown): LinkFailure {
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    if (record.errorType === "already_exists" || record.statusCode === 409) return "taken";
  }
  const text = textOf(error);
  if (/already (exists|linked|in use|associated|registered)|belongs to another|another (user|account)/i.test(text)) return "taken";
  if (/cancel|dismiss|closed|denied/i.test(text)) return "cancelled";
  return "failed";
}

export async function startEmailLink(
  linkEmail: (email: string) => Promise<{ flowId: string }>,
  email: string,
): Promise<LinkStep<{ flowId: string }>> {
  const trimmed = email.trim();
  if (!trimmed) return { ok: false, outcome: "failed" };
  try {
    const started = await linkEmail(trimmed);
    return { ok: true, flowId: started.flowId };
  } catch (caught) {
    return { ok: false, outcome: classifyLinkError(caught) };
  }
}

export async function verifyEmailLink(
  verifyEmailOTP: (options: { flowId: string; otp: string }) => Promise<unknown>,
  flowId: string,
  otp: string,
): Promise<LinkStep> {
  const code = otp.trim();
  if (!flowId || !code) return { ok: false, outcome: "failed" };
  try {
    await verifyEmailOTP({ flowId, otp: code });
    return { ok: true };
  } catch (caught) {
    return { ok: false, outcome: classifyLinkError(caught) };
  }
}

/**
 * Starts a Google link. Resolving means the provider page opened, not that the link is done: the
 * result arrives through CDP's OAuth state or the phone's /oauth-callback (setLinkResult).
 */
export async function linkGoogleFlow(linkGoogle: () => Promise<void>, store: SyncStore = linkStore()): Promise<LinkStep> {
  markLinkPending(store, "google");
  try {
    await linkGoogle();
    return { ok: true };
  } catch (caught) {
    clearLinkPending(store);
    return { ok: false, outcome: classifyLinkError(caught) };
  }
}

export function markLinkPending(store: SyncStore, method: LinkMethod, now: number = Date.now()): void {
  try {
    store.setItem(LINK_PENDING_KEY, JSON.stringify({ method, at: now }));
  } catch {
    // Storage refused (private browsing): the return trip then reads as a sign-in, as before.
  }
}

export function peekLinkPending(store: SyncStore = linkStore(), now: number = Date.now()): LinkMethod | null {
  let raw: string | null = null;
  try {
    raw = store.getItem(LINK_PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { method?: unknown; at?: unknown };
    if ((value.method !== "google" && value.method !== "email") || typeof value.at !== "number") return null;
    if (now - value.at > PENDING_MAX_AGE_MS || value.at > now + 60_000) return null;
    return value.method;
  } catch {
    return null;
  }
}

export function clearLinkPending(store: SyncStore = linkStore()): void {
  try {
    store.removeItem(LINK_PENDING_KEY);
  } catch {
    // Nothing kept, nothing to clear.
  }
}

/** Reads the mark once: whoever takes it handles the return trip. */
export function takeLinkPending(store: SyncStore = linkStore(), now: number = Date.now()): LinkMethod | null {
  const method = peekLinkPending(store, now);
  clearLinkPending(store);
  return method;
}

const memory = new Map<string, string>();
const memoryStore: SyncStore = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, value),
  removeItem: (key) => void memory.delete(key),
};

/**
 * localStorage where there is one (the web, where the Google link reloads the page), else memory
 * (the phone, where the app stays alive behind the browser).
 */
export function linkStore(): SyncStore {
  const local = (globalThis as { localStorage?: SyncStore }).localStorage;
  return local ?? memoryStore;
}

// ---- the last result, for the Me tab --------------------------------------------------------

export interface LinkResult {
  method: LinkMethod;
  outcome: LinkOutcome;
}

let lastResult: LinkResult | null = null;
const listeners = new Set<() => void>();

export function getLinkResult(): LinkResult | null {
  return lastResult;
}

export function setLinkResult(result: LinkResult | null): void {
  lastResult = result;
  for (const listener of listeners) listener();
}

export function subscribeLinkResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** CDP's OAuth state after a Google link: done, refused, or still open (null). */
export function googleLinkResult(state: { status?: string; error?: string; errorDescription?: string } | null | undefined): LinkResult | null {
  if (state?.status === "success") return { method: "google", outcome: "linked" };
  if (state?.status === "error") return { method: "google", outcome: classifyLinkError(state) };
  return null;
}

/** The one line the Me tab shows for a link result, in the screen's language. */
export function linkResultLine(
  result: LinkResult,
  words: { linked: Record<LinkMethod, string>; taken: Record<LinkMethod, string>; cancelled: string; failed: string },
): string {
  if (result.outcome === "linked") return words.linked[result.method];
  if (result.outcome === "taken") return words.taken[result.method];
  return result.outcome === "cancelled" ? words.cancelled : words.failed;
}
