import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { makeSession } from "../lib/state/session";
import { connectedCardLines } from "../lib/wallet/today-wallet";
import { PLUNKO_WALLET_SIGN_SOON, resolveWallet } from "../lib/wallet/wallet-source";

const APP = "6xsTPvQJ7yLwJkLrW3cz8bU8vA1nLqgqdP3c9q6rMiZ";
const CDP = "5bc6dhr3kUekB6MtdC2ams5YvHiwfJQetAzVnLNwA6tL";
const NOW = Date.parse("2026-12-11T12:00:00Z");
const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("resolveWallet", () => {
  it("shows the wallet Coinbase made at a Google or email sign-in when no wallet app is connected", () => {
    for (const method of ["google", "email", "apple"] as const) {
      expect(resolveWallet({ appAddress: null, session: makeSession(method, CDP, NOW), now: NOW })).toEqual({ address: CDP, source: "plunko" });
    }
  });

  it("a connected wallet app wins over the sign-in wallet", () => {
    expect(resolveWallet({ appAddress: APP, session: makeSession("google", CDP, NOW), now: NOW })).toEqual({ address: APP, source: "wallet-app" });
  });

  it("a wallet-app session without a connection, no session, or an expired one shows nothing", () => {
    expect(resolveWallet({ appAddress: null, session: makeSession("wallet", APP, NOW), now: NOW })).toEqual({ address: null, source: null });
    expect(resolveWallet({ appAddress: null, session: null, now: NOW })).toEqual({ address: null, source: null });
    expect(resolveWallet({ appAddress: null, session: makeSession("google", CDP, NOW), now: NOW + 400 * 86_400_000 })).toEqual({ address: null, source: null });
  });

  it("the card names the sign-in wallet as Plunko's, not as a connected app", () => {
    const data = { totalValueUsd: 0, totalComplete: true, totalUnclaimedFeesUsd: 0, positionCount: 0 };
    expect(connectedCardLines(CDP, data, "plunko").wallet).toBe("Your Plunko wallet · 5bc6…A6tL");
    expect(connectedCardLines(APP, data).wallet).toMatch(/^Connected · /);
  });

  it("the phone's wallet provider reads the sign-in wallet and signs with it only through the fee relay, refusing without CDP", () => {
    const provider = read("lib/wallet/wallet-provider.native.tsx");
    expect(provider).toMatch(/resolveWallet\(\{ appAddress, session \}\)/);
    expect(provider).toMatch(/if \(!account && source === "plunko" && address\)/);
    expect(provider).toMatch(/if \(!cdp\) throw new TradeRefusal\(PLUNKO_WALLET_SIGN_SOON\)/);
    expect(provider).toMatch(/relaySendWithTables\(/);
    expect(PLUNKO_WALLET_SIGN_SOON).toMatch(/Nothing was sent\.$/);
  });
});
