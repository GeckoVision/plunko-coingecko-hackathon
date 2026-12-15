import { afterEach, describe, expect, it } from "vitest";
import type { Server } from "node:http";

import { createApp, type AppOptions } from "../server/_core/app";
import { base58ByteLength, solanaAddress, solanaSignature } from "../server/routers/validation";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  server = null;
});

async function start(options: AppOptions = {}): Promise<string> {
  server = createApp(options).listen(0);
  await new Promise<void>((resolve) => server?.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing test port");
  return `http://127.0.0.1:${address.port}`;
}

const WALLET = "Eqe1TL2D4Dj6aYJHrVxF4vuHmSMyGwQQSQRurwGP1Rwm";
const SIGNATURE =
  "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

describe("input validation", () => {
  it("accepts a 32-byte address and a 64-byte signature", () => {
    expect(base58ByteLength(WALLET)).toBe(32);
    expect(solanaAddress.safeParse(WALLET).success).toBe(true);
    expect(base58ByteLength(SIGNATURE)).toBe(64);
    expect(solanaSignature.safeParse(SIGNATURE).success).toBe(true);
  });

  it("rejects base58 of the wrong length and non-base58 text", () => {
    // 32 to 44 base58 characters can still decode to 24 or 33 bytes.
    expect(solanaAddress.safeParse("2".repeat(32)).success).toBe(false);
    expect(solanaAddress.safeParse("z".repeat(44)).success).toBe(false);
    expect(solanaAddress.safeParse(`${WALLET.slice(0, 43)}0`).success).toBe(false);
    expect(solanaSignature.safeParse(WALLET).success).toBe(false);
  });
});

describe("API app", () => {
  it("answers health", async () => {
    const base = await start();
    const response = await fetch(`${base}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  });

  it("refuses a JSON body over 16kb", async () => {
    const base = await start();
    const response = await fetch(`${base}/api/trpc/kobby.claimPrepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ padding: "x".repeat(20_000) }),
    });
    expect(response.status).toBe(413);
  });

  it("rejects a malformed wallet before any service runs", async () => {
    const base = await start();
    const input = encodeURIComponent(JSON.stringify({ json: { wallet: "2".repeat(32) } }));
    const response = await fetch(`${base}/api/trpc/kobby.portfolio?input=${input}`);
    expect(response.status).toBe(400);
  });

  it("accepts queries as POST so a wallet address stays out of the URL", async () => {
    const base = await start();
    const post = (name: string, json: unknown) =>
      fetch(`${base}/api/trpc/kobby.${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ json }),
      });
    expect((await post("catalog", undefined)).status).toBe(200);
    expect((await post("portfolio", { wallet: "2".repeat(32) })).status).toBe(400);
  });

  it("rate-limits claim preparation separately from other calls", async () => {
    const base = await start({ generalPerMinute: 100, claimPerMinute: 2 });
    const claim = () =>
      fetch(`${base}/api/trpc/kobby.claimPrepare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ json: { protocol: "DLMM", owner: "bad", pool: "bad", position: "bad" } }),
      });
    expect((await claim()).status).toBe(400);
    expect((await claim()).status).toBe(400);
    expect((await claim()).status).toBe(429);
    // Other procedures still answer.
    expect((await fetch(`${base}/api/trpc/kobby.catalog`)).status).toBe(200);
  });

  it("puts swap, open and close preparation on the same strict limit as claims", async () => {
    const base = await start({ generalPerMinute: 100, claimPerMinute: 3 });
    const post = (name: string) =>
      fetch(`${base}/api/trpc/kobby.${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ json: { owner: "bad" } }),
      });
    expect((await post("swapPrepare")).status).toBe(400);
    expect((await post("positionOpenPrepare")).status).toBe(400);
    expect((await post("positionClosePrepare")).status).toBe(400);
    expect((await post("swapPrepare")).status).toBe(429);
    expect((await fetch(`${base}/api/trpc/kobby.catalog`)).status).toBe(200);
  });

  it("rate-limits the whole API per IP", async () => {
    const base = await start({ generalPerMinute: 2 });
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    expect((await fetch(`${base}/api/health`)).status).toBe(429);
  });
});
