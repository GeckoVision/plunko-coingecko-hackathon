// The connected wallet's USDC, in dollars, from the same read Track, Goal and Sign make (one
// cache under "track-funds"). Null while there is no wallet, while it is read, or when the read
// failed: an unread wallet is never treated as empty.
import { useQuery } from "@tanstack/react-query";

import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";
import { readWalletFunds, rpcFunds } from "@/lib/wallet/device-reads";
import { useWallet } from "@/lib/wallet/wallet-provider";

export function useWalletUsdc(): { usdc: number | null; settled: boolean } {
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  const funds = useQuery({ queryKey: ["track-funds", owner], queryFn: () => readWalletFunds(rpcFunds, owner as string), enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const usdc = owner && funds.data ? Number(funds.data.usdcAtomic) / 1e6 : null;
  // Settled: no wallet to read, or the read has answered (with dollars or an error).
  return { usdc, settled: !owner || !funds.isPending };
}
