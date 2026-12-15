import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { Button, Card, Eyebrow, K, Metric, Wordmark } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";
import { trpc } from "@/lib/trpc";
import { readWalletFunds, rpcFunds } from "@/lib/wallet/device-reads";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { useT } from "@/lib/i18n/use-copy";
import { earningsSummary, plunkoRead, signedMoney, signedPct, type PartRow, type Tone } from "@/shared/earnings";
import type { Tr } from "@/shared/i18n/catalog";
import { formatAmount, formatPercent } from "@/shared/i18n/format";
import { PLAN_ROUTES } from "@/shared/plan";

function toneColor(tone: Tone): string {
  return tone === "gain" ? K.good : tone === "loss" ? K.destructive : K.secondary;
}

function PartCard({ row, t }: { row: PartRow; t: Tr }) {
  const EARNINGS_COPY = t.copy.home.earnings;
  const usd = (amount: number | null) => (amount === null ? EARNINGS_COPY.cantTell : formatAmount(amount, "USD", t.locale));
  return (
    <Card className="gap-3">
      <Text className="font-sans text-[15px] font-semibold text-foreground">{row.name}</Text>
      <View className="flex-row gap-3">
        <Metric label={EARNINGS_COPY.valueNow} value={usd(row.valueUsd)} />
        <Metric label={EARNINGS_COPY.putIn} value={usd(row.putInUsd)} />
        <View className="flex-1">
          <Text className="text-[11px] font-semibold uppercase text-muted" style={{ letterSpacing: 0.8 }}>
            {row.tone === "loss" ? EARNINGS_COPY.lost : EARNINGS_COPY.earned}
          </Text>
          <Text className="mt-1 text-[17px] font-semibold" style={{ color: toneColor(row.tone) }}>
            {signedMoney(row.earnedUsd, t)}
          </Text>
          {row.returnPct !== null ? <Text className="font-sans mt-0.5 text-[12px] text-muted">{signedPct(row.returnPct, t)}</Text> : null}
        </View>
      </View>
      {row.rate90dPct !== null ? <Text className="font-sans text-[12px] leading-4 text-muted">{EARNINGS_COPY.rate(formatPercent(row.rate90dPct, t.locale))}</Text> : null}
      {row.queuedUsd > 0.005 ? (
        <Text className="font-sans text-[13px] leading-5" style={{ color: K.watch }}>
          {EARNINGS_COPY.waiting(usd(row.queuedUsd))}
        </Text>
      ) : null}
    </Card>
  );
}

/**
 * Earnings (founder, 11 Dec 2026): worth now, put in and earned or lost, in total and per part,
 * with Plunko's plain read. Put in and earned are Kamino's own per-user record; worth now is read
 * from Solana; idle USDC is read on this phone. Logic and copy: shared/earnings.ts.
 */
