import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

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
import { AdvancedDisclosure, DataCredits, OutcomeList, TrustLine, VerdictBanner } from "@/components/kobby/trust";
import { trpc } from "@/lib/trpc";
import {
  DATASET_META,
  LOOKALIKES,
  POOLS,
  authorityDisplay,
  authorityState,
  canonicalForSymbol,
  formatAmount,
  formatDateTime,
  formatPercent,
  isCanonicalMint,
  lookalikeForMint,
  parseExtensions,
  shortProgram,
  sourceSummary,
  tokenFlags,
  truncateAddress,
  verdictFromFlags,
  type LookalikeToken,
  type Tone,
  type TokenGuide,
} from "@/shared/kobby";
import { issuerAuthoritySentence, knownIssuerForMint } from "@/shared/knownIssuers";
import type { TokenCheckView } from "@/shared/portfolio";
import { TRUST_COPY, outcomeRows, riskVerdict } from "@/shared/trust-copy";

type SnapshotToken =
  | { kind: "lookalike"; token: LookalikeToken }
  | { kind: "pool"; token: TokenGuide; poolPair: string }
  | null;

function findSnapshot(mint: string): SnapshotToken {
  const lookalike = lookalikeForMint(mint);
  if (lookalike) return { kind: "lookalike", token: lookalike };
  for (const pool of POOLS) {
    for (const token of [pool.tokenA, pool.tokenB]) {
      if (token.mint === mint) return { kind: "pool", token, poolPair: pool.pair };
    }
  }
  return null;
}

const ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function AuthorityRow({
  title,
  value,
  heldByKnownIssuer,
  detail,
}: {
  title: string;
  value: string | null;
  heldByKnownIssuer: boolean;
  detail: string;
}) {
  const state = authorityDisplay(value, heldByKnownIssuer);
  return (
    <View className="border-t border-border py-3.5">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-sm font-semibold text-foreground">{title}</Text>
        <TonePill tone={state.tone} compact>
          {state.label}
        </TonePill>
      </View>
      <Text className="font-sans mt-1 text-xs leading-5 text-muted">{detail}</Text>
      {value && ADDRESS_PATTERN.test(value) ? (
        <Text className="font-sans mt-1 text-[12px] text-muted" selectable>
          {truncateAddress(value, 8)}
        </Text>
      ) : null}
    </View>
  );
}

