// The founder's two accounts (12 Dec 2026): Google on the phone and email on the web opened two
// different CDP users, so two wallets and two plans. These tests pin the three things that make the
// split visible and fixable: the Me tab names the way in and the wallet, the sign-in screen
// remembers the last way in, and linking a way that already opens another account says so plainly.
import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { LAST_METHOD_KEY, parseLastMethod, readLastMethod, rememberLastMethod } from "../lib/state/last-method";
import { makeSession } from "../lib/state/session";
import { accountLine, linkedWays, shortWallet } from "../lib/state/sign-in-account";
import {
  LINK_PENDING_KEY,
  classifyLinkError,
  getLinkResult,
  googleLinkResult,
  linkResultLine,
  linkGoogleFlow,
  markLinkPending,
  peekLinkPending,
  setLinkResult,
  startEmailLink,
  takeLinkPending,
  verifyEmailLink,
  type SyncStore,
} from "../lib/wallet/link-sign-in";

const EN = copyFor("en");
const PT = copyFor("pt-BR");
const ES = copyFor("es");
const WALLET = "AD4Hq9xZb1mKpL7vT3sYcW8eRfN2uJ6oGh5aA9b";

/** A device's storage as a plain map, async like AsyncStorage. */
function asyncStore(seed: Record<string, string> = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: async (key: string) => map.get(key) ?? null,
    setItem: async (key: string, value: string) => void map.set(key, value),
    removeItem: async (key: string) => void map.delete(key),
  };
}

function syncStore(): SyncStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

/** What CDP throws when the way in already belongs to another user (APIError's fields). */
const alreadyExists = Object.assign(new Error("Authentication method already exists"), {
  statusCode: 409,
  errorType: "already_exists",
  errorMessage: "Authentication method already exists",
});

describe("the Me tab names the way in and the wallet", () => {
  it("says Google and the wallet's first and last four", () => {
    expect(shortWallet(WALLET)).toBe(`AD4H…${WALLET.slice(-4)}`);
    expect(accountLine(makeSession("google", WALLET), EN)).toBe(`Signed in with Google · wallet ${shortWallet(WALLET)}`);
    expect(accountLine(makeSession("email", WALLET), EN)).toBe(`Signed in with email · wallet ${shortWallet(WALLET)}`);
  });

  it("says it in the reader's language", () => {
    expect(accountLine(makeSession("google", WALLET), PT)).toBe(`Você entrou com Google · conta ${shortWallet(WALLET)}`);
    expect(accountLine(makeSession("email", WALLET), ES)).toBe(`Iniciaste sesión con correo · cuenta ${shortWallet(WALLET)}`);
  });

  it("keeps the old lines for a wallet, the preview, no session, and an embedded session without an address", () => {
    expect(accountLine(makeSession("wallet", WALLET), EN)).toBe(`Signed in with your wallet ${shortWallet(WALLET)}`);
    expect(accountLine(makeSession("preview", null), EN)).toBe(EN.me.session.start);
    expect(accountLine(null, EN)).toBe(EN.me.session.none);
    expect(accountLine(makeSession("google", null), EN)).toBe(EN.me.session.google);
  });

  it("carries the one plain line about using the same way in", () => {
    expect(EN.account.sameWay).toBe("Use the same way to sign in on every device. Google and email open different accounts unless you link them.");
    expect(PT.account.sameWay).not.toMatch(/\bGoogle and\b/);
    expect(ES.account.sameWay).not.toMatch(/pix/i);
  });
});

describe("which ways in a CDP user has", () => {
  it("reads Google and email from authenticationMethods", () => {
    expect(linkedWays({ authenticationMethods: { google: { type: "google", email: "n@gmail.com" } as never } })).toEqual({ google: true, email: null, apple: false });
    expect(linkedWays({ authenticationMethods: { email: { email: "n@x.io" }, apple: { type: "apple" } } })).toEqual({
      google: false,
      email: "n@x.io",
      apple: true,
    });
  });

  it("reads nothing from no user", () => {
    expect(linkedWays(null)).toEqual({ google: false, email: null, apple: false });
  });
});

describe("the sign-in screen remembers the last way in on this device", () => {
  it("stores only the method, under a key Delete my data removes", async () => {
    const storage = asyncStore();
    await rememberLastMethod(storage, "google");
    expect(storage.map.get(LAST_METHOD_KEY)).toBe("google");
    expect(LAST_METHOD_KEY.startsWith("kobby.")).toBe(true);
    expect(await readLastMethod(storage)).toBe("google");
  });

  it("never remembers the preview, and reads anything odd as nothing", async () => {
    const storage = asyncStore();
    await rememberLastMethod(storage, "preview");
    expect(storage.map.has(LAST_METHOD_KEY)).toBe(false);
    expect(parseLastMethod("google")).toBe("google");
    expect(parseLastMethod("wallet")).toBe("wallet");
    expect(parseLastMethod("preview")).toBeNull();
    expect(parseLastMethod('{"token":"x"}')).toBeNull();
    expect(parseLastMethod(null)).toBeNull();
  });

  it("a storage that fails reads as nothing and never throws", async () => {
    const broken = { getItem: async () => Promise.reject(new Error("no")), setItem: async () => Promise.reject(new Error("no")), removeItem: async () => {} };
    expect(await readLastMethod(broken)).toBeNull();
    await expect(rememberLastMethod(broken, "email")).resolves.toBeUndefined();
  });

  it("words the hint in each language", () => {
    expect(EN.account.lastTime(EN.account.lastWay.google)).toBe("Last time: Google");
    expect(PT.account.lastTime(PT.account.lastWay.email)).toBe("Da última vez: e-mail");
    expect(ES.account.lastTime(ES.account.lastWay.google)).toBe("La última vez: Google");
  });
});

