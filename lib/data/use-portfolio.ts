import { useEffect, useState } from "react";

import { trpc } from "@/lib/trpc";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";

export type PortfolioStatus = "loading" | "live" | "error";

export const PORTFOLIO_TIMEOUT_MS = 10_000;

/** Pure state machine so the timeout and error rules can be tested. */
export function portfolioStatus(input: {
  hasData: boolean;
  isFetching: boolean;
  isError: boolean;
  timedOut: boolean;
}): PortfolioStatus {
  if (input.hasData) return "live";
  if (input.isError || input.timedOut) return "error";
  return "loading";
}

export function usePortfolio(wallet: string, enabled: boolean) {
  const query = trpc.kobby.portfolio.useQuery(
    { wallet },
    { enabled, ...BALANCE_REFRESH, retry: 1 },
  );
  const [timedOut, setTimedOut] = useState(false);
  // Bumped by retry(): a retry must restart the timeout window, or a second slow read
  // would show the error again the moment the old timer fired.
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    setTimedOut(false);
    if (!enabled) return;
    const id = setTimeout(() => setTimedOut(true), PORTFOLIO_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [wallet, enabled, query.dataUpdatedAt, retryNonce]);

  const status = portfolioStatus({
    hasData: Boolean(query.data),
    isFetching: query.isFetching,
    isError: query.isError,
    timedOut,
  });

  return {
    status,
    data: query.data,
    retry: () => {
      setTimedOut(false);
      setRetryNonce((n) => n + 1);
      void query.refetch();
    },
  };
}
