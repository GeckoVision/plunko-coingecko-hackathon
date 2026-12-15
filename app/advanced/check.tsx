import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { FONT } from "@/lib/font-names";
import { ScreenContainer } from "@/components/screen-container";
import { DataCredits } from "@/components/kobby/trust";
import {
  BackButton,
  Button,
  Card,
  Disclosure,
  Eyebrow,
  K,
  SectionTitle,
  SourceLine,
  TonePill,
  TokenMark,
  useSourceSheet,
} from "@/components/kobby/ui";
import {
  DATASET_META,
  LOOKALIKES,
  LOOKALIKE_SYMBOLS,
  POOLS,
  formatUsd,
  lookalikeMatches,
  poolFeeLabel,
  poolFlags,
  poolLiquidity,
  poolSearchText,
  poolSubtitle,
  poolVerdict,
  sourceSummary,
  type PoolGuide,
  type Tone,
} from "@/shared/kobby";

type Mode = "pools" | "tokens";
type ProtocolFilter = "All" | "DLMM" | "DAMM v2";

function PoolCard({ pool }: { pool: PoolGuide }) {
  const verdict = poolVerdict(pool);
  const flags = poolFlags(pool).filter((flag) => flag.tone === "watch" || flag.tone === "unknown");
  const fee = poolFeeLabel(pool);
  const liquidity = poolLiquidity(pool);
  const subtitle = poolSubtitle(pool);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Check ${pool.pair}`}
      onPress={() => router.push({ pathname: "/pool/[address]", params: { address: pool.address } })}
      style={({ pressed }) => ({ opacity: pressed ? 0.86 : 1 })}
    >
      <Card className="mb-3">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1">
            <View className="flex-row items-center gap-2">
              <TonePill tone={pool.protocol === "DLMM" ? "info" : "good"} compact>
                {pool.protocol}
              </TonePill>
              <Text className="text-[11px] font-semibold uppercase text-muted">
                {pool.baseFeePct === null
                  ? "fee can't tell"
                  : `${fee.value} ${fee.label.toLowerCase()}${fee.note ? ` · ${fee.note}` : ""}`}
              </Text>
            </View>
            <Text className="mt-2 font-display text-[24px] leading-8 text-foreground">
              {pool.pair}
            </Text>
            <Text className="font-sans mt-0.5 text-[12px] text-muted" numberOfLines={1}>
              {subtitle.tokens}
            </Text>
            <Text className="font-sans mt-0.5 text-[12px] text-muted">{subtitle.identity}</Text>
            <Text className="font-sans mt-1 text-[12px] text-muted">
              {liquidity.note
                ? `Liquidity can't tell (${liquidity.note})`
                : `${formatUsd(liquidity.value, true)} liquidity`}{" "}
              · {formatUsd(pool.volume24hUsd, true)} volume (24h)
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={K.secondary} />
        </View>
        <View className="mt-4 flex-row items-center justify-between gap-2">
          <TonePill tone={verdict.tone as Tone} compact>
            {verdict.label}
          </TonePill>
          <Text className="font-sans text-[12px] text-muted">
            {flags.length === 0 ? "no flags in this snapshot" : `${flags.length} thing${flags.length === 1 ? "" : "s"} to know`}
          </Text>
        </View>
      </Card>
    </Pressable>
  );
}

function TokenResult({ mint }: { mint: string }) {
  const token = LOOKALIKES.find((candidate) => candidate.mint === mint);
  if (!token) return null;
  const tone: Tone = token.listed ? "good" : "watch";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/token/[mint]", params: { mint } })}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 11,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <TokenMark symbol={token.symbol} size={34} />
      <View className="flex-1">
        <View className="flex-row items-center gap-2">
          <Text className="text-sm font-semibold text-foreground">{token.symbol}</Text>
          <TonePill tone={tone} compact>
            {token.listed ? "CoinGecko-listed" : "not listed"}
          </TonePill>
        </View>
        <Text className="font-sans mt-0.5 text-[12px] text-muted" numberOfLines={1}>
          {token.name} · {token.mint.slice(0, 5)}…{token.mint.slice(-5)}
        </Text>
      </View>
      <Ionicons name="arrow-forward" size={16} color={K.secondary} />
    </Pressable>
  );
}

