import { describe, expect, it } from "vitest";

import { DEFAULT_NATIVE_API_BASE, pickConfiguredApiBase, resolveApiBaseUrl } from "../lib/_core/api-base";

describe("resolveApiBaseUrl", () => {
  it("is same-origin on web even when an absolute URL is configured", () => {
    expect(resolveApiBaseUrl("web", "https://api.example.test")).toBe("");
    expect(resolveApiBaseUrl("web", undefined)).toBe("");
  });

  it("uses the configured absolute URL on native, without a trailing slash", () => {
    expect(resolveApiBaseUrl("android", "https://kobby.example.test/")).toBe(
      "https://kobby.example.test",
    );
  });

  it("fails fast on native without an absolute URL", () => {
    expect(() => resolveApiBaseUrl("android", "")).toThrow(/EXPO_PUBLIC_API_BASE_URL/);
    expect(() => resolveApiBaseUrl("android", "/api")).toThrow(/EXPO_PUBLIC_API_BASE_URL/);
    // The eas.json placeholder must not ship as a real host.
    expect(() =>
      resolveApiBaseUrl("android", "https://REPLACE-WITH-YOUR-VERCEL-DOMAIN"),
    ).toThrow(/EXPO_PUBLIC_API_BASE_URL/);
  });
});

describe("resolveApiBaseUrl in local dev", () => {
  it("points Expo web on 8081 at the API on 3000 of the same host", () => {
    expect(
      resolveApiBaseUrl("web", "https://ignored.test", {
        protocol: "http:",
        hostname: "localhost",
        port: "8081",
      }),
    ).toBe("http://localhost:3000");
  });

  it("stays same-origin on any other port", () => {
    expect(
      resolveApiBaseUrl("web", undefined, { protocol: "https:", hostname: "kobby.app", port: "" }),
    ).toBe("");
  });
});

describe("pickConfiguredApiBase", () => {
  it("skips an empty extra value so the inlined env value is used (the blank-screen APK bug)", () => {
    expect(pickConfiguredApiBase(["", "https://plunkoai.vercel.app"])).toBe("https://plunkoai.vercel.app");
  });
  it("falls back to the deployed API when nothing is configured, instead of throwing at launch", () => {
    expect(pickConfiguredApiBase([undefined, ""])).toBe(DEFAULT_NATIVE_API_BASE);
    expect(resolveApiBaseUrl("android", pickConfiguredApiBase([undefined, undefined]))).toBe(DEFAULT_NATIVE_API_BASE);
  });
});