function CopyRow({ label, value }: { label: string; value: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <View className="mt-3 flex-row items-center justify-between gap-2 rounded-2xl bg-background p-3">
      <View className="flex-1">
        <Text className="text-[11px] font-semibold uppercase text-muted">{label}</Text>
        <Text className="font-sans mt-1 text-xs text-foreground" selectable>
          {truncateAddress(value, 7)}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Copy ${label}`}
        onPress={() => {
          void Clipboard.setStringAsync(value);
          setCopied(true);
        }}
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          minHeight: 44,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Ionicons name={copied ? "checkmark" : "copy-outline"} size={15} color={K.accent} />
        <Text className="text-[12px] font-semibold text-primary">{copied ? "Copied" : "Copy"}</Text>
      </Pressable>
    </View>
  );
}

export default function TokenScreen() {
  const { mint } = useLocalSearchParams<{ mint?: string }>();
  const mintAddress = typeof mint === "string" ? mint : "";
  const { show, sheet } = useSourceSheet();
  const query = trpc.kobby.token.useQuery(
    { mint: mintAddress },
    { enabled: Boolean(mintAddress), staleTime: 45_000, retry: 1 },
  );

  if (!mintAddress) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title="No token address"
              body="Open a token from the Check tab or a pool guide to see its live checks."
              icon="search-outline"
            />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  const live: TokenCheckView | null = query.data?.data ?? null;
  const serverError = query.data?.error ?? null;
  const snapshot = findSnapshot(mintAddress);
  const snapshotToken = snapshot?.token ?? null;
  const symbol =
    live?.symbol ??
    (snapshot?.kind === "lookalike"
      ? snapshot.token.symbol
      : snapshot?.kind === "pool"
        ? snapshot.token.symbol
        : "Unknown token");
  const name =
    live?.name ??
    (snapshot?.kind === "lookalike" ? snapshot.token.name : null) ??
    (snapshot?.kind === "pool" ? `${snapshot.token.symbol} on ${snapshot.poolPair}` : null);
  const snapshotSources =
    snapshot?.kind === "lookalike"
      ? snapshot.token.sources
      : snapshot?.kind === "pool"
        ? POOLS.find((pool) => pool.pair === snapshot.poolPair)?.sources ?? {}
        : {};
  const snapshotSummary = sourceSummary(snapshotSources);
  // Live authorities win over the snapshot; "known" means the raw value parsed
  // to set or none. A missing value stays "Can't tell", never "Switched off".
  const mintAuthority = live ? live.mintAuthority : (snapshotToken?.mintAuthority ?? null);
  const freezeAuthority = live ? live.freezeAuthority : (snapshotToken?.freezeAuthority ?? null);
  const trustScore = live?.snapshot.trustScore ?? snapshotToken?.trustScore ?? null;
  const top10Pct = live?.snapshot.top10Pct ?? snapshotToken?.top10Pct ?? null;
  const listed = live?.snapshot.listed ?? snapshotToken?.listed ?? null;
  const lookalikeCount =
    live?.snapshot.lookalikeCount ??
    (snapshot?.kind === "lookalike"
      ? snapshot.token.sameSymbolCount
      : LOOKALIKES.filter((candidate) => candidate.symbol === symbol).length || null);
  const program = live?.tokenProgram ?? snapshotToken?.tokenProgram ?? null;
  const rawExtensions = live ? live.extensions : (snapshotToken?.extensions ?? null);
  const extensionList = parseExtensions(rawExtensions);
  const extensions = extensionList.length > 0 ? extensionList.join(", ") : null;
  const flags = tokenFlags(
    {
      mint: mintAddress,
      symbol,
      mintAuthority,
      freezeAuthority,
      extensions: rawExtensions,
      listed,
      trustScore,
      top10Pct,
      lookalikeCount,
    },
    { snapshotBuiltAt: DATASET_META.builtAt, authoritiesLive: Boolean(live) },
  );
  const verdict = verdictFromFlags(flags);
  const plainVerdict = riskVerdict(flags, [mintAddress]);
  const outcomes = outcomeRows({ mint: mintAddress, mintAuthority, freezeAuthority, top10Pct });
  const issuer = knownIssuerForMint(mintAddress);
  const issuerSentence = issuer
    ? issuerAuthoritySentence(
        issuer,
        authorityState(mintAuthority) === "set",
        authorityState(freezeAuthority) === "set",
      )
    : null;
  const canonical = isCanonicalMint(mintAddress);
  const original = canonicalForSymbol(symbol);
  const impersonation = flags.find((flag) => flag.key.endsWith("-impersonation"));
  const copies = LOOKALIKES.filter(
    (candidate) => candidate.mint !== mintAddress && candidate.symbol === symbol,
  ).slice(0, 4);

  if (!live && !snapshot && (query.isError || serverError)) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title="We couldn't read this token"
              body={serverError ?? query.error?.message ?? "The mint address may be wrong, or Solana didn't answer."}
              icon="alert-circle-outline"
            />
            <Button
              label="Try again"
              onPress={() => query.refetch()}
              loading={query.isRefetching}
              style={{ marginTop: 16 }}
            />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row items-center justify-between">
          <BackButton />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show token sources"
            onPress={() => show([...(live?.sources ?? []), ...snapshotSummary.sources])}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <Ionicons name="information-circle-outline" size={22} color={K.accent} />
          </Pressable>
        </View>

        <View className="mt-5 flex-row items-center gap-4">
          <TokenMark symbol={symbol} size={58} />
          <View className="flex-1">
            <Eyebrow>Token check</Eyebrow>
            <Text className="mt-1 font-display text-[32px] leading-9 text-foreground">{symbol}</Text>
            <Text className="font-sans mt-1 text-xs leading-5 text-muted" numberOfLines={2}>
              {name ?? "Name not in the supplied snapshot"}
            </Text>
          </View>
        </View>
        <Text className="font-sans mt-3 text-[12px] text-muted" selectable>
          {mintAddress}
        </Text>

        <View className="mt-4 gap-3">
          <VerdictBanner verdict={plainVerdict} />
          <View className="flex-row flex-wrap items-center gap-2">
            <TonePill tone={verdict.tone as Tone} compact>
              {verdict.label}
            </TonePill>
            <Text className="font-sans flex-1 text-xs leading-5 text-muted">{verdict.detail}</Text>
          </View>
          <TrustLine text={live ? TRUST_COPY.verifiedLive : TRUST_COPY.verified} />
        </View>

        {!live ? (
          <View className="mt-4 rounded-2xl border border-accentLine bg-accentSoft p-4">
            <Text className="text-xs font-semibold text-warning">
              Live read didn&apos;t answer
            </Text>
            <Text className="font-sans mt-1 text-xs leading-5 text-warning">
              {serverError ?? query.error?.message ?? "Showing the dated snapshot below."} The
              snapshot is older than a live Solana read.
            </Text>
            <Button
              label="Try the live check again"
              variant="secondary"
              onPress={() => query.refetch()}
              loading={query.isRefetching}
              style={{ marginTop: 10, minHeight: 40, paddingVertical: 6 }}
            />
          </View>
        ) : null}

        <View className="mt-5">
          <SectionTitle kicker="What it means for you" title="Could someone change your tokens?" />
          <Card>
            <OutcomeList rows={outcomes} />
          </Card>
          <View className="mt-3">
            <AdvancedDisclosure title="Advanced: mint and freeze authorities">
            <View className="flex-row items-center gap-2 rounded-2xl bg-background p-3">
              <Ionicons name="radio-outline" size={16} color={K.accent} />
              <Text className="font-sans flex-1 text-[12px] leading-4 text-muted">
                {live
                  ? `Read live from the Solana mint account at ${formatDateTime(live.readAt)}.`
                  : "Read from the dated GeckoTerminal snapshot. Treat it as older information."}
              </Text>
            </View>
            <View className="mt-2">
              <AuthorityRow
                title="Can new tokens be minted?"
                value={mintAuthority}
                heldByKnownIssuer={Boolean(issuerSentence && issuer?.expectsMintAuthority)}
                detail={
                  issuerSentence && issuer?.expectsMintAuthority
                    ? issuerSentence
                    : "If this is still on, the key holder can create more supply. That can dilute existing holders."
                }
              />
              <AuthorityRow
                title="Can token accounts be frozen?"
                value={freezeAuthority}
                heldByKnownIssuer={Boolean(issuerSentence && issuer?.expectsFreezeAuthority)}
                detail={
                  issuerSentence && issuer?.expectsFreezeAuthority
                    ? issuerSentence
                    : "If this is still on, the key holder can freeze token accounts. That can stop you moving or swapping."
                }
              />
            </View>
            </AdvancedDisclosure>
          </View>
        </View>

        <View className="mt-6">
          <SectionTitle kicker="The numbers" title="Supply and concentration" />
          <Card>
            <View className="flex-row gap-2">
              <View className="flex-1 rounded-2xl bg-background p-3">
                <Text className="text-[11px] font-semibold uppercase text-muted">Total supply</Text>
                <Text className="mt-1 text-base font-semibold text-foreground">
                  {live ? formatAmount(live.supply, 2) : "Can't tell live"}
                </Text>
                <Text className="font-sans mt-0.5 text-[12px] text-muted">
                  {live?.decimals !== null && live?.decimals !== undefined
                    ? `${live.decimals} decimals`
                    : "decimals can't tell"}
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-background p-3">
                <Text className="text-[11px] font-semibold uppercase text-muted">Top 10 hold</Text>
                <Text className="mt-1 text-base font-semibold text-foreground">
                  {top10Pct === null ? "Can't tell" : formatPercent(top10Pct, 0)}
                </Text>
                <Text className="font-sans mt-0.5 text-[12px] text-muted">Snapshot</Text>
              </View>
            </View>
            <View className="mt-2 flex-row gap-2">
              <View className="flex-1 rounded-2xl bg-background p-3">
                <Text className="text-[11px] font-semibold uppercase text-muted">
                  GeckoTerminal score
                </Text>
                <Text className="mt-1 text-base font-semibold text-foreground">
                  {trustScore === null ? "Can't tell" : `${formatPercent(trustScore, 0).replace("%", "")} / 100`}
                </Text>
                <Text className="font-sans mt-0.5 text-[12px] text-muted">
                  {listed === null ? "listing can't tell" : listed ? "Listed" : "Not listed"}
                </Text>
              </View>
              <View className="flex-1 rounded-2xl bg-background p-3">
                <Text className="text-[11px] font-semibold uppercase text-muted">Token program</Text>
                <Text className="mt-1 text-base font-semibold text-foreground">
                  {shortProgram(program)}
                </Text>
                <Text className="font-sans mt-0.5 text-[12px] text-muted">
                  {extensions ? "Has extensions" : "No extra extensions found"}
                </Text>
              </View>
            </View>
            {extensions ? (
              <View className="mt-3 rounded-2xl bg-accentSoft p-3">
                <Text className="text-[12px] font-semibold text-warning">Token-2022 extensions</Text>
                <Text className="font-sans mt-1 text-[12px] leading-5 text-warning">{extensions}</Text>
                {flags
                  .filter((flag) => flag.key.includes("-ext-"))
                  .map((flag) => (
                    <Text key={flag.key} className="mt-1 text-[12px] leading-5 text-warning">
                      {flag.label}: {flag.detail}
                    </Text>
                  ))}
              </View>
            ) : null}
            <Text className="font-sans mt-3 text-[12px] leading-5 text-muted">
              Concentration and the GeckoTerminal score come from the dated on-chain snapshot, not a
              live holder scan. A lower number is a reason to research, not proof of a scam.
            </Text>
            <SourceLine
              sources={snapshotSummary.sources}
              onPress={() => show(snapshotSummary.sources)}
              readAt={DATASET_META.builtAt}
            />
            <DataCredits sources={["geckoterminal"]} detail={`snapshot built ${DATASET_META.builtAt}`} />
          </Card>
        </View>

        <View className="mt-6">
          <SectionTitle kicker="Copycat check" title="Is the ticker telling the truth?" />
          <Card>
            <View className="flex-row items-center gap-2">
              <TonePill
                tone={impersonation ? "watch" : copies.length > 0 ? (canonical ? "info" : "watch") : "good"}
                compact
              >
                {impersonation
                  ? "Look-alike name"
                  : copies.length > 0
                    ? `${copies.length} same-symbol token${copies.length === 1 ? "" : "s"}`
                    : "No copies found"}
              </TonePill>
              <Text className="font-sans text-[12px] text-muted">in the supplied snapshot</Text>
            </View>
            {impersonation ? (
              <Text className="mt-3 text-sm font-semibold leading-6 text-foreground">
                {impersonation.label}
              </Text>
            ) : canonical && copies.length > 0 ? (
              <Text className="mt-3 text-sm font-semibold leading-6 text-foreground">
                Other tokens copy this ticker; this is the original mint.
              </Text>
            ) : !canonical && original && original.mint !== mintAddress ? (
              <Text className="font-sans mt-3 text-sm leading-6 text-foreground">
                The best-known {original.symbol} is {truncateAddress(original.mint, 4)}. This mint is
                different.
              </Text>
            ) : null}
            <Text className="font-sans mt-3 text-sm leading-6 text-muted">
              A familiar symbol is not proof that this is the familiar token. The mint address is the
              real identity. Compare it before you swap, deposit, or approve anything.
            </Text>
            {copies.length > 0 ? (
              <View className="mt-3">
                {copies.map((copy) => (
                  <Pressable
                    key={copy.mint}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${copy.name}`}
                    onPress={() => router.push({ pathname: "/token/[mint]", params: { mint: copy.mint } })}
                    style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
                  >
                    <View className="flex-row items-center justify-between border-t border-border py-2.5">
                      <View className="flex-1">
                        <Text className="text-sm font-semibold text-foreground">{copy.name}</Text>
                        <Text className="font-sans text-[12px] text-muted">{truncateAddress(copy.mint, 6)}</Text>
                      </View>
                      <Text className="text-[12px] font-semibold text-primary">Check</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </Card>
        </View>

        <View className="mt-6">
          <SectionTitle kicker="Use the real identity" title="Copy the mint address" />
          <Card>
            <Text className="font-sans text-sm leading-6 text-muted">
              Send this exact address to your wallet or a swap. Do not trust a ticker or a screenshot.
            </Text>
            <CopyRow label="Mint address" value={mintAddress} />
            <Button
              label="Check another token or pool"
              variant="secondary"
              icon="search-outline"
              onPress={() => router.replace("/advanced/check")}
              style={{ marginTop: 14 }}
            />
          </Card>
        </View>

        <View className="mt-5">
          <Disclosure>
            Plunko can&apos;t see the future or audit a token in one screen. This page shows the checks
            it can source, and says when a value is missing. You decide.
          </Disclosure>
        </View>
      </ScrollView>
      {sheet}
    </ScreenContainer>
  );
}
