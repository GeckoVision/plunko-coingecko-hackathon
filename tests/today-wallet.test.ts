import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  WALLET_CARD_ROUTE,
  connectedCardLines,
  plainWalletError,
  resolveOwner,
  shortWallet,
  walletCardState,
} from "../lib/wallet/today-wallet";
import { DEFAULT_WALLET } from "../lib/wallet/types";

const REAL = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

function read(file: string): string {
  return readFileSync(join(__dirname, "..", file), "utf8");
}

describe("Today wallet card", () => {
  it("opens the positions list", () => {
    expect(WALLET_CARD_ROUTE).toBe("/pools");
    expect(read("components/kobby/wallet-card.tsx")).toMatch(/router\.push\(WALLET_CARD_ROUTE\)/);
  });

  it("follows the connected wallet only", () => {
    expect(walletCardState({ mode: "wallet", address: REAL })).toBe("connected");
    expect(walletCardState({ mode: "wallet", address: null })).toBe("connect");
    expect(walletCardState({ mode: "preview", address: null })).toBe("lookup");
    expect(walletCardState({ mode: "preview", address: REAL })).toBe("lookup");
  });

  it("never reads the saved build wallet", () => {
    for (const file of ["components/kobby/wallet-card.tsx", "app/(tabs)/me.tsx"]) {
      expect(read(file), file).not.toMatch(/DEFAULT_WALLET/);
    }
    // Me leads with the savings plan, not "Total in pools" (11 Dec 2026); pools live under Advanced.
    expect(read("app/(tabs)/me.tsx")).toMatch(/<SavingsPlanCard \/>/);
    expect(read("app/(tabs)/me.tsx")).not.toMatch(/<WalletCard \/>/);
    expect(read("app/(tabs)/index.tsx")).not.toMatch(/<WalletCard \/>/);
  });

  it("never says Demo next to a real wallet", () => {
    for (const file of ["components/kobby/wallet-card.tsx", "app/(tabs)/me.tsx"]) {
      expect(read(file), file).not.toMatch(/demo/i);
    }
    const lines = connectedCardLines(REAL, {
      totalValueUsd: 120.5,
      totalComplete: true,
      totalUnclaimedFeesUsd: 1.25,
      positionCount: 2,
    });
    expect(Object.values(lines).join(" ")).not.toMatch(/demo/i);
  });

  it("shows the short wallet, total, count and fees", () => {
    expect(shortWallet(REAL)).toBe("9xQe…VFin");
    const lines = connectedCardLines(REAL, {
      totalValueUsd: 120.5,
      totalComplete: true,
      totalUnclaimedFeesUsd: 1.25,
      positionCount: 1,
    });
    expect(lines.wallet).toBe("Connected · 9xQe…VFin");
    expect(lines.detail).toMatch(/^1 position · fees waiting /);
    const partial = connectedCardLines(REAL, {
      totalValueUsd: 50,
      totalComplete: false,
      totalUnclaimedFeesUsd: null,
      positionCount: 3,
    });
    expect(partial.total).toMatch(/^At least /);
    expect(partial.detail).toMatch(/3 positions · fees waiting Can't tell/);
  });

  it("puts wallet errors in plain words", () => {
    expect(plainWalletError(null)).toBeNull();
    expect(plainWalletError("Wallet connection was cancelled. Nothing changed.")).toMatch(/cancelled/);
    expect(plainWalletError("SolanaMobileWalletAdapterError: ERROR_WALLET_NOT_FOUND")).not.toMatch(/Error/);
  });
});

describe("position and claim owner", () => {
  it("uses the connected wallet, not the saved one, when no owner is named", () => {
    expect(resolveOwner(undefined, REAL)).toBe(REAL);
    expect(resolveOwner("", REAL)).toBe(REAL);
  });

  it("keeps a looked-up owner", () => {
    expect(resolveOwner("LookedUp1111111111111111111111111111111111", REAL)).toBe(
      "LookedUp1111111111111111111111111111111111",
    );
  });

  it("falls back to the saved wallet only with nothing connected", () => {
    expect(resolveOwner(undefined, null)).toBe(DEFAULT_WALLET);
  });

  it("is what the position, claim and pools screens use", () => {
    for (const file of ["app/position/[protocol]/[address].tsx", "app/claim/[protocol]/[pool]/[position].tsx", "app/pools.tsx"]) {
      expect(read(file), file).toMatch(/resolveOwner\(/);
    }
  });
});
