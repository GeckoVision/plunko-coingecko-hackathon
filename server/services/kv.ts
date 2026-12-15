// The small key-value store: Upstash Redis over its REST API (the Vercel Marketplace sets the
// variables). One POST per command. The token is read from the environment and never returned,
// logged or thrown: every failure is the same plain KvError.

export type KvEnv = {
  KV_REST_API_URL?: string;
  KV_REST_API_TOKEN?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  NODE_ENV?: string;
};

export type KvFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; text(): Promise<string> }>;

export type KvDeps = { env: KvEnv; fetch: KvFetch };

export class KvError extends Error {
  constructor() {
    super("The store could not be reached.");
  }
}

type KvConfig = { url: string; token: string };

function kvConfig(env: KvEnv): KvConfig | null {
  const url = (env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL)?.trim();
  const token = (env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  // https only, except the local stand-in (scripts/dev-kv.mjs) on this machine during `pnpm dev`.
  const localDev = env.NODE_ENV === "development" && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url ?? "");
  if (!url || !token || !(url.startsWith("https://") || localDev)) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

export function kvReady(env: KvEnv): boolean {
  return kvConfig(env) !== null;
}

export async function kvCall(deps: KvDeps, command: (string | number)[]): Promise<unknown> {
  const config = kvConfig(deps.env);
  if (!config) throw new KvError();
  let response: { status: number; text(): Promise<string> };
  try {
    response = await deps.fetch(config.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command.map(String)),
    });
  } catch {
    throw new KvError();
  }
  if (response.status !== 200) throw new KvError();
  try {
    return (JSON.parse(await response.text()) as { result?: unknown }).result ?? null;
  } catch {
    throw new KvError();
  }
}

export function defaultKvDeps(): KvDeps {
  return { env: process.env as KvEnv, fetch: (url, init) => fetch(url, init) };
}
