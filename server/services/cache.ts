type Entry<T> = { value: T; expiresAt: number };

// Keys include wallet addresses anyone can type, so the store must be bounded. A Map keeps
// insertion order; re-inserting on hit makes the first key the least recently used.
export const CACHE_MAX_ENTRIES = 5_000;

const store = new Map<string, Entry<unknown>>();

function remember(key: string, entry: Entry<unknown>): void {
  store.delete(key);
  store.set(key, entry);
  while (store.size > CACHE_MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

export async function cached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const existing = store.get(key) as Entry<T> | undefined;
  if (existing) {
    if (existing.expiresAt > now) {
      remember(key, existing);
      return existing.value;
    }
    store.delete(key);
  }
  const value = await loader();
  remember(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

export function cacheSize(): number {
  return store.size;
}

export function hasCached(key: string): boolean {
  return store.has(key);
}

export function clearCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
