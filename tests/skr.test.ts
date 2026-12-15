import { describe, expect, it } from "vitest";

import { RECIPIENT_INVALID, SKR_NOT_FOUND, SKR_UNREADABLE, isSkrName, readRecipientInput, resolveRecipient, reviewToLines, skrLine } from "../shared/skr";

const ADDRESS = "AD4HdH2aNKmBhA2viuFzwxDqLqwyfUfL3rq6SB9SFymS";
const OTHER = "3HrXPry37q5bcaa5C3m543bHLShpMxu7LF4KbRjBJN4i";
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

describe(".skr names in Send", () => {
  it("knows a .skr name from an address, a link, rubbish and nothing", () => {
    expect(isSkrName("ana.skr")).toBe(true);
    expect(isSkrName(" Ana.SKR ")).toBe(true);
    expect(isSkrName("ana.sol")).toBe(false);
    expect(isSkrName("a.b.skr")).toBe(false);
    expect(isSkrName(".skr")).toBe(false);
    expect(readRecipientInput(" Ana.skr ")).toEqual({ kind: "skr", name: "ana.skr" });
    expect(readRecipientInput(ADDRESS)).toEqual({ kind: "address", address: ADDRESS });
    expect(readRecipientInput(`solana:${ADDRESS}?amount=1`)).toEqual({ kind: "address", address: ADDRESS });
    expect(readRecipientInput("hello")).toEqual({ kind: "invalid" });
    expect(readRecipientInput("   ")).toEqual({ kind: "empty" });
  });

  it("uses an address as typed and never asks the resolver for it", async () => {
    let asked = 0;
    const out = await resolveRecipient({ kind: "address", address: ADDRESS }, async () => {
      asked += 1;
      return OTHER;
    });
    expect(out).toEqual({ ok: true, address: ADDRESS, name: null });
    expect(asked).toBe(0);
  });

  it("resolves a name to the owner's address", async () => {
    const out = await resolveRecipient({ kind: "skr", name: "ana.skr" }, async (name) => (name === "ana.skr" ? OTHER : null));
    expect(out).toEqual({ ok: true, address: OTHER, name: "ana.skr" });
  });

  it("refuses in a plain sentence when nobody holds the name, the lookup fails, or the answer isn't an address", async () => {
    expect(await resolveRecipient({ kind: "skr", name: "nobody.skr" }, async () => null)).toEqual({ ok: false, reason: SKR_NOT_FOUND("nobody.skr") });
    expect(
      await resolveRecipient({ kind: "skr", name: "wrapped.skr" }, async () => {
        throw new Error("wrapped as an NFT");
      }),
    ).toEqual({ ok: false, reason: SKR_UNREADABLE("wrapped.skr") });
    expect(await resolveRecipient({ kind: "skr", name: "odd.skr" }, async () => "not-an-address")).toEqual({ ok: false, reason: SKR_UNREADABLE("odd.skr") });
    expect(await resolveRecipient({ kind: "invalid" }, async () => OTHER)).toEqual({ ok: false, reason: RECIPIENT_INVALID });
    expect(SKR_NOT_FOUND("x.skr")).toContain("Nothing was sent.");
  });

  it("shows the name with the address it resolved to, and the review card always carries the address", () => {
    expect(skrLine("ana.skr", OTHER, short)).toBe("ana.skr → 3HrX…JN4i");
    expect(reviewToLines("ana.skr", OTHER, short)).toEqual(["To ana.skr", "3HrX…JN4i"]);
    expect(reviewToLines(null, OTHER, short)).toEqual(["To 3HrX…JN4i"]);
  });
});
