import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import {
  BackButton,
  Button,
  Card,
  Disclosure,
  EmptyState,
  Eyebrow,
  K,
  RangeGauge,
  SectionTitle,
  SourceLine,
  TonePill,
  TokenRow,
  useSourceSheet,
} from "@/components/kobby/ui";
import { resolveOwner } from "@/lib/wallet/today-wallet";
import { closablePositions, closeHref } from "@/shared/buy";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { trpc } from "@/lib/trpc";
import {
  formatAmount,
  formatPercent,
  formatSignedUsd,
  formatUsd,
  timeAgo,
  type Tone,
} from "@/shared/kobby";
import type { PositionStatus, PositionView } from "@/shared/portfolio";

function statusTone(status: PositionStatus): Tone {
  if (status === "earning") return "good";
  if (status === "out_of_range" || status === "edge") return "watch";
  return "unknown";
}

function FeeRows({ position }: { position: PositionView }) {
  const fees = position.unclaimedFees.filter(
    (fee) => (fee.amount ?? 0) > 0 || (fee.valueUsd ?? 0) > 0,
  );
  if (position.unclaimedFeesUsd === null) {
    return (
      <Text className="font-sans mt-3 text-sm leading-6 text-muted">
        Plunko couldn&apos;t read every fee balance, so it won&apos;t call these fees zero or prepare a
        claim it can&apos;t explain.
      </Text>
    );
  }
  if (fees.length === 0) {
    return (
      <Text className="font-sans mt-3 text-sm leading-6 text-muted">
        There are no trading fees waiting in this position right now.
      </Text>
    );
  }
  return (
    <View className="mt-3">
      {fees.map((fee, index) => (
        <View
          key={`${fee.mint}-${index}`}
          className="flex-row items-center justify-between border-t border-border py-2.5"
        >
          <Text className="text-sm font-semibold text-foreground">{fee.symbol}</Text>
          <View className="items-end">
            <Text className="text-sm font-semibold text-foreground">
              {formatAmount(fee.amount, 6)}
            </Text>
            <Text className="font-sans text-[12px] text-muted">{formatUsd(fee.valueUsd)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function ComparisonCard({ position }: { position: PositionView }) {
  const comparison = position.comparison;
  if (!comparison.canCompare) {
    return (
      <Card>
        <View className="flex-row items-center gap-2">
          <Ionicons name="eye-off-outline" size={18} color={K.secondary} />
          <Text className="text-sm font-semibold text-foreground">
            We can&apos;t make a fair comparison
          </Text>
        </View>
        <Text className="font-sans mt-2 text-sm leading-6 text-muted">
          {comparison.reason ?? "There isn't enough history to compare this position with holding."}
        </Text>
        <Text className="font-sans mt-3 text-xs leading-5 text-muted">
          Plunko leaves the comparison blank instead of inventing a cost basis.
        </Text>
      </Card>
    );
  }

  const better = (comparison.differenceUsd ?? 0) >= 0;
  return (
    <Card>
      <View className="flex-row items-center justify-between">
        <Text className="font-display text-[22px] text-foreground">Pool vs. holding</Text>
        <TonePill tone={better ? "good" : "watch"} compact>
          {better ? "Ahead of holding" : "Behind holding"}
        </TonePill>
      </View>
      <Text className="font-sans mt-1 text-xs leading-5 text-muted">
        What the opening deposit would be worth today if you had simply kept the two coins.
      </Text>

      <View className="mt-4 flex-row gap-2">
        <View className="flex-1 rounded-2xl border border-border bg-background p-3">
          <Text className="text-[11px] font-semibold uppercase text-muted">Simply held</Text>
          <Text className="mt-1 text-lg font-semibold text-foreground">
            {formatUsd(comparison.holdValueUsd)}
          </Text>
        </View>
        <View className="flex-1 rounded-2xl border border-border bg-surface2 p-3">
          <Text className="text-[11px] font-semibold uppercase text-muted">In the pool</Text>
          <Text className="mt-1 text-lg font-semibold text-foreground">
            {formatUsd(comparison.lpValueUsd)}
          </Text>
        </View>
      </View>

      <View className="mt-3 flex-row items-center justify-between rounded-2xl bg-background px-4 py-3">
        <Text className="font-sans text-sm text-muted">Difference, before gas and taxes</Text>
        <Text
          className="text-sm font-semibold"
          style={{ color: better ? K.good : K.watch }}
        >
          {formatSignedUsd(comparison.differenceUsd)}
        </Text>
      </View>
      <Text className="font-sans mt-2 text-[12px] leading-5 text-muted">
        {comparison.differencePct !== null
          ? `${formatPercent(comparison.differencePct, 1, true)} versus holding. `
          : ""}
        {comparison.basis ?? "The basis for this comparison is not available."}
      </Text>

      {comparison.initialTokenA || comparison.initialTokenB ? (
        <View className="mt-4 border-t border-border pt-3">
          <Text className="text-[11px] font-semibold uppercase text-muted">What you put in</Text>
          <Text className="font-sans mt-1 text-sm leading-6 text-muted">
            {formatAmount(comparison.initialTokenA?.amount ?? null)} {position.tokenA.symbol} +{" "}
            {formatAmount(comparison.initialTokenB?.amount ?? null)} {position.tokenB.symbol}, valued at
            today&apos;s prices.
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

export default function PositionScreen() {
  const params = useLocalSearchParams<{
    protocol?: string;
    address?: string;
    pool?: string;
    owner?: string;
  }>();
  const positionAddress = typeof params.address === "string" ? params.address : "";
  const wallet = useWallet();
  // A named owner wins; else the connected wallet; the saved wallet only for read-only browsing.
  const owner = resolveOwner(params.owner, wallet.address);
  const { show, sheet } = useSourceSheet();

  const portfolio = trpc.kobby.portfolio.useQuery(
    { wallet: owner },
    { staleTime: 20_000, retry: 1 },
  );
  const position = portfolio.data?.positions.find(
    (candidate) => candidate.positionAddress === positionAddress,
  );
  const guide = position?.poolGuide ?? null;
  const poolAddress = position?.poolAddress ?? params.pool ?? "";
  const poolHref = poolAddress ? `/pool/${poolAddress}` : null;

  if (portfolio.isLoading && !portfolio.data) {
    return (
      <ScreenContainer edges={["top", "left", "right", "bottom"]}>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-6">
            <View className="h-7 w-40 rounded-full bg-surface2" />
            <View className="mt-4 h-48 rounded-xl bg-surface2" />
            <View className="mt-4 h-32 rounded-xl bg-surface2" />
            <Text className="font-sans mt-4 text-center text-sm text-muted">Reading the live position…</Text>
          </View>
        </View>
      </ScreenContainer>
    );
  }

  if (!position) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title={portfolio.error ? "We couldn't read this wallet" : "This position isn't here"}
              body={
                portfolio.error
                  ? "The live position read failed. Try again in a moment; Plunko will not make up a balance."
                  : "It may have been closed, or the wallet may have changed. Refresh the Pools tab to read it again."
              }
              icon="wallet-outline"
            />
            <Button
              label="Try again"
              onPress={() => portfolio.refetch()}
              loading={portfolio.isRefetching}
              style={{ marginTop: 16 }}
            />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  const feesUnknown = position.unclaimedFeesUsd === null;
  const hasFees = position.unclaimedFeesUsd !== null && position.unclaimedFeesUsd > 0;
  const canOpenClaim = position.claimable && hasFees;
  // Close is offered only to the wallet that owns the position, in a pool Plunko lists.
  const canClose = closablePositions([position]).length === 1 && wallet.address === owner;
  const claimLabel = canOpenClaim
    ? `Claim ${formatUsd(position.unclaimedFeesUsd)} in fees`
    : feesUnknown
      ? "Fee total can't tell"
      : hasFees
      ? "Claim unavailable"
      : "No fees waiting yet";

  return (
    <ScreenContainer edges={["top", "left", "right", "bottom"]}>
      <View className="flex-1">
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={portfolio.isRefetching}
              onRefresh={() => {
                void portfolio.refetch();
              }}
              tintColor={K.accent}
            />
          }
        >
          <View className="flex-row items-center justify-between">
            <BackButton />
            <View className="flex-row items-center gap-2">
              <TonePill tone={position.protocol === "DLMM" ? "info" : "good"} compact>
                {position.protocol}
              </TonePill>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Show position sources"
                onPress={() => show(position.sources)}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <Ionicons name="information-circle-outline" size={22} color={K.accent} />
              </Pressable>
            </View>
          </View>

          <View className="mt-5 flex-row items-start justify-between gap-3">
            <View className="flex-1">
              <Eyebrow>Your position</Eyebrow>
              <Text className="mt-1 font-display text-[34px] leading-[40px] text-foreground">
                {position.poolName}
              </Text>
              <Text className="font-sans mt-1 text-xs text-muted">
                Opened {position.openedAt ? timeAgo(position.openedAt) : "at an unknown time"} ·{" "}
                {position.protocol}
              </Text>
            </View>
            <TonePill tone={statusTone(position.status)}>{position.statusLabel}</TonePill>
          </View>

          <Card className="mt-5 border-accentLine bg-accentSoft">
            <Text className="text-[11px] font-semibold uppercase text-foreground">Worth now</Text>
            <Text className="mt-1 font-display text-[38px] leading-[44px] text-foreground">
              {formatUsd(position.valueUsd)}
            </Text>
            <Text className="font-sans mt-1 text-sm leading-5 text-foreground">{position.statusDetail}</Text>
            <View className="mt-4 rounded-2xl bg-surface/70 p-3">
              <TokenRow
                symbol={position.tokenA.symbol}
                amount={formatAmount(position.tokenA.amount)}
                valueUsd={formatUsd(position.tokenA.valueUsd)}
                logoUrl={position.tokenA.logoUrl}
              />
              <View className="h-px bg-accentLine" />
              <TokenRow
                symbol={position.tokenB.symbol}
                amount={formatAmount(position.tokenB.amount)}
                valueUsd={formatUsd(position.tokenB.valueUsd)}
                logoUrl={position.tokenB.logoUrl}
              />
            </View>
          </Card>

          <Card className="mt-3">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <View className="h-9 w-9 items-center justify-center rounded-full bg-accentSoft">
                  <Ionicons name="sparkles-outline" size={18} color={K.accent} />
                </View>
                <View>
                  <Text className="text-sm font-semibold text-foreground">Fees waiting for you</Text>
                  <Text className="font-sans text-[12px] text-muted">Not claimed yet</Text>
                </View>
              </View>
              <Text className="font-display text-[24px] text-primary">
                {formatUsd(position.unclaimedFeesUsd)}
              </Text>
            </View>
            <FeeRows position={position} />
            {position.claimReason ? (
              <Text className="font-sans mt-3 text-[12px] leading-5 text-muted">{position.claimReason}</Text>
            ) : null}
          </Card>

          <View className="mt-6">
            <SectionTitle kicker="Price and range" title="Is it working right now?" />
            <Card>
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-semibold text-foreground">{position.range.label}</Text>
                <TonePill tone={position.range.isInRange ? "good" : "watch"} compact>
                  {position.range.isInRange === null
                    ? "Can't tell"
                    : position.range.isInRange
                      ? "Inside range"
                      : position.protocol === "DAMM v2"
                        ? "At the range end"
                        : "Outside range"}
                </TonePill>
              </View>
              <View className="mt-4">
                <RangeGauge
                  min={position.range.minPrice}
                  max={position.range.maxPrice}
                  current={position.range.currentPrice}
                  pct={position.range.positionPct}
                  inRange={position.range.isInRange}
                />
              </View>
              <Text className="font-sans mt-3 text-xs leading-5 text-muted">
                {position.range.isInRange
                  ? "Swaps near the current price can pay this position fees."
                  : position.range.isInRange === false
                    ? position.protocol === "DAMM v2"
                      ? "The price is at the end of this pool's range. A DAMM v2 price cannot move past it; at the bound the position holds one token and only earns on swaps that move the price back in."
                      : "The price is outside the range, so this position is not earning swap fees right now."
                    : "The app doesn't have enough price data to say whether this position is in range."}
              </Text>
            </Card>
          </View>

          <View className="mt-6">
            <SectionTitle kicker="The honest comparison" title="Would holding have been better?" />
            <ComparisonCard position={position} />
          </View>

          <View className="mt-6">
            <SectionTitle kicker="Before you add money" title="Know both tokens first" />
            <Card>
              <View className="flex-row items-center gap-2">
                <TonePill tone={(guide?.tone ?? "unknown") as Tone} compact>
                  {guide?.verdict ?? "Pool checks can't tell"}
                </TonePill>
                {guide ? (
                  <Text className="font-sans text-[12px] text-muted">
                    {guide.flags === 1 ? "1 thing to know" : `${guide.flags} things to know`}
                  </Text>
                ) : null}
              </View>
              <Text className="font-sans mt-3 text-sm leading-6 text-muted">
                See who can still mint or freeze each token, how concentrated the holders are, and
                whether the ticker has copies. The pool guide also shows liquidity, volume, and the
                base fee.
              </Text>
              {poolHref ? (
                <Button
                  label="Open the pool guide"
                  variant="secondary"
                  icon="shield-checkmark-outline"
                  onPress={() => router.push(poolHref as never)}
                  style={{ marginTop: 14 }}
                />
              ) : (
                <Text className="font-sans mt-3 text-xs text-muted">
                  This pool is not in the supplied guide, so there is no pool page to open.
                </Text>
              )}
            </Card>
          </View>

          <SourceLine
            sources={position.sources}
            onPress={() => show(position.sources)}
            readAt={position.updatedAt}
          />
          <View className="mt-4">
            <Disclosure>
              Positions are read live from Meteora. Values use current token prices from the pool API
              and can move before you act. Plunko never calls a position safe or guaranteed.
            </Disclosure>
          </View>
        </ScrollView>

        <View className="border-t border-border bg-background px-5 pb-2 pt-3">
          <Button
            label={claimLabel}
            icon={canOpenClaim ? "download-outline" : "time-outline"}
            disabled={!canOpenClaim}
            onPress={() =>
              router.push({
                pathname: "/claim/[protocol]/[pool]/[position]",
                params: {
                  protocol: position.protocol,
                  pool: position.poolAddress,
                  position: position.positionAddress,
                  owner,
                },
              })
            }
          />
          {!canOpenClaim ? (
            <Text className="font-sans mt-2 text-center text-[12px] leading-4 text-muted">
              {hasFees
                ? position.claimReason ?? "This position can't be claimed from Plunko right now."
                : "Fees appear here after swaps happen near your range."}
            </Text>
          ) : (
            <Text className="font-sans mt-2 text-center text-[12px] text-muted">
              You will see the exact fees and network cost before anything is signed.
            </Text>
          )}
          {canClose ? (
            <Button
              label="Close this position"
              variant="ghost"
              icon="exit-outline"
              onPress={() => router.push(closeHref(position.poolAddress, position.positionAddress))}
              style={{ marginTop: 8 }}
            />
          ) : null}
        </View>
      </View>
      {sheet}
    </ScreenContainer>
  );
}
