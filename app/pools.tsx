import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import { FONT } from "@/lib/font-names";
import { ScreenContainer } from "@/components/screen-container";
import {
  AddressText,
  BackButton,
  Button,
  Card,
  Disclosure,
  EmptyState,
  Eyebrow,
  IconButton,
  K,
  Mascot,
  RangeGauge,
  SectionTitle,
  SourceLine,
  TonePill,
  TokenRow,
  Wordmark,
  useSourceSheet,
} from "@/components/kobby/ui";
import { resolveOwner } from "@/lib/wallet/today-wallet";
import { DEFAULT_WALLET } from "@/lib/wallet/types";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { trpc } from "@/lib/trpc";
import {
  formatAmount,
  formatUsd,
  timeAgo,
  truncateAddress,
  type Tone,
} from "@/shared/kobby";
import type { PositionStatus, PositionView } from "@/shared/portfolio";

function isValidAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

function statusTone(status: PositionStatus): Tone {
  if (status === "earning") return "good";
  if (status === "out_of_range" || status === "edge") return "watch";
  return "unknown";
}

function PositionCard({ position, owner }: { position: PositionView; owner: string }) {
  const guideTone = (position.poolGuide?.tone ?? "unknown") as Tone;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${position.poolName} position`}
      onPress={() =>
        router.push({
          pathname: "/position/[protocol]/[address]",
          params: {
            protocol: position.protocol,
            address: position.positionAddress,
            pool: position.poolAddress,
            owner,
          },
        })
      }
      style={({ pressed }) => ({ opacity: pressed ? 0.88 : 1 })}
    >
      <Card className="mb-3">
        <View className="flex-row items-center justify-between gap-2">
          <TonePill tone={position.protocol === "DLMM" ? "info" : "good"} compact>
            {position.protocol}
          </TonePill>
          <TonePill tone={statusTone(position.status)} compact>
            {position.statusLabel}
          </TonePill>
        </View>
        <View className="mt-4 flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <Text className="font-display text-[25px] leading-8 text-foreground">
              {position.poolName}
            </Text>
            <Text className="font-sans mt-1 text-xs leading-5 text-muted">{position.statusDetail}</Text>
          </View>
          <View className="items-end">
            <Text className="text-[11px] font-semibold uppercase text-muted">Value</Text>
            <Text className="mt-1 text-xl font-semibold text-foreground">
              {formatUsd(position.valueUsd)}
            </Text>
          </View>
        </View>

        <View className="mt-4 rounded-2xl bg-background px-3 py-1">
          <TokenRow
            symbol={position.tokenA.symbol}
            amount={formatAmount(position.tokenA.amount)}
            valueUsd={formatUsd(position.tokenA.valueUsd)}
            logoUrl={position.tokenA.logoUrl}
          />
          <View className="h-px bg-border" />
          <TokenRow
            symbol={position.tokenB.symbol}
            amount={formatAmount(position.tokenB.amount)}
            valueUsd={formatUsd(position.tokenB.valueUsd)}
            logoUrl={position.tokenB.logoUrl}
          />
        </View>

        <View className="mt-4">
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="text-[11px] font-semibold uppercase text-muted">Where price sits</Text>
            <Text className="font-sans text-[12px] text-muted">{position.range.label}</Text>
          </View>
          <RangeGauge
            min={position.range.minPrice}
            max={position.range.maxPrice}
            current={position.range.currentPrice}
            pct={position.range.positionPct}
            inRange={position.range.isInRange}
          />
        </View>

        <View className="mt-4 flex-row items-center justify-between rounded-2xl bg-surface2 px-4 py-3">
          <View className="flex-row items-center gap-2">
            <Ionicons name="sparkles-outline" size={17} color={K.accent} />
            <Text className="text-sm font-semibold text-foreground">Fees waiting</Text>
          </View>
          <Text className="text-sm font-semibold text-primary">
            {formatUsd(position.unclaimedFeesUsd)}
          </Text>
        </View>

        {position.poolGuide ? (
          <View className="mt-3 flex-row items-center gap-2">
            <TonePill tone={guideTone} compact>
              {position.poolGuide.verdict}
            </TonePill>
            <Text className="font-sans text-[12px] text-muted">before-you-join checks available</Text>
          </View>
        ) : null}
        <SourceLine sources={position.sources} readAt={position.updatedAt} />
      </Card>
    </Pressable>
  );
}

export default function PoolsScreen() {
  const wallet = useWallet();
  const { show, sheet } = useSourceSheet();
  const [watchingOverride, setWatchingOverride] = useState<string | null>(null);
  // A looked-up address wins; else the connected wallet, which PositionCard passes on as
  // `owner`; the saved wallet only when nothing is connected (read-only browsing).
  const watching = resolveOwner(watchingOverride ?? undefined, wallet.address);
  const [draft, setDraft] = useState(wallet.address ?? DEFAULT_WALLET);
  const [editing, setEditing] = useState(false);

  const portfolio = trpc.kobby.portfolio.useQuery(
    { wallet: watching },
    {
      enabled: isValidAddress(watching),
      staleTime: 25_000,
      retry: 1,
    },
  );

  const data = portfolio.data;
  const isInitialLoading = portfolio.isLoading && !data;
  const totalLabel = useMemo(() => {
    if (!data) return "Can't tell";
    if (!data.totalComplete && (data.totalValueUsd ?? 0) > 0) {
      return `At least ${formatUsd(data.totalValueUsd)}`;
    }
    return formatUsd(data.totalValueUsd);
  }, [data]);

  const lookUp = () => {
    if (!isValidAddress(draft)) return;
    setWatchingOverride(draft.trim());
    setEditing(false);
  };

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34 }}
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
          <View className="flex-row items-center gap-3">
            <BackButton />
            <Wordmark />
          </View>
          <View className="flex-row gap-2">
            <IconButton
              icon="information-circle-outline"
              label="Show portfolio sources"
              onPress={() => show(data?.sources ?? [])}
            />
            <IconButton
              icon="refresh"
              label="Refresh live positions"
              onPress={() => portfolio.refetch()}
            />
          </View>
        </View>

        <View className="mt-6 flex-row items-end justify-between gap-2">
          <View className="flex-1">
            <Eyebrow>Your Meteora pool guide</Eyebrow>
            <Text className="mt-2 font-display text-[38px] leading-[42px] text-foreground">
              Your pools,{`\n`}in plain words.
            </Text>
            <Text className="font-sans mt-3 max-w-[290px] text-[15px] leading-6 text-muted">
              Live positions, fees waiting, and what it all means. No jargon, no guesses.
            </Text>
          </View>
          <Mascot size={86} />
        </View>

        <Card className="mt-6">
          <View className="flex-row items-center justify-between">
            <View className="flex-1">
              <Eyebrow>Watching</Eyebrow>
              <View className="mt-1 flex-row items-center gap-2">
                <AddressText address={watching} />
                {!wallet.connected ? (
                  <View className="rounded-full bg-background px-2 py-1">
                    <Text className="text-[12px] font-semibold text-muted">read-only</Text>
                  </View>
                ) : (
                  <View className="rounded-full bg-accentSoft px-2 py-1">
                    <Text className="text-[12px] font-semibold text-primary">connected</Text>
                  </View>
                )}
              </View>
            </View>
            <Button
              label={editing ? "Cancel" : "Change"}
              variant="ghost"
              onPress={() => {
                setDraft(watching);
                setEditing((current) => !current);
              }}
              style={{ minHeight: 42, paddingVertical: 8, paddingHorizontal: 14 }}
            />
          </View>

          {editing ? (
            <View className="mt-4">
              <TextInput
                value={draft}
                onChangeText={setDraft}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste a Solana wallet address"
                placeholderTextColor={K.secondary}
                style={{
                  minHeight: 50,
                  borderWidth: 1,
                  borderColor: K.border,
                  backgroundColor: K.bg,
                  borderRadius: 16,
                  paddingHorizontal: 14,
                  color: K.text,
                  fontFamily: FONT.text,
                  fontSize: 14,
                }}
              />
              <View className="mt-2 flex-row gap-2">
                <Button
                  label="Look up this wallet"
                  onPress={lookUp}
                  disabled={!isValidAddress(draft)}
                  style={{ flex: 1, minHeight: 46, paddingVertical: 9 }}
                />
              </View>
              <Text className="font-sans mt-2 text-[12px] leading-4 text-muted">
                Looking up an address is read-only. It does not connect a wallet or ask for a
                signature.
              </Text>
            </View>
          ) : null}

          <View className="mt-4 flex-row gap-2">
            <Button
              label={wallet.connected ? "Disconnect wallet" : "Connect Seeker wallet"}
              icon={wallet.connected ? "log-out-outline" : "wallet-outline"}
              variant={wallet.connected ? "ghost" : "secondary"}
              loading={wallet.connecting}
              onPress={() => {
                if (wallet.connected) void wallet.disconnect();
                else void wallet.connect();
              }}
              style={{ flex: 1, minHeight: 46, paddingVertical: 9 }}
            />
          </View>
          {wallet.error ? (
            <Text className="font-sans mt-2 text-xs leading-5 text-error">{wallet.error}</Text>
          ) : null}
          {wallet.mode === "preview" ? (
            <Text className="font-sans mt-2 text-[12px] leading-4 text-muted">
              Web preview is read-only. To sign claims, open Plunko inside your wallet app&apos;s browser
              (Phantom or Solflare), or use the Android app.
            </Text>
          ) : null}
          <Text className="font-sans mt-3 text-[12px] leading-4 text-muted">
            Saved wallet for this build: {truncateAddress(DEFAULT_WALLET, 5)}. Change it above to
            look at any wallet.
          </Text>
        </Card>

        {portfolio.isError ? (
          <Card className="mt-4">
            <View className="flex-row items-start gap-3">
              <Ionicons name="cloud-offline-outline" size={20} color={K.watch} />
              <View className="flex-1">
                <Text className="text-base font-semibold text-foreground">
                  We couldn&apos;t read live positions
                </Text>
                <Text className="font-sans mt-1 text-sm leading-6 text-muted">
                  {portfolio.error.message || "The live data source didn't answer."} Nothing was
                  guessed.
                </Text>
                <Button
                  label="Try again"
                  variant="secondary"
                  onPress={() => portfolio.refetch()}
                  style={{ marginTop: 12, minHeight: 44 }}
                />
              </View>
            </View>
          </Card>
        ) : null}

        {/* Ink text on the soft blue fill (14:1); the soft fill keeps this card from competing with the primary button. */}
        {data ? (
          <View className="mt-5 overflow-hidden rounded-xl border" style={{ backgroundColor: K.accentSoft, borderColor: K.accentLine }}>
            <View className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-surface/70" />
            <View className="p-5">
              <View className="flex-row items-center justify-between">
                <Text className="text-[11px] font-semibold uppercase text-foreground" style={{ letterSpacing: 1.1 }}>
                  Your pools right now
                </Text>
                <View className="rounded-full bg-accentLine/40 px-2.5 py-1">
                  <Text className="text-[12px] font-semibold text-foreground">
                    read {timeAgo(data.readAt)}
                  </Text>
                </View>
              </View>
              <Text className="mt-2 font-display text-[35px] leading-[40px] text-foreground">
                {totalLabel}
              </Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-foreground">
                {data.totalComplete
                  ? "Everything we could read is included."
                  : "One or more values couldn't be read, so Plunko won't show a complete total."}
              </Text>
              <View className="mt-5 flex-row gap-3">
                <View className="flex-1 rounded-2xl bg-surface/70 p-3">
                  <Text className="text-[11px] font-semibold uppercase text-foreground">Fees waiting</Text>
                  <Text className="mt-1 text-lg font-semibold text-foreground">
                    {!data.totalComplete && (data.totalUnclaimedFeesUsd ?? 0) > 0 ? `At least ${formatUsd(data.totalUnclaimedFeesUsd)}` : formatUsd(data.totalUnclaimedFeesUsd)}
                  </Text>
                </View>
                <View className="flex-1 rounded-2xl bg-surface/70 p-3">
                  <Text className="text-[11px] font-semibold uppercase text-foreground">Positions</Text>
                  <Text className="mt-1 text-lg font-semibold text-foreground">{data.positionCount}</Text>
                </View>
              </View>
              <View className="mt-4 flex-row items-center gap-1.5">
                <View className="h-1.5 w-1.5 rounded-full bg-accent" />
                <Text className="font-sans text-[12px] text-foreground">
                  Live from Meteora: positions and token prices
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {data?.warnings?.length ? (
          <View className="mt-3 rounded-2xl border border-accentLine bg-accentSoft p-4">
            <Text className="text-xs font-semibold text-warning">Some parts couldn&apos;t be read</Text>
            {data.warnings.map((warning) => (
              <Text key={warning} className="mt-1 text-xs leading-5 text-warning">
                {warning}
              </Text>
            ))}
          </View>
        ) : null}

        <View className="mt-7">
          <SectionTitle
            kicker="Open positions"
            title="What your money is doing"
            right={
              <Text className="text-xs font-semibold text-muted">
                {data ? `${data.positionCount} open` : "reading…"}
              </Text>
            }
          />
          {isInitialLoading ? (
            <View>
              {[0, 1].map((key) => (
                <Card key={key} className="mb-3">
                  <View className="h-3 w-20 rounded-full bg-background" />
                  <View className="mt-4 h-7 w-40 rounded-lg bg-background" />
                  <View className="mt-3 h-3 w-full rounded-full bg-background" />
                  <View className="mt-2 h-3 w-2/3 rounded-full bg-background" />
                  <View className="mt-5 h-16 rounded-2xl bg-background" />
                </Card>
              ))}
              <Text className="font-sans text-center text-xs text-muted">Reading the chain, not a mockup…</Text>
            </View>
          ) : data && data.positions.length > 0 ? (
            data.positions.map((position) => (
              <PositionCard key={position.id} position={position} owner={watching} />
            ))
          ) : data ? (
            <View>
              <EmptyState
                title={
                  data.warnings.length > 0
                    ? "Plunko couldn't finish reading this wallet"
                    : "No open Meteora positions found"
                }
                body={
                  data.warnings.length > 0
                    ? "That is not the same as having no positions. One or more reads failed; check the warnings above before assuming the wallet is empty."
                    : "That is a real answer, not an error. This wallet has no open DLMM or DAMM v2 positions right now. You can still check a pool before joining."
                }
                icon="water-outline"
              />
              <View className="mt-3 flex-row gap-2">
                <Button
                  label="Check a pool"
                  icon="search-outline"
                  onPress={() => router.push("/advanced/check")}
                  style={{ flex: 1, minHeight: 46 }}
                />
                <Button
                  label="Learn the basics"
                  icon="book-outline"
                  variant="secondary"
                  onPress={() => router.push("/ask")}
                  style={{ flex: 1, minHeight: 46 }}
                />
              </View>
            </View>
          ) : null}
        </View>

        <View className="mt-7">
          <Disclosure>
            Plunko explains, not advises. A pool can lose money even when it is earning fees. Every
            number carries a source and read time; missing values stay &ldquo;can&apos;t tell&rdquo;.
            Claiming fees never removes your liquidity.
          </Disclosure>
        </View>
      </ScrollView>
      {sheet}
    </ScreenContainer>
  );
}
