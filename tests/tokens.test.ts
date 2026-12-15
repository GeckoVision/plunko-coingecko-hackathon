import { describe, expect, it } from "vitest";

import { liveAuthority } from "../server/services/tokens";

describe("live mint authority", () => {
  it("reads a revoked authority on a parsed mint as switched off", () => {
    expect(liveAuthority(null)).toBe("none");
    expect(liveAuthority(undefined)).toBe("none");
    expect(liveAuthority("")).toBe("none");
  });

  it("keeps the authority address when it is set", () => {
    expect(liveAuthority("7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar")).toBe(
      "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar",
    );
  });
});
