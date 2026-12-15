import { afterEach, describe, expect, it, vi } from "vitest";

import { UserFacingError, publicErrorMessage, redactForLog } from "../server/_core/errors";

afterEach(() => vi.restoreAllMocks());

describe("publicErrorMessage", () => {
  it("never returns upstream text and logs it without the URL", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const upstream = new Error(
      "failed to get info about account: fetch failed https://rpc.example.test/?api-key=SECRET123",
    );
    const message = publicErrorMessage(upstream, "Live data couldn't be read.", "test");
    expect(message).toBe("Live data couldn't be read.");
    const logged = warn.mock.calls.map((call) => call.join(" ")).join("\n");
    expect(logged).toContain("failed to get info about account");
    expect(logged).not.toContain("SECRET123");
    expect(logged).not.toContain("rpc.example.test");
  });

  it("passes through a message Plunko wrote for the user", () => {
    const message = publicErrorMessage(
      new UserFacingError("tokenNotMint"),
      "generic",
      "test",
    );
    expect(message).toBe("That address is not a token mint. It may be a wallet or a token account.");
  });

  it("redacts a bare key parameter", () => {
    expect(redactForLog("bad request api_key=abc&x=1")).toBe("bad request api_key=[redacted]&x=1");
  });
});
