// A basket (one plan part) in full, shared by the basket pages and the profile detail. PartDetails
// and PartCheck lived inside the old Plan and Check screens until 9 Dec 2026 evening; they moved
// here unchanged so every screen that shows a basket shows the same facts.
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Answer, SourceLink } from "@/components/kobby/goal-ui";
import { AdvancedDisclosure, OutcomeList, VerdictBanner } from "@/components/kobby/trust";
import { Card, K } from "@/components/kobby/ui";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import type { PlanPartId } from "@/shared/best-fit";
import { liveInstantNow, localPart, partLabel, partOutcomes, partRateLine, partVerdict, vaultPartOf } from "@/shared/plan";
import { zeroFeeLine } from "@/shared/trust-copy";

/**
 * Inside Details: everything about one part. The rate is Kamino's live figure (the same query
 * the mix chooser reads), with its read time; only when that cannot be read does the part show
 * its fixed reading, labelled with its date.
 */
export function PartDetails({ id, pct, learned }: { id: PlanPartId; pct: number; learned: string | null }) {
  const t = useT();
  const V = t.copy.partView;
  const part = localPart(id, t);
  const learnedLabel = t.copy.learn.learnedPart;
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const rate = partRateLine(id, rates.isError ? null : rates.data, t);
  return (
    <View className="border-t border-border pt-3">
      <Text className="text-[14px] font-semibold text-foreground">
        {pct}% {partLabel(id, t)}
      </Text>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-foreground">
        <Text className="font-semibold">{V.canLose} </Text>
        {part.howLose}
      </Text>
      {part.runBy ? <Text className="font-sans mt-2 text-[13px] leading-5 text-muted">{part.runBy}</Text> : null}
      <Text className="font-sans mt-2 text-[13px] leading-5 text-foreground" accessibilityLiveRegion="polite">
        {V.rate(rates.isPending && (id === "steady" || id === "higher") ? V.readingRate : rate.text)}
      </Text>
      {rate.today && !rates.isPending ? <Text className="font-sans text-[13px] leading-5 text-muted">{rate.today}</Text> : null}
      <SourceLink source={rate.source} />
      <Answer q={V.whoPays} a={part.whoPays} />
      <Answer q={V.takeOut} a={part.takeOut} />
      {learned ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push({ pathname: "/lesson/[id]", params: { id: learned } })}
          hitSlop={{ top: 6, bottom: 6 }}
          style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
        >
          <Text className="font-sans text-[13px] font-semibold text-primary underline">{learnedLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// Each vault's figure is live from kobby.vaultInstant (cached 60 s on the server, its last good
// reading up to 15 min marked stale); when it answers ok: false or errors, the dated static line
// stands in. The higher-yield vault's line says plainly that almost nothing can come out instantly.
export function PartCheck({ id, usd }: { id: PlanPartId; usd: number }) {
  const t = useT();
  const V = t.copy.partView;
  const part = localPart(id, t);
  const vaultPart = vaultPartOf(id);
  const reading = trpc.kobby.vaultInstant.useQuery({ part: vaultPart ?? "steady" }, { enabled: vaultPart !== null, staleTime: 60_000, refetchInterval: 60_000, retry: 1 });
  const instant = liveInstantNow(id, usd, reading.isError ? null : reading.data, t);
  const outcomes = partOutcomes(id, t);
  const lose = outcomes.find((row) => row.key === "lose");
  return (
    <Card>
      <Text className="text-[13px] font-semibold text-muted">
        {partLabel(id, t)} · {part.title}
      </Text>
      <View className="mt-3">
        <VerdictBanner verdict={partVerdict(id, t)} />
      </View>
      {/* The queue warning is never behind Details: it stays in sight on the part it belongs to. */}
      {id === "higher" ? (
        <Text className="font-sans mt-3 text-[13px] leading-5" style={{ color: K.watch }}>
          {V.queueWarning}
        </Text>
      ) : null}
      {vaultPart !== null && reading.isPending ? (
        <Text className="font-sans mt-3 text-[13px] leading-5 text-muted">{V.readingVault}</Text>
      ) : instant.yours ? (
        <Text className="mt-3 font-display text-[22px] leading-[28px]" style={{ color: K.accentText }}>
          {instant.yours}
        </Text>
      ) : null}
      {instant.staleLabel ? (
        <Text className="font-sans mt-1 text-[12px] leading-5" style={{ color: K.watch }}>
          {V.stale(instant.staleLabel)}
        </Text>
      ) : null}
      {/* Always in sight before Sign: every part can lose money. How is one tap away. */}
      {lose ? (
        <Text className="font-sans mt-3 text-[13px] font-semibold leading-5 text-foreground">
          {lose.question} {lose.answer}. <Text className="font-normal">{V.seeHow}</Text>
        </Text>
      ) : null}

      <View className="mt-3">
        <AdvancedDisclosure title={V.details}>
          {lose ? (
            <Text className="font-sans text-[13px] leading-5 text-foreground">
              <Text className="font-semibold">{V.howItLoses} </Text>
              {lose.detail}
            </Text>
          ) : null}
          {part.runBy ? <Text className="font-sans text-[13px] leading-5 text-muted">{part.runBy}</Text> : null}
          <Text className="text-[13px] font-semibold text-foreground">{V.comesOutNow}</Text>
          <Text className="font-sans text-[13px] leading-5 text-muted">{instant.line}</Text>
          {instant.source ? <SourceLink source={instant.source} /> : null}
          <OutcomeList rows={outcomes.filter((row) => row.key !== "lose")} />
          {zeroFeeLine(PLUNKO_FEE_BPS, t) ? <Text className="font-sans text-xs text-muted">{zeroFeeLine(PLUNKO_FEE_BPS, t)}.</Text> : null}
        </AdvancedDisclosure>
      </View>
    </Card>
  );
}

