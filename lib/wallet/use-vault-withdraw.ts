// One vault withdrawal, shared by Track and the Take money out screen: ask the server to prepare
// it (Kora paying the fee for the sign-in wallet), keep what was asked for so a stale quote can be
// prepared again, and keep a landed-and-matched withdrawal as a receipt. A wallet app goes through
// the relay too while it is on (founder, 11 Dec 2026). The review and the
// signature stay in VaultReview; this hook holds no transaction code of its own.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { refreshBalances } from "@/lib/data/balance-refresh";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { relayAsk } from "@/shared/fee-route";
import { retryPrepareSelfPaid, vaultWithdrawAsk, type VaultPart, type VaultRequest, type VaultWithdrawAsk } from "@/shared/vault";

export type WithdrawLanded = { usd: number | null; signature: string };

export function useVaultWithdraw(owner: string, part: VaultPart) {
  const utils = trpc.useUtils();
  const queryClient = useQueryClient();
  const wallet = useWallet();
  const { addReceipt } = useKobby();
  const prepare = trpc.kobby.vaultWithdrawPrepare.useMutation();
  const [request, setRequest] = useState<VaultRequest | null>(null);

  // Kora pays the fee only (the sign-in wallet, or a wallet app while the relay is on for it).
  const relayConfig = trpc.kobby.relayConfig.useQuery(undefined, { enabled: wallet.source === "wallet-app", staleTime: 60_000, retry: 1 });
  const withRelay = (input: VaultWithdrawAsk["input"]) => (relayAsk(wallet.source, relayConfig.data) ? { ...input, relay: true as const } : input);

  // A wallet app the server can't relay (no USDC account yet, relay gone): ask again, wallet paying.
  useEffect(() => {
    const asked = prepare.variables;
    if (asked?.relay && retryPrepareSelfPaid(wallet.source, prepare.data)) prepare.mutate({ ...asked, relay: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per prepared answer
  }, [prepare.data, wallet.source]);

  /** Prepare "all of it" or a dollar amount. False when the amount rounds to nothing. */
  const ask = (choice: { all: true } | { amountUsd: number }): boolean => {
    const built = vaultWithdrawAsk(owner, choice, part);
    if (!built) return false;
    setRequest(built.request);
    prepare.mutate(withRelay(built.input));
    return true;
  };

  const again = () => {
    if (request?.action !== "withdraw") return;
    ask(request.all || request.amountUsd === null ? { all: true } : { amountUsd: request.amountUsd });
  };

  const onLanded = () => void refreshBalances(queryClient, utils);

  /** Keep the receipt and say what arrived: the asked dollars, or the simulated amount for "all". */
  const onVerified = (signatures: string[]): WithdrawLanded => {
    const prepared = prepare.data;
    const usd =
      request?.action === "withdraw" && !request.all
        ? request.amountUsd
        : prepared?.ok && prepared.action === "withdraw" && prepared.expectedAtomic
          ? Number(prepared.expectedAtomic) / 1e6
          : null;
    const signature = signatures[signatures.length - 1] ?? "";
    addReceipt({ kind: "withdraw", part, usd, at: new Date().toISOString(), signature });
    return { usd, signature };
  };

  return { prepare, request, ask, again, onLanded, onVerified };
}
