import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";

import { createApp, type AppOptions } from "../server/_core/app";
import { NOW, signedCommitment, signedRequest, testWallet } from "./helpers/badge-fakes";

// The routes with the real dependencies. Nothing here reaches a network: with the switch off,
// or with no minter key in the environment, the service answers before its first RPC read.
let server: Server | null = null;
const saved = { ...process.env };

afterEach(async () => {
  for (const name of Object.keys(process.env)) if (name.startsWith("KOBBY_BADGE")) delete process.env[name];
  Object.assign(process.env, Object.fromEntries(Object.entries(saved).filter(([name]) => name.startsWith("KOBBY_BADGE"))));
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

const wallet = testWallet(8);
const post = (base: string, name: string, json: unknown) =>
  fetch(`${base}/api/trpc/kobby.${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ json }) });
const mintBody = () => ({ wallet: wallet.address, kind: "goal-signed", request: signedRequest(wallet, "goal-signed", NOW), commitment: signedCommitment(wallet) });

describe("kobby.badgeStatus and kobby.badgeMint", () => {
  it("switch off: status says off and mint is paused", async () => {
    process.env.KOBBY_BADGES_ENABLED = "off";
    const base = await start();
    const status = await (await post(base, "badgeStatus", { wallet: wallet.address })).json();
    expect(status.result.data.json).toEqual({ enabled: false, cluster: "devnet", badges: [] });
    const mint = await (await post(base, "badgeMint", mintBody())).json();
    expect(mint.result.data.json.state).toBe("paused");
  });

  it("switch on with no minter key: paused, and the answer carries no setting names or values", async () => {
    process.env.KOBBY_BADGES_ENABLED = "on";
    const base = await start();
    const status = await (await post(base, "badgeStatus", { wallet: wallet.address })).text();
    expect(JSON.parse(status).result.data.json).toEqual({ enabled: true, cluster: "devnet", badges: [{ kind: "goal-signed", state: "paused" }] });
    const mint = await (await post(base, "badgeMint", mintBody())).text();
    expect(JSON.parse(mint).result.data.json.state).toBe("paused");
    expect(status + mint).not.toMatch(/KOBBY_|MINTER|SECRET/);
    // With no wallet the app still learns that badges are on.
    const bare = await (await post(base, "badgeStatus", {})).json();
    expect(bare.result.data.json).toEqual({ enabled: true, cluster: "devnet", badges: [] });
  });

  it("refuses a malformed wallet, an unknown badge kind and extra fields before any service runs", async () => {
    const base = await start();
    expect((await post(base, "badgeStatus", { wallet: "2".repeat(32) })).status).toBe(400);
    expect((await post(base, "badgeMint", { ...mintBody(), kind: "vault-saver" })).status).toBe(400);
    expect((await post(base, "badgeMint", { ...mintBody(), request: { message: "x", signature: "bad" } })).status).toBe(400);
    expect((await post(base, "badgeMint", { ...mintBody(), owner: wallet.address })).status).toBe(400);
  });

  it("puts badgeMint on the strict per-IP limit", async () => {
    const base = await start({ generalPerMinute: 100, claimPerMinute: 2 });
    expect((await post(base, "badgeMint", { wallet: "bad" })).status).toBe(400);
    expect((await post(base, "badgeMint", { wallet: "bad" })).status).toBe(400);
    expect((await post(base, "badgeMint", { wallet: "bad" })).status).toBe(429);
    expect((await post(base, "badgeStatus", {})).status).toBe(200);
  });
});
