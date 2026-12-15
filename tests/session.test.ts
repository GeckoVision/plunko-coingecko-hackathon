import { ed25519 } from "@noble/curves/ed25519";
import { getAddressDecoder } from "@solana/kit";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  SESSION_MAX_AGE_MS,
  SESSION_STORAGE_KEY,
  clearSession,
  gateRedirect,
  isSessionValid,
  loadSession,
  makeSession,
  parseSession,
  saveSession,
  serializeSession,
  sessionLabel,
  isEmbeddedSession,
  type SessionStorage,
} from "../lib/state/session";
import { classifyWalletSignInError, splitSignedPayload } from "../lib/wallet/sign-in-errors";
import { SignInCheckError, buildSignInPayload, buildSiwsMessage, checkSignIn, makeNonce } from "../lib/wallet/siws";

const ADDRESS = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const NOW = Date.UTC(2026, 11, 6, 12);

function memoryStorage(initial: Record<string, string> = {}): SessionStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: async (key) => data[key] ?? null,
    setItem: async (key, value) => {
      data[key] = value;
    },
    removeItem: async (key) => {
      delete data[key];
    },
  };
}

describe("session expiry", () => {
  it("is valid for 30 days and not a moment longer", () => {
    const session = makeSession("wallet", ADDRESS, NOW);
    expect(isSessionValid(session, NOW)).toBe(true);
    expect(isSessionValid(session, NOW + SESSION_MAX_AGE_MS - 1)).toBe(true);
    expect(isSessionValid(session, NOW + SESSION_MAX_AGE_MS)).toBe(false);
    expect(SESSION_MAX_AGE_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("refuses a session signed far in the future and a missing one", () => {
    expect(isSessionValid(makeSession("email", null, NOW + 60 * 60 * 1000), NOW)).toBe(false);
    expect(isSessionValid(null, NOW)).toBe(false);
  });

  it("removes an expired session from storage when it is read", async () => {
    const storage = memoryStorage({ [SESSION_STORAGE_KEY]: serializeSession(makeSession("wallet", ADDRESS, NOW)) });
    expect(await loadSession(storage, NOW + 1000)).not.toBeNull();
    expect(await loadSession(storage, NOW + SESSION_MAX_AGE_MS + 1)).toBeNull();
    expect(storage.data[SESSION_STORAGE_KEY]).toBeUndefined();
  });
});

describe("session storage shape", () => {
  it("stores only method, address and signedAt, never a signature or secret", async () => {
    const storage = memoryStorage();
    const polluted = {
      ...makeSession("wallet", ADDRESS, NOW),
      signature: "c2lnbmF0dXJl",
      signedMessage: "kobby wants you to sign in",
      token: "wallet-token",
      secretKey: [1, 2, 3],
    };
    await saveSession(storage, polluted);
    const raw = storage.data[SESSION_STORAGE_KEY];
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["address", "method", "signedAt"]);
    expect(raw).not.toMatch(/signature|signedMessage|token|secret/i);
  });

  it("reads malformed or incomplete values as signed out", () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession("not json")).toBeNull();
    expect(parseSession(JSON.stringify({ method: "root", address: null, signedAt: NOW }))).toBeNull();
    expect(parseSession(JSON.stringify({ method: "wallet", address: null, signedAt: NOW }))).toBeNull();
    expect(parseSession(JSON.stringify({ method: "email", address: null, signedAt: "yesterday" }))).toBeNull();
    expect(parseSession(JSON.stringify({ method: "preview", address: null, signedAt: NOW }))).toEqual({
      method: "preview",
      address: null,
      signedAt: NOW,
    });
  });
});

describe("sign out", () => {
  it("runs every cleanup and clears storage, even when a cleanup throws", async () => {
    const storage = memoryStorage({ [SESSION_STORAGE_KEY]: serializeSession(makeSession("email", null, NOW)) });
    const ran: string[] = [];
    await clearSession(storage, [
      () => {
        ran.push("wallet");
        throw new Error("wallet gone");
      },
      async () => {
        ran.push("cdp");
      },
    ]);
    expect(ran).toEqual(["wallet", "cdp"]);
    expect(storage.data[SESSION_STORAGE_KEY]).toBeUndefined();
    expect(await loadSession(storage, NOW)).toBeNull();
  });
});

