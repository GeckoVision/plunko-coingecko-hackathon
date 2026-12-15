import { describe, expect, it } from "vitest";

import { PROXY_METHODS, proxySolanaRpc, type ProxyFetch } from "../server/services/solana-rpc-proxy";
import { pickMainnetRpc } from "../lib/wallet/types";

const ok = (payload: unknown, status = 200): ProxyFetch => async () => ({ status, text: async () => JSON.stringify(payload) });

describe("web RPC: where the build reads the chain", () => {
  it("a browser goes through Plunko's proxy, because the public RPC answers 403 to a browser Origin", () => {
    expect(pickMainnetRpc({ isBrowser: true, apiBase: "https://plunkoai.vercel.app/" })).toBe("https://plunkoai.vercel.app/api/solana-rpc");
    expect(pickMainnetRpc({ isBrowser: true, origin: "https://plunkoai.vercel.app" })).toBe("https://plunkoai.vercel.app/api/solana-rpc");
  });
  it("the phone keeps its own keyless RPC, and a configured URL always wins", () => {
    expect(pickMainnetRpc({ isBrowser: false, apiBase: "https://plunkoai.vercel.app" })).toBe("https://api.mainnet-beta.solana.com");
    expect(pickMainnetRpc({ isBrowser: true, configured: " https://rpc.example/ " })).toBe("https://rpc.example/");
  });
});

describe("web RPC proxy", () => {
  it("forwards one allowed call and returns the network's answer", async () => {
    const seen: string[] = [];
    const fetcher: ProxyFetch = async (url, init) => {
      seen.push(url, init.body);
      return { status: 200, text: async () => JSON.stringify({ jsonrpc: "2.0", id: 7, result: { value: 5 } }) };
    };
    const answer = await proxySolanaRpc({ jsonrpc: "2.0", id: 7, method: "getBalance", params: ["x"] }, { env: { SOLANA_RPC_URL: "https://rpc.example" }, fetch: fetcher });
    expect(answer).toEqual({ status: 200, body: { jsonrpc: "2.0", id: 7, result: { value: 5 } } });
    expect(seen[0]).toBe("https://rpc.example");
    expect(JSON.parse(seen[1])).toEqual({ jsonrpc: "2.0", id: 7, method: "getBalance", params: ["x"] });
  });

  it("refuses batches, unknown methods and odd shapes before any fetch", async () => {
    let calls = 0;
    const fetcher: ProxyFetch = async () => { calls += 1; return { status: 200, text: async () => "{}" }; };
    const deps = { env: {}, fetch: fetcher };
    for (const body of [[{ jsonrpc: "2.0", method: "getBalance" }], null, "x", { jsonrpc: "1.0", method: "getBalance" }, { jsonrpc: "2.0", method: "requestAirdrop", params: [] }, { jsonrpc: "2.0", method: "getProgramAccounts", params: [] }, { jsonrpc: "2.0", method: "getBalance", params: { a: 1 } }]) {
      expect((await proxySolanaRpc(body, deps)).status).toBe(400);
    }
    expect(calls).toBe(0);
    expect(PROXY_METHODS.has("getProgramAccounts")).toBe(false);
  });

  it("turns a network failure into a JSON-RPC error, never a crash", async () => {
    const down: ProxyFetch = async () => { throw new Error("boom"); };
    expect((await proxySolanaRpc({ jsonrpc: "2.0", id: 1, method: "getSlot" }, { env: {}, fetch: down })).status).toBe(504);
    expect((await proxySolanaRpc({ jsonrpc: "2.0", id: 1, method: "getSlot" }, { env: {}, fetch: ok("not json", 503) })).status).toBe(502);
  });
});
