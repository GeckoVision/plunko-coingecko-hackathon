import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { BALANCE_REFRESH, BALANCE_REFRESH_MS, bridgeAppFocus, refreshBalances } from "../lib/data/balance-refresh";

function fakeAppState() {
  const listeners = new Set<(state: string) => void>();
  return {
    listeners,
    emit: (state: string) => listeners.forEach((listener) => listener(state)),
    addEventListener: (_type: "change", listener: (state: string) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
}

function fakeFocusManager() {
  const seen: (boolean | undefined)[] = [];
  let teardown: (() => void) | null = null;
  return {
    seen,
    teardown: () => teardown?.(),
    setEventListener: (setup: (handleFocus: (focused?: boolean) => void) => () => void) => {
      teardown = setup((focused) => seen.push(focused));
    },
  };
}

describe("the wallet balance refreshes on its own (K9)", () => {
  it("re-reads every 30 s while the app is open, on return to the foreground, and never in the background", () => {
    expect(BALANCE_REFRESH_MS).toBe(30_000);
    expect(BALANCE_REFRESH).toMatchObject({ refetchInterval: 30_000, refetchOnWindowFocus: true, refetchIntervalInBackground: false });
  });

  it("maps AppState onto react-query's focus: active is focused, background and inactive are not", () => {
    const appState = fakeAppState();
    const manager = fakeFocusManager();
    bridgeAppFocus(appState, manager);
    appState.emit("background");
    appState.emit("active");
    appState.emit("inactive");
    expect(manager.seen).toEqual([false, true, false]);
    manager.teardown();
    expect(appState.listeners.size).toBe(0);
  });

  it("after a landing, reads the wallet's USDC, the vault positions and the wallet card again", async () => {
    const calls: string[] = [];
    const queryClient = { invalidateQueries: async (filters?: { queryKey?: readonly unknown[] }) => void calls.push(`query:${String(filters?.queryKey?.[0])}`) };
    const utils = {
      kobby: {
        portfolio: { invalidate: async () => void calls.push("portfolio") },
        vaultPosition: { invalidate: async () => void calls.push("vaultPosition") },
      },
    };
    await refreshBalances(queryClient as never, utils);
    expect(calls.sort()).toEqual(["portfolio", "query:track-funds", "vaultPosition"]);
  });

  it("every screen that shows the wallet balance uses the shared refresh, and the root installs the bridge", () => {
    const uses = ["components/kobby/money-header.tsx", "lib/data/use-goal-progress.ts", "components/kobby/sign-cards.tsx", "lib/data/use-portfolio.ts", "app/plan/track.tsx", "app/money/send.tsx"];
    for (const file of uses) expect(readFileSync(file, "utf8"), file).toContain("...BALANCE_REFRESH");
    // Track and Take money out refresh through the shared withdraw hook.
    for (const file of ["lib/wallet/use-vault-withdraw.ts", "app/plan/sign.tsx", "app/money/send.tsx"]) expect(readFileSync(file, "utf8"), file).toContain("refreshBalances(queryClient, utils)");
    expect(readFileSync("app/_layout.tsx", "utf8")).toContain("bridgeAppFocus(AppState)");
  });
});