describe("session gate", () => {
  const wallet = makeSession("wallet", ADDRESS, NOW);

  it("sends anyone without a valid session to /login first (founder, 11 Dec 2026)", () => {
    expect(gateRedirect({ session: null, onboarded: false, first: "(tabs)", pathname: "/", now: NOW })).toEqual({ pathname: "/login" });
    expect(gateRedirect({ session: null, onboarded: false, first: "onboarding", pathname: "/onboarding", now: NOW })).toEqual({ pathname: "/login" });
    expect(gateRedirect({ session: null, onboarded: true, first: "plan", pathname: "/plan", now: NOW })).toEqual({
      pathname: "/login",
      params: { next: "/plan" },
    });
    const expired = makeSession("wallet", ADDRESS, NOW - SESSION_MAX_AGE_MS - 1);
    expect(gateRedirect({ session: expired, onboarded: true, first: "(tabs)", pathname: "/", now: NOW })).toEqual({ pathname: "/login" });
  });

  it("the read-only preview is a session: it passes the gate like any other", () => {
    const preview = makeSession("preview", null, NOW);
    expect(gateRedirect({ session: preview, onboarded: true, first: "(tabs)", pathname: "/", now: NOW })).toBeNull();
    expect(gateRedirect({ session: preview, onboarded: false, first: "(tabs)", pathname: "/", now: NOW })).toEqual({ pathname: "/onboarding" });
  });

  it("shared links and the OAuth return page still open without a session", () => {
    expect(gateRedirect({ session: null, onboarded: false, first: "pool", pathname: "/pool/abc", now: NOW })).toBeNull();
    expect(gateRedirect({ session: null, onboarded: false, first: "oauth-callback", pathname: "/oauth-callback", now: NOW })).toBeNull();
  });

  it("leaves /login alone without a session", () => {
    expect(gateRedirect({ session: null, onboarded: true, first: "login", pathname: "/login", now: NOW })).toBeNull();
  });

  it("hands /login over to onboarding when it is not done", () => {
    expect(gateRedirect({ session: wallet, onboarded: false, first: "login", pathname: "/login", now: NOW })).toEqual({
      pathname: "/onboarding",
    });
    expect(
      gateRedirect({ session: wallet, onboarded: false, first: "login", pathname: "/login", next: "/pool/abc", now: NOW }),
    ).toEqual({ pathname: "/onboarding", params: { next: "/pool/abc" } });
  });

  it("hands /login over to Today (or the saved in-app path) once onboarded", () => {
    expect(gateRedirect({ session: wallet, onboarded: true, first: "login", pathname: "/login", now: NOW })).toEqual({ pathname: "/" });
    expect(gateRedirect({ session: wallet, onboarded: true, first: "login", pathname: "/login", next: "/jar", now: NOW })).toEqual({
      pathname: "/jar",
    });
    for (const bad of ["https://evil.example", "//evil.example", "/login", "/onboarding"]) {
      expect(gateRedirect({ session: wallet, onboarded: true, first: "login", pathname: "/login", next: bad, now: NOW })).toEqual({
        pathname: "/",
      });
    }
  });

  it("keeps the onboarding rule for signed-in users", () => {
    expect(gateRedirect({ session: wallet, onboarded: false, first: "(tabs)", pathname: "/", now: NOW })).toEqual({ pathname: "/onboarding" });
    expect(gateRedirect({ session: wallet, onboarded: false, first: "pool", pathname: "/pool/abc", now: NOW })).toBeNull();
    expect(gateRedirect({ session: wallet, onboarded: true, first: "(tabs)", pathname: "/", now: NOW })).toBeNull();
  });

  it("the root layout gates through gateRedirect and registers /login", () => {
    const layout = readFileSync(join(__dirname, "..", "app/_layout.tsx"), "utf8");
    expect(layout).toMatch(/gateRedirect\(/);
    expect(layout).toMatch(/<Stack\.Screen name="login"/);
    expect(layout).not.toMatch(/OnboardingGate/);
  });
});

describe("Me tab label", () => {
  it("names the method, and the wallet in short", () => {
    expect(sessionLabel(makeSession("wallet", ADDRESS, NOW))).toBe("Signed in with your wallet 9xQe…VFin");
    expect(sessionLabel(makeSession("email", "Emb3dded", NOW))).toBe("Signed in with email");
    expect(sessionLabel(makeSession("google", "Emb3dded", NOW))).toBe("Signed in with Google");
    expect(sessionLabel(makeSession("apple", "Emb3dded", NOW))).toBe("Signed in with Apple");
  });

  it("keeps a Google or Apple session across a reload, and counts it as Plunko's embedded wallet", () => {
    for (const method of ["google", "apple"] as const) {
      const session = makeSession(method, "Emb3dded", NOW);
      expect(parseSession(serializeSession(session))).toEqual(session);
      expect(isEmbeddedSession(session)).toBe(true);
    }
    expect(isEmbeddedSession(makeSession("email", null, NOW))).toBe(true);
    expect(isEmbeddedSession(makeSession("wallet", ADDRESS, NOW))).toBe(false);
    expect(isEmbeddedSession(makeSession("preview", null, NOW))).toBe(false);
    expect(isEmbeddedSession(null)).toBe(false);
  });
});

describe("Sign-In-With-Solana", () => {
  const secret = ed25519.utils.randomPrivateKey();
  const address = getAddressDecoder().decode(ed25519.getPublicKey(secret));
  const payload = buildSignInPayload(makeNonce("1f2e3d4c-5b6a-7980-aabb-ccddeeff0011"), new Date(NOW));

  it("builds a message, not a transaction, with Plunko's domain, statement and nonce", () => {
    expect(payload).toMatchObject({ domain: "www.plunko.app", statement: "Sign in to Plunko", version: "1" });
    expect(payload.nonce).toMatch(/^[A-Za-z0-9]{8,32}$/);
    const text = buildSiwsMessage(address, payload);
    expect(text.split("\n")[0]).toBe("www.plunko.app wants you to sign in with your Solana account:");
    expect(text).toContain(`Nonce: ${payload.nonce}`);
    expect(text).toContain("Issued At: 2026-12-06T12:00:00.000Z");
  });

  it("accepts a real signature by the signing address", () => {
    const signedMessage = new TextEncoder().encode(buildSiwsMessage(address, payload));
    const signature = ed25519.sign(signedMessage, secret);
    expect(() => checkSignIn({ address, payload, signedMessage, signature })).not.toThrow();
  });

  it("refuses another address, another nonce, or a forged signature", () => {
    const signedMessage = new TextEncoder().encode(buildSiwsMessage(address, payload));
    const signature = ed25519.sign(signedMessage, secret);
    expect(() => checkSignIn({ address: ADDRESS, payload, signedMessage, signature })).toThrow(SignInCheckError);
    expect(() =>
      checkSignIn({ address, payload: { ...payload, nonce: "differentnonce1" }, signedMessage, signature }),
    ).toThrow(SignInCheckError);
    const forged = new Uint8Array(signature);
    forged[0] ^= 1;
    expect(() => checkSignIn({ address, payload, signedMessage, signature: forged })).toThrow(SignInCheckError);
  });

  it("reads both signed-payload shapes MWA wallets return", () => {
    const message = new TextEncoder().encode("hello");
    const signature = new Uint8Array(64).fill(7);
    expect(splitSignedPayload(message, signature)).toEqual(signature);
    expect(splitSignedPayload(message, new Uint8Array([...message, ...signature]))).toEqual(signature);
    expect(splitSignedPayload(message, new Uint8Array(10))).toBeNull();
  });

  it("explains a failure in plain categories", () => {
    expect(classifyWalletSignInError("Found no installed wallet that supports the mobile wallet protocol.", false)).toBe("no-wallet");
    expect(classifyWalletSignInError("User declined", false)).toBe("cancelled");
    expect(classifyWalletSignInError("anything", true)).toBe("check");
    expect(classifyWalletSignInError("socket closed unexpectedly", false)).toBe("cancelled");
  });
});

describe("wallet bytes the Seeker wallet returns", () => {
  it("decodes a base64-text signature and message before checking (Seeker wallet, 6 Dec)", async () => {
    const { walletBytes } = await import("../lib/wallet/siws");
    const raw = new Uint8Array(64).map((_, i) => i);
    const asText = new TextEncoder().encode(Buffer.from(raw).toString("base64"));
    expect(asText.length).toBe(88);
    expect(Array.from(walletBytes(asText, 64))).toEqual(Array.from(raw));
    const message = "plunkoai.vercel.app wants you to sign in with your Solana account:\nabc";
    const msgAsText = new TextEncoder().encode(Buffer.from(message).toString("base64"));
    expect(new TextDecoder().decode(walletBytes(msgAsText))).toBe(message);
  });
  it("leaves raw bytes alone", async () => {
    const { walletBytes } = await import("../lib/wallet/siws");
    const raw = new Uint8Array(64).fill(7);
    expect(walletBytes(raw, 64)).toBe(raw);
    const msg = new TextEncoder().encode("kobby wants you to sign in\nwith spaces");
    expect(walletBytes(msg)).toBe(msg);
  });
});