describe("linking another way in", () => {
  it("maps CDP's already-exists to 'taken', a closed page to 'cancelled', the rest to 'failed'", () => {
    expect(classifyLinkError(alreadyExists)).toBe("taken");
    expect(classifyLinkError({ statusCode: 409 })).toBe("taken");
    expect(classifyLinkError("Authentication method already exists")).toBe("taken");
    expect(classifyLinkError(new Error("User cancelled the OAuth flow"))).toBe("cancelled");
    expect(classifyLinkError(new Error("network down"))).toBe("failed");
    expect(classifyLinkError(undefined)).toBe("failed");
  });

  it("says the taken email in the founder's words", () => {
    expect(EN.account.taken.email).toBe("That email already opens another Plunko account. Sign in with it to see that account.");
    expect(PT.account.taken.email).toMatch(/outra conta Plunko/);
    expect(ES.account.taken.email).toMatch(/otra cuenta de Plunko/);
  });

  it("an email link: code sent, then verified, with a fake hook", async () => {
    const calls: string[] = [];
    const linkEmail = async (email: string) => {
      calls.push(`link ${email}`);
      return { flowId: "flow-1", message: "" };
    };
    const verify = async (options: { flowId: string; otp: string }) => {
      calls.push(`verify ${options.flowId} ${options.otp}`);
      return {};
    };
    expect(await startEmailLink(linkEmail, "  n@x.io ")).toEqual({ ok: true, flowId: "flow-1" });
    expect(await verifyEmailLink(verify, "flow-1", " 123456 ")).toEqual({ ok: true });
    expect(calls).toEqual(["link n@x.io", "verify flow-1 123456"]);
  });

  it("an email that already opens another account fails at the code step or the verify step as 'taken'", async () => {
    const takenAtStart = async () => Promise.reject(alreadyExists);
    expect(await startEmailLink(takenAtStart, "n@x.io")).toEqual({ ok: false, outcome: "taken" });
    const takenAtVerify = async () => Promise.reject(alreadyExists);
    expect(await verifyEmailLink(takenAtVerify, "flow-1", "123456")).toEqual({ ok: false, outcome: "taken" });
  });

  it("refuses an empty email or code before calling CDP", async () => {
    let called = false;
    const never = async () => {
      called = true;
      return { flowId: "x", message: "" };
    };
    expect(await startEmailLink(never, "   ")).toEqual({ ok: false, outcome: "failed" });
    expect(await verifyEmailLink(async () => ((called = true), {}), "flow-1", "")).toEqual({ ok: false, outcome: "failed" });
    expect(called).toBe(false);
  });

  it("a Google link marks itself pending first, so the return trip is not read as a new sign-in", async () => {
    const store = syncStore();
    let pendingWhenCalled: string | null = null;
    const linkGoogle = async () => {
      pendingWhenCalled = peekLinkPending(store);
    };
    expect(await linkGoogleFlow(linkGoogle, store)).toEqual({ ok: true });
    expect(pendingWhenCalled).toBe("google");
  });

  it("a Google link that throws clears the pending mark and says why", async () => {
    const store = syncStore();
    expect(await linkGoogleFlow(async () => Promise.reject(alreadyExists), store)).toEqual({ ok: false, outcome: "taken" });
    expect(peekLinkPending(store)).toBeNull();
  });

  it("the pending mark is read once, and goes stale after 15 minutes", () => {
    const store = syncStore();
    markLinkPending(store, "google", 1_000);
    expect(store.map.has(LINK_PENDING_KEY)).toBe(true);
    expect(takeLinkPending(store, 2_000)).toBe("google");
    expect(takeLinkPending(store, 2_000)).toBeNull();
    markLinkPending(store, "google", 0);
    expect(peekLinkPending(store, 16 * 60 * 1000)).toBeNull();
    store.setItem(LINK_PENDING_KEY, "not json");
    expect(peekLinkPending(store)).toBeNull();
  });

  it("holds the last link result for the Me tab", () => {
    setLinkResult({ method: "google", outcome: "taken" });
    expect(getLinkResult()).toEqual({ method: "google", outcome: "taken" });
    setLinkResult(null);
    expect(getLinkResult()).toBeNull();
  });

  it("reads CDP's OAuth state after a Google link, refused or done", () => {
    expect(googleLinkResult({ status: "success" })).toEqual({ method: "google", outcome: "linked" });
    expect(googleLinkResult({ status: "error", errorDescription: "Authentication method already exists" })).toEqual({ method: "google", outcome: "taken" });
    expect(googleLinkResult({ status: "error", errorDescription: "User dismissed the OAuth flow" })).toEqual({ method: "google", outcome: "cancelled" });
    expect(googleLinkResult({ status: "pending" })).toBeNull();
    expect(googleLinkResult(null)).toBeNull();
  });

  it("words each result in the screen's language", () => {
    expect(linkResultLine({ method: "email", outcome: "taken" }, EN.account)).toBe(EN.account.taken.email);
    expect(linkResultLine({ method: "google", outcome: "linked" }, PT.account)).toBe("Agora o Google também abre esta conta.");
    expect(linkResultLine({ method: "google", outcome: "failed" }, ES.account)).toBe(ES.account.failed);
  });
});