export default function CheckScreen() {
  const { show, sheet } = useSourceSheet();
  const [mode, setMode] = useState<Mode>("pools");
  const [query, setQuery] = useState("");
  const [protocol, setProtocol] = useState<ProtocolFilter>("All");
  const [tokenQuery, setTokenQuery] = useState("");

  const filteredPools = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return POOLS.filter((pool) => {
      if (protocol !== "All" && pool.protocol !== protocol) return false;
      if (!normalized) return true;
      return poolSearchText(pool).includes(normalized);
    });
  }, [protocol, query]);

  const tokenMatches = useMemo(() => lookalikeMatches(tokenQuery).slice(0, 6), [tokenQuery]);
  const tokenQueryLooksLikeMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(tokenQuery.trim());
  const snapshotSources = sourceSummary(POOLS[0]?.sources ?? {});

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row items-center justify-between">
          <BackButton fallback="/ask" />
          <Pressable
            accessibilityRole="button"
            onPress={() => show(snapshotSources.sources)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 11,
              paddingVertical: 8,
              minHeight: 44,
              borderRadius: 99,
              borderWidth: 1,
              borderColor: K.border,
              backgroundColor: pressed ? K.accentSoft : K.surface,
            })}
          >
            <Ionicons name="leaf-outline" size={14} color={K.accent} />
            <Text className="text-[12px] font-semibold text-primary">Data sources</Text>
          </Pressable>
        </View>

        <View className="mt-6">
          <Eyebrow>Before you put money in</Eyebrow>
          <Text className="mt-2 font-display text-[38px] leading-[42px] text-foreground">
            Let&apos;s look{`\n`}before you leap.
          </Text>
          <Text className="font-sans mt-3 max-w-[320px] text-[15px] leading-6 text-muted">
            See who can mint or freeze each token, how concentrated the holders are, and whether
            someone is using a familiar ticker.
          </Text>
        </View>

        <View className="mt-6 flex-row rounded-2xl bg-surface2 p-1">
          {(["pools", "tokens"] as Mode[]).map((item) => (
            <Pressable
              key={item}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === item }}
              onPress={() => setMode(item)}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: 14,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: mode === item ? K.surface : "transparent",
              }}
            >
              <Text
                className="text-sm font-semibold"
                style={{ color: mode === item ? K.accentText : K.secondary }}
              >
                {item === "pools" ? "Pool checks" : "Token checks"}
              </Text>
            </Pressable>
          ))}
        </View>

        {mode === "pools" ? (
          <>
            <View className="mt-4">
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: K.surface,
                  borderWidth: 1,
                  borderColor: K.border,
                  borderRadius: 18,
                  paddingHorizontal: 14,
                  minHeight: 50,
                }}
              >
                <Ionicons name="search" size={18} color={K.secondary} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search a pair, token, or pool address"
                  placeholderTextColor={K.secondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    color: K.text,
                    fontFamily: FONT.text,
                    fontSize: 14,
                  }}
                />
                {query ? (
                  <Pressable onPress={() => setQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="close-circle" size={18} color={K.secondary} />
                  </Pressable>
                ) : null}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3">
                <View className="flex-row gap-2">
                  {(["All", "DLMM", "DAMM v2"] as ProtocolFilter[]).map((item) => (
                    <Pressable
                      key={item}
                      onPress={() => setProtocol(item)}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 9,
                        borderRadius: 99,
                        borderWidth: 1,
                        borderColor: protocol === item ? K.accent : K.border,
                        backgroundColor: protocol === item ? K.accent : K.surface,
                      }}
                    >
                      <Text
                        className="text-xs font-semibold"
                        style={{ color: protocol === item ? K.onAccent : K.secondary }}
                      >
                        {item}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            </View>

            <View className="mt-5">
              <SectionTitle
                kicker={`${filteredPools.length} pools in this snapshot`}
                title="Widely used pools"
                right={<Text className="font-sans text-[12px] text-muted">by 24h volume</Text>}
              />
              {filteredPools.length === 0 ? (
                <Card>
                  <Text className="text-base font-semibold text-foreground">No pool matched</Text>
                  <Text className="font-sans mt-1 text-sm leading-6 text-muted">
                    This snapshot covers 50 widely used DLMM and DAMM v2 pools. Try a token symbol
                    or clear the filter.
                  </Text>
                </Card>
              ) : (
                filteredPools.map((pool) => <PoolCard key={pool.address} pool={pool} />)
              )}
            </View>
          </>
        ) : (
          <View className="mt-5">
            <Text className="font-sans text-sm leading-6 text-muted">
              A familiar ticker is not proof. Paste a mint address for a live on-chain check, or
              start with a symbol to compare the known tokens.
            </Text>
            <View
              style={{
                marginTop: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                backgroundColor: K.surface,
                borderWidth: 1,
                borderColor: K.border,
                borderRadius: 18,
                paddingHorizontal: 14,
                minHeight: 50,
              }}
            >
              <Ionicons name="finger-print-outline" size={18} color={K.secondary} />
              <TextInput
                value={tokenQuery}
                onChangeText={setTokenQuery}
                placeholder="Symbol or mint address"
                placeholderTextColor={K.secondary}
                autoCapitalize="none"
                autoCorrect={false}
                style={{
                  flex: 1,
                  minHeight: 48,
                  color: K.text,
                  fontFamily: FONT.text,
                  fontSize: 14,
                }}
              />
            </View>
            {tokenQueryLooksLikeMint ? (
              <Button
                label="Check this mint live"
                icon="shield-checkmark-outline"
                onPress={() => router.push({ pathname: "/token/[mint]", params: { mint: tokenQuery.trim() } })}
                style={{ marginTop: 10, minHeight: 46 }}
              />
            ) : null}

            <View className="mt-5">
              <SectionTitle kicker="Known symbols" title="Lookalike starter list" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View className="flex-row gap-2">
                  {LOOKALIKE_SYMBOLS.slice(0, 14).map((symbol) => (
                    <Pressable
                      key={symbol}
                      onPress={() => setTokenQuery(symbol)}
                      style={{
                        paddingHorizontal: 13,
                        paddingVertical: 9,
                        borderRadius: 99,
                        backgroundColor: tokenQuery === symbol ? K.accent : K.surface,
                        borderWidth: 1,
                        borderColor: tokenQuery === symbol ? K.accent : K.border,
                      }}
                    >
                      <Text
                        className="text-xs font-semibold"
                        style={{ color: tokenQuery === symbol ? K.onAccent : K.secondary }}
                      >
                        {symbol}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            </View>

            {tokenMatches.length > 0 ? (
              <Card className="mt-5">
                <Text className="text-base font-semibold text-foreground">
                  {tokenMatches.length} result{tokenMatches.length === 1 ? "" : "s"} for “{tokenQuery}”
                </Text>
                <Text className="font-sans mt-1 text-xs leading-5 text-muted">
                  Ranked CoinGecko-listed tokens first. A lower row may be a copycat.
                </Text>
                <View className="mt-3">
                  {tokenMatches.map((token, index) => (
                    <View key={token.mint}>
                      {index > 0 ? <View className="h-px bg-border" /> : null}
                      <TokenResult mint={token.mint} />
                    </View>
                  ))}
                </View>
              </Card>
            ) : tokenQuery.trim() ? (
              <Card className="mt-5">
                <Text className="text-base font-semibold text-foreground">
                  Not in the known-symbol snapshot
                </Text>
                <Text className="font-sans mt-1 text-sm leading-6 text-muted">
                  Plunko won&apos;t guess from a name alone. Paste the full mint address to run a
                  live Solana mint check.
                </Text>
                {tokenQueryLooksLikeMint ? (
                  <Button
                    label="Check this mint"
                    onPress={() =>
                      router.push({ pathname: "/token/[mint]", params: { mint: tokenQuery.trim() } })
                    }
                    style={{ marginTop: 12, minHeight: 46 }}
                  />
                ) : (
                  <Text className="font-sans mt-2 text-xs leading-5 text-muted">
                    Paste the full mint address in the search box above to run a live check.
                  </Text>
                )}
              </Card>
            ) : null}

            <View className="mt-5">
              <SectionTitle kicker="The one habit" title="Check the mint, not the ticker" />
              <Card>
                <View className="flex-row items-start gap-3">
                  <View className="h-10 w-10 items-center justify-center rounded-full bg-accentSoft">
                    <Ionicons name="eye-outline" size={20} color={K.accent} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-foreground">
                      Two tokens can share a name.
                    </Text>
                    <Text className="font-sans mt-1 text-sm leading-6 text-muted">
                      The symbol is a label anyone can copy. The mint address is the identity. Plunko
                      compares the address and shows when the same symbol appears more than once.
                    </Text>
                  </View>
                </View>
              </Card>
            </View>
          </View>
        )}

        <View className="mt-7">
          <SourceLine
            sources={snapshotSources.sources}
            onPress={() => show(snapshotSources.sources)}
            readAt={DATASET_META.builtAt}
          />
          <View className="mt-2">
            <DataCredits sources={["geckoterminal"]} detail={`snapshot built ${DATASET_META.builtAt}`} />
          </View>
          <Text className="font-sans mt-1 text-[12px] leading-5 text-muted">
            Null values are shown as &ldquo;can&apos;t tell&rdquo;, never zero.
          </Text>
          <View className="mt-4">
            <Disclosure>
              A check is not a promise and not a recommendation. Authorities, holder
              concentration, trust scores, and lookalike counts are facts to understand alongside
              the pool&apos;s liquidity, volume, and your own research.
            </Disclosure>
          </View>
        </View>
      </ScrollView>
      {sheet}
    </ScreenContainer>
  );
}
