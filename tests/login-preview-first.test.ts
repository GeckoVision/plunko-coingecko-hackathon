import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LOGIN_COPY } from "../shared/login-copy";
import { ONBOARDING_COPY, isSeekerDevice, showSeekerNote } from "../shared/onboarding";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

// UX review and phone test, 11 Dec 2026: explain the app before any crypto talk.
describe("login: the app first, the wallets last", () => {
  it("shows the value line under the headline, before any way in", () => {
    const login = read("app/login.tsx");
    expect(login.indexOf("{LOGIN_COPY.lead}")).toBeGreaterThan(login.indexOf("loginHeadline(state.goalName)"));
    expect(login.indexOf("{LOGIN_COPY.lead}")).toBeLessThan(login.indexOf("<LoginOptions />"));
  });

  it("on the phone: the steps come from loginOrder, and the iOS disclosure still holds the wallet under its explanation", () => {
    // Order itself is pinned in tests/login-seeker-wallet.test.ts (Android: wallet open after Google).
    const native = read("components/kobby/login-options.native.tsx");
    const tail = native.slice(native.indexOf("loginOrder(Platform.OS)"));
    expect(tail.indexOf("<SocialSignIn")).toBeGreaterThan(0);
    expect(tail.indexOf("<EmailSignIn")).toBeGreaterThan(0);
    expect(tail.indexOf("<PreviewSignIn")).toBeGreaterThan(0);
    const more = tail.indexOf("<AdvancedDisclosure title={LOGIN_COPY.more.title}>");
    expect(more).toBeGreaterThan(0);
    expect(tail.indexOf("{LOGIN_COPY.more.body}", more)).toBeGreaterThan(more);
    expect(tail.indexOf("{walletCard}", more)).toBeGreaterThan(more);
    expect(native).toMatch(/label=\{busy \? LOGIN_COPY\.wallet\.busy : seeker \? LOGIN_COPY\.wallet\.seeker\.button : LOGIN_COPY\.wallet\.button\}/);
  });

  it("keeps the wallet first and open when the build has no Google or email", () => {
    const native = read("components/kobby/login-options.native.tsx");
    expect(native).toMatch(/if \(!cdpConfigured\) \{\s*return \(\s*<>\s*\{walletCard\}\s*<PreviewSignIn \/>/);
    const web = read("components/kobby/login-options.tsx");
    expect(web).toMatch(/if \(!cdpConfigured\) \{\s*return \(\s*<>\s*\{walletOptions\}\s*<PreviewSignIn \/>/);
  });

  it("the preview button is labelled Look around first and signs in as the preview", () => {
    const preview = read("components/kobby/preview-sign-in.tsx");
    expect(preview).toMatch(/label=\{copy\.button\}/);
    expect(preview).toMatch(/useCopy\(\)\.login\.preview/);
    expect(preview).toMatch(/signIn\("preview", null\)/);
    expect(LOGIN_COPY.preview.button).toBe("Look around first");
  });
});

describe("onboarding: no stale wallet promise", () => {
  it("drops 'No wallet until the last step': sign-in comes first now", () => {
    expect(ONBOARDING_COPY.startNote).toBe("About a minute.");
    expect(read("shared/onboarding.ts")).not.toMatch(/No wallet until the last step/);
  });

  it("names the Seed Vault only on a Seeker signed in with a wallet app", () => {
    expect(isSeekerDevice("android", { Brand: "solanamobile", Manufacturer: "Solana Mobile Inc.", Model: "Seeker" })).toBe(true);
    expect(isSeekerDevice("android", { Model: "Seeker" })).toBe(true);
    expect(isSeekerDevice("android", { Brand: "samsung", Manufacturer: "samsung", Model: "SM-A546E" })).toBe(false);
    expect(isSeekerDevice("android", null)).toBe(false);
    expect(isSeekerDevice("ios", { Model: "Seeker" })).toBe(false);
    expect(isSeekerDevice("web", undefined)).toBe(false);
    expect(showSeekerNote(true, "wallet")).toBe(true);
    for (const method of ["google", "apple", "email", "preview", null, undefined]) expect(showSeekerNote(true, method), String(method)).toBe(false);
    expect(showSeekerNote(false, "wallet")).toBe(false);
    const screen = read("app/onboarding.tsx");
    expect(screen).toMatch(/showSeekerNote\(isSeekerDevice\(Platform\.OS, /);
    expect(screen).toMatch(/\{seekerNote \? <Text[^>]*>\{COPY\.seekerNote\}/);
    expect(screen).not.toMatch(/Platform\.OS === "android" \? <Text[^>]*>\{COPY\.seekerNote\}/);
  });
});