export default function EarningsScreen() {
  const t = useT();
  const EARNINGS_COPY = t.copy.home.earnings;
  const usd = (amount: number | null) => (amount === null ? EARNINGS_COPY.cantTell : formatAmount(amount, "USD", t.locale));
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  const on = Boolean(owner);
  const [refreshing, setRefreshing] = useState(false);
  const opts = { enabled: on, ...BALANCE_REFRESH, retry: 1 } as const;
  const steadyValue = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "steady" }, opts);
  const higherValue = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "higher" }, opts);
  const steadyPnl = trpc.kobby.vaultPnl.useQuery({ owner: owner ?? "", part: "steady" }, opts);
  const higherPnl = trpc.kobby.vaultPnl.useQuery({ owner: owner ?? "", part: "higher" }, opts);
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  // Same key as Track and the Goal tab, so the three screens share one read.
  const funds = useQuery({ queryKey: ["track-funds", owner], queryFn: () => readWalletFunds(rpcFunds, owner as string), ...opts });

  const rateOf = (part: "steady" | "higher") => (rates.data?.ok ? rates.data.parts[part].last90dPct : null);
  const summary = earningsSummary({
    parts: [
      { part: "steady", valueUsd: steadyValue.data?.ok ? steadyValue.data.valueUsd : null, pnl: steadyPnl.data ?? null, rate90dPct: rateOf("steady") },
      { part: "higher", valueUsd: higherValue.data?.ok ? higherValue.data.valueUsd : null, pnl: higherPnl.data ?? null, rate90dPct: rateOf("higher") },
    ],
    idleUsd: funds.data ? Number(funds.data.usdcAtomic) / 1e6 : null,
  }, t);
  const failed = (steadyPnl.data && !steadyPnl.data.ok) || (higherPnl.data && !higherPnl.data.ok) || steadyPnl.isError || higherPnl.isError;
  // Every read the totals need, so the idle card never paints above totals still on their way.
  const loading = on && (steadyPnl.isPending || higherPnl.isPending || steadyValue.isPending || higherValue.isPending || funds.isPending);
  const read = plunkoRead(summary, t);

  async function onRefresh() {
    setRefreshing(true);
    await Promise.allSettled([steadyValue.refetch(), higherValue.refetch(), steadyPnl.refetch(), higherPnl.refetch(), funds.refetch()]);
    setRefreshing(false);
  }

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Wordmark />
        <View className="gap-1">
          <Text className="font-display text-[26px] text-foreground">{EARNINGS_COPY.title}</Text>
          <Text className="font-sans text-[14px] leading-5 text-muted">{EARNINGS_COPY.lead}</Text>
        </View>

        {!on ? (
          <Card className="gap-3">
            <Eyebrow>{EARNINGS_COPY.connectTitle}</Eyebrow>
            <Text className="font-sans text-sm text-foreground">{EARNINGS_COPY.connectBody}</Text>
          </Card>
        ) : failed ? (
          <Card className="gap-2">
            <Text className="font-sans text-sm" style={{ color: K.watch }} accessibilityLiveRegion="polite">
              {EARNINGS_COPY.error}
            </Text>
          </Card>
        ) : loading ? (
          <Text className="font-sans text-sm text-muted" accessibilityLiveRegion="polite">
            {EARNINGS_COPY.loading}
          </Text>
        ) : summary.empty ? (
          <Card className="gap-3">
            <Eyebrow>{EARNINGS_COPY.emptyTitle}</Eyebrow>
            <Text className="font-sans text-sm text-foreground">{EARNINGS_COPY.emptyBody}</Text>
            <Button label={EARNINGS_COPY.emptyButton} onPress={() => router.navigate(PLAN_ROUTES.plan)} />
          </Card>
        ) : (
          <>
            <Card className="gap-3">
              <Text className="text-[11px] font-semibold uppercase text-muted" style={{ letterSpacing: 0.8 }}>
                {EARNINGS_COPY.valueNow}
              </Text>
              <Text className="font-display text-[36px] text-foreground">{usd(summary.valueUsd)}</Text>
              <View className="flex-row gap-3">
                <Metric label={EARNINGS_COPY.putIn} value={usd(summary.putInUsd)} />
                <View className="flex-1">
                  <Text className="text-[11px] font-semibold uppercase text-muted" style={{ letterSpacing: 0.8 }}>
                    {summary.tone === "loss" ? EARNINGS_COPY.lost : EARNINGS_COPY.earned}
                  </Text>
                  <Text className="mt-1 text-[17px] font-semibold" style={{ color: toneColor(summary.tone) }}>
                    {signedMoney(summary.earnedUsd, t)} {signedPct(summary.returnPct, t)}
                  </Text>
                </View>
              </View>
            </Card>

            {read.length > 0 ? (
              <Card className="gap-2">
                <Eyebrow>{EARNINGS_COPY.readTitle}</Eyebrow>
                {read.map((line) => (
                  <Text key={line} className="font-sans text-[14px] leading-5 text-foreground">
                    {line}
                  </Text>
                ))}
              </Card>
            ) : null}

            <Eyebrow>{EARNINGS_COPY.partsTitle}</Eyebrow>
            {summary.rows
              .filter((row) => (row.valueUsd ?? 0) > 0.005 || (row.putInUsd ?? 0) > 0.005)
              .map((row) => (
                <PartCard key={row.part} row={row} t={t} />
              ))}
          </>
        )}

        {on && !loading && summary.idleUsd !== null && summary.idleUsd >= 0.01 ? (
          <Card className="gap-3">
            <Text className="font-sans text-[14px] leading-5 text-foreground">{EARNINGS_COPY.idle(usd(summary.idleUsd))}</Text>
            <Button label={EARNINGS_COPY.idleButton} variant="secondary" onPress={() => router.navigate(PLAN_ROUTES.sign)} />
          </Card>
        ) : null}

        <Text className="font-sans text-[12px] leading-4 text-muted">{EARNINGS_COPY.source}</Text>
        <Text className="font-sans text-[12px] leading-4 text-muted">{EARNINGS_COPY.foot}</Text>
      </ScrollView>
    </ScreenContainer>
  );
}
