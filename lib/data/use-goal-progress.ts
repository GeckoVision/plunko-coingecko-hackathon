// The Goal tab's progress: the same readings Track makes (USDC read on this phone, the vault
// position from Plunko's server), under the same query keys, so the two screens share one cache.
// It only reads a wallet that is already connected; it never asks to connect.
import { useQuery } from "@tanstack/react-query";

import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { readWalletFunds, rpcFunds } from "@/lib/wallet/device-reads";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { putInUsd } from "@/shared/memory";
import { goalMemoryReading, goalProgress, goalSavedUsd, type GoalProgress } from "@/shared/plan";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";

export function useGoalProgress(): GoalProgress {
  const { state } = useKobby();
  const tr = useT();
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  const counts = state.currency === "USD" && state.target !== null;
  const funds = useQuery({
    queryKey: ["track-funds", owner],
    queryFn: () => readWalletFunds(rpcFunds, owner as string),
    enabled: Boolean(owner) && counts,
    ...BALANCE_REFRESH,
    retry: 1,
  });
  // Both parts, whatever today's plan says: a deposit made under an earlier plan is still money in
  // the plan, and Earnings reads both (same query keys, one cache).
  const position = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "steady" }, { enabled: Boolean(owner) && counts, ...BALANCE_REFRESH, retry: 1 });
  const higher = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "higher" }, { enabled: Boolean(owner) && counts, ...BALANCE_REFRESH, retry: 1 });
  const usdc = funds.data ? Number(funds.data.usdcAtomic) / 1e6 : null;
  const vaultUsd = position.data?.ok ? position.data.valueUsd : null;
  const higherUsd = higher.data?.ok ? higher.data.valueUsd : null;
  // Saved is what sits in the savings fund. The wallet's loose USDC is returned as walletUsd and
  // shown on its own line, never counted toward the goal.
  const saved = goalSavedUsd({ currency: state.currency, vaultUsd, higherUsd });
  const reading = funds.isError ? "error" : funds.isPending || position.isPending || higher.isPending ? "pending" : "ok";
  // The vault position read from Solana: a deposit even when this phone holds no receipt for it
  // (a restored session, a re-run onboarding). Null until both parts answered.
  const inVaults = owner && counts && !position.isPending && !higher.isPending ? (vaultUsd ?? 0) + (higherUsd ?? 0) : null;
  // With no wallet connected the ring shows what this phone last knew, with its date: never a bare 0%.
  const memory = { lastReading: goalMemoryReading(state.lastReading), putInUsd: putInUsd(state.receipts) };
  const progress = goalProgress({ currency: state.currency, target: state.target, owner, reading, saved, memory }, tr);
  return { ...progress, vaultUsd: inVaults, walletUsd: owner && counts ? usdc : null };
}
