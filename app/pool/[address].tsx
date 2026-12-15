import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { FONT } from "@/lib/font-names";
import { ScreenContainer } from "@/components/screen-container";
import {
  BackButton,
  Button,
  Card,
  Disclosure,
  EmptyState,
  Eyebrow,
  K,
  SectionTitle,
  SourceLine,
  TonePill,
  TokenMark,
  useSourceSheet,
} from "@/components/kobby/ui";
import { AdvancedDisclosure, DataCredits, TrustLine, VerdictBanner } from "@/components/kobby/trust";
import { trpc } from "@/lib/trpc";
import {
  DATASET_META,
  POOL_BY_ADDRESS,
  formatUsd,
  poolFeeLabel,
  poolFlags,
  poolLiquidity,
  poolSubtitle,
  poolVerdict,
  sourceSummary,
  truncateAddress,
  type PoolGuide,
  type TokenGuide,
  type Tone,
} from "@/shared/kobby";
import type { TokenCheckView } from "@/shared/portfolio";
import { TRUST_COPY, outcomeRows, riskVerdict } from "@/shared/trust-copy";

type Lean = "balanced" | "stable" | "token";

const LEANS: { key: Lean; label: string; weightA: number; weightB: number; note: string }[] = [
  {
    key: "balanced",
    label: "Balanced",
    weightA: 50,
    weightB: 50,
    note: "A neutral starting point. Equal dollar amounts on both sides.",
  },
  {
    key: "stable",
    label: "More stable",
    weightA: 25,
    weightB: 75,
    note: "Leans away from the volatile token. Usually means less fee-earning surface near the active price.",
  },
  {
    key: "token",
    label: "More token",
    weightA: 75,
    weightB: 25,
    note: "Leans into the volatile token. Bigger upside if it rises, bigger damage if it falls.",
  },
];

