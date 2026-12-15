import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { webOAuthReturn } from "../shared/oauth-callback";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("web sign-in (founder, 11 Dec 2026)", () => {
  it("reads which provider the page came back from, and nothing else", () => {
    expect(webOAuthReturn("?code=abcdef1234&flow_id=flow-12345678&provider_type=google")).toBe("google");
    expect(webOAuthReturn("?code=abcdef1234&flow_id=flow-12345678&provider_type=github")).toBeNull();
    expect(webOAuthReturn("?error=access_denied")).toBeNull();
    expect(webOAuthReturn("")).toBeNull();
    expect(webOAuthReturn("?code=bad code&flow_id=flow-12345678&provider_type=google")).toBeNull();
  });

  it("the web login offers Google and email before the browser wallets", () => {
    const login = read("components/kobby/login-options.tsx");
    // The wallet card is built above the return; what matters is where it renders.
    expect(login.indexOf("wallets.map(")).toBeGreaterThan(0);
    const social = login.indexOf("<SocialSignIn />");
    const email = login.indexOf("<EmailSignIn />");
    const wallets = login.indexOf("{walletOptions}", email);
    expect(social).toBeGreaterThan(0);
    expect(email).toBeGreaterThan(social);
    expect(wallets).toBeGreaterThan(email);
  });

  it("the web login puts \"Look around first\" before the wallet disclosure", () => {
    const login = read("components/kobby/login-options.tsx");
    const signedIn = login.slice(login.lastIndexOf("<SocialSignIn />"));
    const preview = signedIn.indexOf("<PreviewSignIn />");
    const more = signedIn.indexOf("<AdvancedDisclosure title={LOGIN_COPY.more.title}>");
    expect(signedIn.indexOf("<EmailSignIn />")).toBeLessThan(preview);
    expect(preview).toBeGreaterThan(0);
    expect(more).toBeGreaterThan(preview);
    // The browser wallets are still reachable, inside the disclosure.
    expect(signedIn.indexOf("{walletOptions}")).toBeGreaterThan(more);
  });

  it("the web build mounts CDP and finishes a Google return", () => {
    const providers = read("src/features/core/data-access/app-providers.web.tsx");
    expect(providers).toMatch(/CDPHooksProvider/);
    expect(providers).toMatch(/WebOAuthFinish/);
    expect(providers).not.toMatch(/cdpConfigured = false/);
  });

  it("a Google or email user on the web sends through the Plunko relay, like the phone", () => {
    const wallet = read("lib/wallet/wallet-provider.tsx");
    expect(wallet).toMatch(/relaySendWithTables\(/);
    expect(wallet).toMatch(/resolveWallet\(/);
  });
});
