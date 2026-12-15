import { afterEach, describe, expect, it, vi } from "vitest";

import { CACHE_MAX_ENTRIES, cacheSize, cached, clearCache, hasCached } from "../server/services/cache";

afterEach(() => {
  clearCache();
  vi.useRealTimers();
});

describe("cache", () => {
  it("never holds more than the cap and evicts the least recently used", async () => {
    await cached("keep", 60_000, async () => 1);
    for (let index = 0; index < CACHE_MAX_ENTRIES - 1; index += 1) {
      await cached(`k${index}`, 60_000, async () => index);
    }
    // Touch "keep" so k0 becomes the oldest.
    await cached("keep", 60_000, async () => 2);
    await cached("overflow", 60_000, async () => 3);
    expect(cacheSize()).toBe(CACHE_MAX_ENTRIES);
    expect(hasCached("keep")).toBe(true);
    expect(hasCached("k0")).toBe(false);
  });

  it("drops an expired entry and reloads it", async () => {
    vi.useFakeTimers();
    const loader = vi.fn(async () => "value");
    await cached("a", 1_000, loader);
    vi.advanceTimersByTime(1_001);
    await cached("a", 1_000, loader);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(cacheSize()).toBe(1);
  });
});