function TokenCheckCard({
  token,
  live,
  loading,
  error,
  onOpen,
}: {
  token: TokenGuide;
  live: TokenCheckView | null;
  loading: boolean;
  error: string | null;
  onOpen: () => void;
}) {
  const [print, freezeRow] = outcomeRows({
    mint: token.mint,
    mintAuthority: live ? live.mintAuthority : token.mintAuthority,
    freezeAuthority: live ? live.freezeAuthority : token.freezeAuthority,
    top10Pct: token.top10Pct,
  });
  const mint = { label: print.answer, tone: print.tone };
  const freeze = { label: freezeRow.answer, tone: freezeRow.tone };
  const sourceLabel = live
    ? "authorities read live · metrics from dated snapshot"
    : error
      ? "dated snapshot (live read failed)"
      : "dated snapshot";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open the ${token.symbol} token check`}
      onPress={onOpen}
      style={({ pressed }) => ({ opacity: pressed ? 0.86 : 1 })}
    >
      <View className="mb-2 rounded-2xl border border-border bg-surface p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-3">
            <TokenMark symbol={token.symbol} size={34} />
            <View>
              <Text className="text-base font-semibold text-foreground">
                {token.symbol}{" "}
                <Text className="font-sans text-[12px] font-normal text-muted">
                  {truncateAddress(token.mint, 4)}
                </Text>
              </Text>
              <Text className="font-sans text-[12px] text-muted">{sourceLabel}</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={17} color={K.secondary} />
        </View>
        <View className="mt-3 flex-row gap-2">
          <View className="flex-1 rounded-xl bg-background p-2.5">
            <Text className="text-[12px] font-semibold text-muted">Can anyone print more?</Text>
            <View className="mt-1 flex-row items-center gap-1.5">
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 99,
                  backgroundColor:
                    mint.tone === "good" ? K.good : mint.tone === "watch" ? K.watch : K.secondary,
                }}
              />
              <Text className="text-[12px] font-semibold text-foreground">{mint.label}</Text>
            </View>
          </View>
          <View className="flex-1 rounded-xl bg-background p-2.5">
            <Text className="text-[12px] font-semibold text-muted">Can anyone freeze yours?</Text>
            <View className="mt-1 flex-row items-center gap-1.5">
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 99,
                  backgroundColor:
                    freeze.tone === "good" ? K.good : freeze.tone === "watch" ? K.watch : K.secondary,
                }}
              />
              <Text className="text-[12px] font-semibold text-foreground">{freeze.label}</Text>
            </View>
          </View>
        </View>
        {loading ? <Text className="font-sans mt-2 text-[12px] text-muted">Checking Solana live…</Text> : null}
      </View>
    </Pressable>
  );
}

function SplitCard({ pool }: { pool: PoolGuide }) {
  const [lean, setLean] = useState<Lean>("balanced");
  const selected = LEANS.find((option) => option.key === lean) ?? LEANS[0];
  const total = 100;
  const amountA = (total * selected.weightA) / 100;
  const amountB = (total * selected.weightB) / 100;

  return (
    <Card>
      <View className="flex-row items-center justify-between">
        <View className="flex-1">
          <Text className="font-display text-[22px] text-foreground">How to split $100</Text>
          <Text className="font-sans mt-1 text-xs leading-5 text-muted">
            A starting point, not a recommendation.
          </Text>
        </View>
        <Ionicons name="options-outline" size={22} color={K.accent} />
      </View>

      <View className="mt-4 flex-row gap-2">
        {LEANS.map((option) => (
          <Pressable
            key={option.key}
            accessibilityRole="button"
            accessibilityState={{ selected: lean === option.key }}
            onPress={() => setLean(option.key)}
            style={{
              flex: 1,
              borderRadius: 13,
              borderWidth: 1,
              borderColor: lean === option.key ? K.accent : K.border,
              backgroundColor: lean === option.key ? K.accent : K.surface,
              paddingVertical: 9,
              alignItems: "center",
            }}
          >
            <Text
              style={{
                color: lean === option.key ? K.onAccent : K.text,
                fontFamily: FONT.textSemibold,
                fontSize: 12,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View className="mt-4 flex-row gap-2">
        <View className="flex-1 rounded-2xl bg-background p-3">
          <Text className="text-[11px] font-semibold uppercase text-muted">{pool.tokenA.symbol}</Text>
          <Text className="mt-1 text-lg font-semibold text-foreground">{formatUsd(amountA)}</Text>
        </View>
        <View className="flex-1 rounded-2xl bg-background p-3">
          <Text className="text-[11px] font-semibold uppercase text-muted">{pool.tokenB.symbol}</Text>
          <Text className="mt-1 text-lg font-semibold text-foreground">{formatUsd(amountB)}</Text>
        </View>
      </View>

      <View className="mt-3 flex-row gap-2">
        <View
          style={{
            flex: selected.weightA,
            height: 8,
            borderRadius: 99,
            backgroundColor: K.accent,
          }}
        />
        <View
          style={{
            flex: selected.weightB,
            height: 8,
            borderRadius: 99,
            backgroundColor: K.accentBright,
          }}
        />
      </View>
      <Text className="font-sans mt-3 text-sm leading-6 text-muted">{selected.note}</Text>
      <Text className="font-sans mt-2 text-[12px] leading-5 text-muted">
        Your wallet will turn these dollar amounts into token amounts at the current price. A narrow
        range can require a different ratio than a wide one, so the deposit screen is the final check.
      </Text>
    </Card>
  );
}

export default function PoolScreen() {
  const { address } = useLocalSearchParams<{ address?: string }>();
  const pool = typeof address === "string" ? POOL_BY_ADDRESS.get(address) : undefined;
  const { show, sheet } = useSourceSheet();

  const tokenAQuery = trpc.kobby.token.useQuery(
    { mint: pool?.tokenA.mint ?? "" },
    { enabled: Boolean(pool?.tokenA.mint), staleTime: 60_000, retry: 1 },
  );
  const tokenBQuery = trpc.kobby.token.useQuery(
    { mint: pool?.tokenB.mint ?? "" },
    { enabled: Boolean(pool?.tokenB.mint), staleTime: 60_000, retry: 1 },
  );

  if (!pool) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title="This pool isn't in the guide"
              body="Plunko only shows pools that are in the supplied snapshot. Check the pool address and try the Check tab again."
              icon="water-outline"
            />
            <Button label="Back to Check" onPress={() => router.replace("/advanced/check")} style={{ marginTop: 16 }} />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  const sources = sourceSummary(pool.sources);
  const liveA = tokenAQuery.data?.data ?? null;
  const liveB = tokenBQuery.data?.data ?? null;
  // One rule set: the verdict and the rows below read the same live-over-snapshot facts.
  const verdict = poolVerdict(pool, { a: liveA, b: liveB });
  const flags = poolFlags(pool, { a: liveA, b: liveB });
  const plainVerdict = riskVerdict(flags, [pool.tokenA.mint, pool.tokenB.mint]);
  const fee = poolFeeLabel(pool);
  const liquidity = poolLiquidity(pool);
  const subtitle = poolSubtitle(pool);

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row items-center justify-between">
          <BackButton />
          <View className="flex-row items-center gap-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Show pool sources"
              onPress={() => show(sources.sources)}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <Ionicons name="information-circle-outline" size={22} color={K.accent} />
            </Pressable>
          </View>
        </View>

        <View className="mt-5">
          <Eyebrow>Pool guide</Eyebrow>
          <Text className="mt-1 font-display text-[36px] leading-[42px] text-foreground">
            {pool.pair}
          </Text>
          <Text className="font-sans mt-1 text-[12px] text-muted" selectable>
            {subtitle.tokens}
          </Text>
          <View className="mt-3 gap-3">
            <VerdictBanner verdict={plainVerdict} />
            <View className="flex-row flex-wrap items-center gap-2">
              <TonePill tone={verdict.tone as Tone} compact>
                {verdict.label}
              </TonePill>
              <Text className="font-sans flex-1 text-xs leading-5 text-muted">{verdict.detail}</Text>
            </View>
            <TrustLine text={liveA || liveB ? TRUST_COPY.verifiedLive : TRUST_COPY.verified} />
          </View>
        </View>

        <Card className="mt-5">
          <View className="flex-row gap-2">
            <View className="flex-1 rounded-2xl bg-background p-3">
              <Text className="text-[11px] font-semibold uppercase text-muted">Liquidity</Text>
              <Text className="mt-1 text-lg font-semibold text-foreground">
                {formatUsd(liquidity.value, true)}
              </Text>
              {liquidity.note ? (
                <Text className="font-sans mt-0.5 text-[12px] text-muted">{liquidity.note}</Text>
              ) : null}
            </View>
            <View className="flex-1 rounded-2xl bg-background p-3">
              <Text className="text-[11px] font-semibold uppercase text-muted">Volume 24h</Text>
              <Text className="mt-1 text-lg font-semibold text-foreground">
                {formatUsd(pool.volume24hUsd, true)}
              </Text>
            </View>
          </View>
          <View className="mt-2 flex-row gap-2">
            <View className="flex-1 rounded-2xl bg-background p-3">
              <Text className="text-[11px] font-semibold uppercase text-muted">{fee.label}</Text>
              <Text className="mt-1 text-lg font-semibold text-foreground">{fee.value}</Text>
              {fee.note ? <Text className="font-sans mt-0.5 text-[12px] text-muted">{fee.note}</Text> : null}
            </View>
          </View>
          <Text className="font-sans mt-4 text-sm leading-6 text-muted">
            People put two tokens into a shared pool so others can swap between them. Swaps pay a fee,
            and that fee is shared by the liquidity providers. The pool does not promise a return.
          </Text>
          <SourceLine
            sources={sources.sources}
            onPress={() => show(sources.sources)}
            readAt={pool.builtAt}
          />
        </Card>

        <View className="mt-3">
          <AdvancedDisclosure title="Advanced: pool type and price steps">
            <Text className="font-sans text-xs leading-5 text-muted">
              Pool type: Meteora {pool.protocol}
              {pool.protocol === "DLMM"
                ? `. Bin step: ${pool.binStep === null ? "can't tell" : `${pool.binStep} bps`}.`
                : ". No bins: one smooth curve, full range or a min and max."}
            </Text>
            <Text className="font-sans text-xs leading-5 text-muted" selectable>
              {subtitle.identity}
            </Text>
          </AdvancedDisclosure>
        </View>

        <View className="mt-7">
          <SectionTitle kicker="Before you join" title="What's worth knowing" />
          {flags.length === 0 ? (
            <Card>
              <Text className="font-sans text-sm leading-6 text-muted">
                The checks in this snapshot did not flag a concern. That is not a promise, and it is
                not a recommendation.
              </Text>
            </Card>
          ) : (
            <View className="gap-2">
              {flags.map((flag) => (
                <View key={flag.key} className="flex-row gap-3 rounded-2xl border border-border bg-surface p-4">
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 99,
                      marginTop: 6,
                      backgroundColor:
                        flag.tone === "watch" ? K.watch : flag.tone === "good" ? K.good : K.secondary,
                    }}
                  />
                  <View className="flex-1">
                    <Text className="text-sm font-semibold leading-5 text-foreground">{flag.label}</Text>
                    <Text className="font-sans mt-1 text-xs leading-5 text-muted">{flag.detail}</Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        <View className="mt-7">
          <SectionTitle kicker="Both sides of the trade" title="Check each token" />
          <TokenCheckCard
            token={pool.tokenA}
            live={liveA}
            loading={tokenAQuery.isLoading}
            error={tokenAQuery.data?.error ?? (tokenAQuery.error?.message ?? null)}
            onOpen={() => router.push({ pathname: "/token/[mint]", params: { mint: pool.tokenA.mint } })}
          />
          <TokenCheckCard
            token={pool.tokenB}
            live={liveB}
            loading={tokenBQuery.isLoading}
            error={tokenBQuery.data?.error ?? (tokenBQuery.error?.message ?? null)}
            onOpen={() => router.push({ pathname: "/token/[mint]", params: { mint: pool.tokenB.mint } })}
          />
          <Text className="font-sans mt-1 text-[12px] leading-5 text-muted">
            Authorities are read live from Solana when available. Holder concentration, trust score,
            and copycat checks come from the dated CoinGecko snapshot.
          </Text>
        </View>

        <View className="mt-7">
          <SectionTitle kicker="Your starting point" title="Deposit split" />
          <SplitCard pool={pool} />
        </View>

        <View className="mt-7">
          <SectionTitle kicker="Keep learning" title="LP Army Academy" />
          <Card>
            <View className="flex-row items-center gap-3">
              <View className="h-11 w-11 items-center justify-center rounded-2xl bg-accentSoft">
                <Ionicons name="school-outline" size={21} color={K.accent} />
              </View>
              <View className="flex-1">
                <Text className="text-sm font-semibold text-foreground">
                  A free course from Liquidity Providers
                </Text>
                <Text className="font-sans mt-1 text-xs leading-5 text-muted">
                  Go deeper on ranges, fees, and risk with the LP Army Academy. Plunko&apos;s lessons are
                  a plain-language warm-up, not a replacement.
                </Text>
              </View>
            </View>
            <Button
              label="Open LP Army Academy"
              variant="secondary"
              icon="open-outline"
              onPress={() => {
                void Linking.openURL("https://www.lparmy.com/academy");
              }}
              style={{ marginTop: 14 }}
            />
          </Card>
        </View>

        <View className="mt-5">
          <Disclosure>
            A pool guide is a set of facts, not a safety score or a promise. The snapshot was built{" "}
            {new Date(pool.builtAt).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
            . Live token checks may be newer than the pool numbers. Plunko never fills a missing value
            with zero.
          </Disclosure>
        </View>
        <View className="mt-4">
          <DataCredits sources={["geckoterminal"]} detail={`snapshot built ${DATASET_META.builtAt}`} />
        </View>
      </ScrollView>
      {sheet}
    </ScreenContainer>
  );
}
