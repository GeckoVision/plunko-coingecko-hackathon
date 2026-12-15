import { focusManager, type QueryClient } from "@tanstack/react-query";

/**
 * The wallet balance reads itself again: when the app comes back to the foreground, every 30 s
 * while the app is open, and after a send, deposit or withdraw lands. Nothing polls while the
 * app is in the background: react-query pauses `refetchInterval` while its focusManager says
 * unfocused, and on a phone only the AppState bridge below tells it so.
 */
export const BALANCE_REFRESH_MS = 30_000;

export const BALANCE_REFRESH = {
  staleTime: BALANCE_REFRESH_MS,
  refetchInterval: BALANCE_REFRESH_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
} as const;

type AppStateLike = {
  addEventListener: (type: "change", listener: (state: string) => void) => { remove: () => void };
};
type FocusManagerLike = {
  setEventListener: (setup: (handleFocus: (focused?: boolean) => void) => () => void) => void;
};

/** React Native has no window focus: map AppState onto react-query's focusManager. Call once. */
export function bridgeAppFocus(appState: AppStateLike, manager: FocusManagerLike = focusManager): void {
  manager.setEventListener((handleFocus) => {
    const subscription = appState.addEventListener("change", (state) => handleFocus(state === "active"));
    return () => subscription.remove();
  });
}

type InvalidatesAll = { invalidate: () => Promise<unknown> };
export type BalanceUtils = { kobby: { portfolio: InvalidatesAll; vaultPosition: InvalidatesAll } };

/** After something landed: the wallet's USDC, the vault positions and the wallet card read again. */
export async function refreshBalances(queryClient: Pick<QueryClient, "invalidateQueries">, utils: BalanceUtils): Promise<void> {
  await Promise.all([queryClient.invalidateQueries({ queryKey: ["track-funds"] }), utils.kobby.vaultPosition.invalidate(), utils.kobby.portfolio.invalidate()]);
}
