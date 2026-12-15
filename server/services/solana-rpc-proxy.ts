/**
 * The web preview's Solana RPC. The public mainnet RPC refuses any request that carries a
 * browser Origin (403 "Access forbidden"), so a browser cannot read a wallet from it. The
 * phone keeps its own keyless RPC (an independent yardstick); only the web build comes here.
 *
 * This forwards ONE JSON-RPC call per request, and only the read methods the app uses plus
 * sendTransaction (a signed transaction is public: anyone may broadcast it, and Plunko's
 * server cannot change its bytes without breaking the signature). Nothing is stored or logged.
 */

export const SOLANA_RPC_PROXY_PATH = "/api/solana-rpc";

export const PROXY_METHODS: ReadonlySet<string> = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getBalance",
  "getTokenAccountBalance",
  "getTokenAccountsByOwner",
  "getLatestBlockhash",
  "getSignatureStatuses",
  "getSignaturesForAddress",
  "getTransaction",
  "getSlot",
  "getBlockHeight",
  "getEpochInfo",
  "getMinimumBalanceForRentExemption",
  "isBlockhashValid",
  "simulateTransaction",
  "sendTransaction",
]);

export type ProxyEnv = { SOLANA_RPC_URL?: string };
export type ProxyFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>;
export type ProxyAnswer = { status: number; body: unknown };

const upstream = (env: ProxyEnv) => env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

const refuse = (id: unknown, message: string): ProxyAnswer => ({
  status: 400,
  body: { jsonrpc: "2.0", id: typeof id === "string" || typeof id === "number" ? id : null, error: { code: -32600, message } },
});

/** One call in, one call out. Batches, unknown methods and odd shapes are refused before any fetch. */
export async function proxySolanaRpc(body: unknown, deps: { env: ProxyEnv; fetch: ProxyFetch; timeoutMs?: number }): Promise<ProxyAnswer> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return refuse(null, "One JSON-RPC call per request.");
  const call = body as Record<string, unknown>;
  if (call.jsonrpc !== "2.0" || typeof call.method !== "string") return refuse(call.id, "Not a JSON-RPC 2.0 call.");
  if (!PROXY_METHODS.has(call.method)) return refuse(call.id, `Method not allowed here: ${call.method.slice(0, 40)}`);
  if (call.params !== undefined && !Array.isArray(call.params)) return refuse(call.id, "params must be a list.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 15_000);
  try {
    const response = await deps.fetch(upstream(deps.env), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: call.id ?? 1, method: call.method, params: call.params ?? [] }),
      signal: controller.signal,
    });
    const text = await response.text();
    try {
      return { status: response.status >= 500 ? 502 : response.status, body: JSON.parse(text) };
    } catch {
      return { status: 502, body: { jsonrpc: "2.0", id: call.id ?? null, error: { code: -32603, message: "The network answered with something that was not JSON." } } };
    }
  } catch {
    return { status: 504, body: { jsonrpc: "2.0", id: call.id ?? null, error: { code: -32603, message: "The network did not answer in time." } } };
  } finally {
    clearTimeout(timer);
  }
}
