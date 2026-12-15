import type { FetchLike } from "./trade-price";

/**
 * Kamino's public API, keyless, on one fixed host. Reads (vault metrics, allocations, reserve
 * metrics) and the KTX transaction builder go through here, with a timeout and a JSON shape
 * check. Nothing the caller passes can change the host.
 */

export const KAMINO_API_BASE = "https://api.kamino.finance";
export const KAMINO_TIMEOUT_MS = 8_000;

export class KaminoApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

export type KaminoFetch = FetchLike;

const SAFE_PATH = /^\/[A-Za-z0-9/_-]+$/;

function urlFor(path: string): string {
  // A path, never a URL: the host is fixed here.
  if (!SAFE_PATH.test(path) || path.includes("//")) throw new KaminoApiError("Plunko refused an unexpected Kamino path.");
  return `${KAMINO_API_BASE}${path}`;
}

async function request(fetch: KaminoFetch, path: string, init: Parameters<KaminoFetch>[1], what: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), KAMINO_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetch(urlFor(path), { ...init, signal: controller.signal });
    } catch (error) {
      if (error instanceof KaminoApiError) throw error;
      throw new KaminoApiError(`Kamino ${what} did not answer in time.`);
    }
    if (!response.ok) throw new KaminoApiError(`Kamino ${what} answered ${response.status}.`, response.status);
    try {
      return await response.json();
    } catch {
      throw new KaminoApiError(`Kamino ${what} returned something that isn't JSON.`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export function kaminoGet(fetch: KaminoFetch, path: string, what: string): Promise<unknown> {
  return request(fetch, path, { headers: { accept: "application/json" } }, what);
}

export function kaminoPost(fetch: KaminoFetch, path: string, body: Record<string, unknown>, what: string): Promise<unknown> {
  return request(
    fetch,
    path,
    { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body) },
    what,
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A field Kamino sends as a decimal string (sometimes a number); throws when missing or unreadable. */
export function decimalField(record: Record<string, unknown>, key: string, what: string): string {
  const value = record[key];
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  if (typeof text !== "string" || !/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(text.trim())) {
    throw new KaminoApiError(`Kamino ${what} has no readable ${key}.`);
  }
  return text.trim();
}

export function numberField(record: Record<string, unknown>, key: string, what: string): number {
  const value = Number(decimalField(record, key, what));
  if (!Number.isFinite(value)) throw new KaminoApiError(`Kamino ${what} has no readable ${key}.`);
  return value;
}
