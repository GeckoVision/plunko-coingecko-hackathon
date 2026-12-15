// The USDC mint's freeze authority, read by the phone itself from the chain (not through Plunko's
// server), shared by the Goal home's card and the "Who can freeze this?" screen under one key.
import { useQuery } from "@tanstack/react-query";

import { rpcAccountData } from "@/lib/wallet/device-reads";
import { readUsdcFreeze } from "@/shared/freeze";

export const USDC_FREEZE_KEY = ["usdc-freeze"] as const;

/** `live`: read again every time the caller mounts (the freeze screen); otherwise a 10-minute cache. */
export function useUsdcFreeze(live = false) {
  return useQuery({
    queryKey: USDC_FREEZE_KEY,
    queryFn: () => readUsdcFreeze(rpcAccountData),
    staleTime: live ? 0 : 10 * 60_000,
    refetchOnMount: live ? "always" : true,
    retry: 1,
  });
}
