// The past-days chart of a profile (it was the Backtest screen until 9 Dec 2026 evening; the
// profile detail shows it now). Summary first: the sentence, the number, one short line and the
// chart. The worst moment, the lines in reais, each part and every source sit in one Details.
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { ErrorNote } from "@/components/kobby/plan-ui";
import { ChartLegend, PriceChart } from "@/components/kobby/price-chart";
import { AdvancedDisclosure, BacktestCredits, DataCredits } from "@/components/kobby/trust";
import { Card, K, TonePill } from "@/components/kobby/ui";
import { readRegionHints } from "@/lib/device-region";
import { trackOnce } from "@/lib/data/events";
import { trpc } from "@/lib/trpc";
import type { BacktestResult } from "@/shared/backtest";
import type { Split } from "@/shared/best-fit";
import { useT } from "@/lib/i18n/use-copy";
import { dayLabel, stampLabel, type Currency } from "@/shared/goals";
import type { Tr } from "@/shared/i18n/catalog";
import { formatMoney, formatPercent } from "@/shared/i18n/format";
import { PART_LABEL, backtestComparison, backtestCredits, backtestReadingLine, backtestRequest, partForBacktestId, planStart, startReason, utcDay } from "@/shared/plan";
import { plainErrorT } from "@/shared/plain-error";
import { DETAILS_TITLE } from "@/shared/summary";
import { REAIS_SOURCE_NOTE, WHY_DOLLARS_TITLE, reaisLines, showReaisLines, whyDollarsLines } from "@/shared/reais";

function money(value: number, result: BacktestResult, tr: Tr): string {
  const cents = Math.round(value * 100) / 100;
  return formatMoney(cents, result.currency, tr.locale, { decimals: cents % 1 === 0 ? 0 : 2 });
}

function oldestFetch(result: BacktestResult): string | null {
  let oldest: string | null = null;
  for (const source of result.sources) if (!oldest || source.fetchedAt < oldest) oldest = source.fetchedAt;
  return oldest;
}

/**
 * Summary first: the sentence, the number, one short line and the chart. The worst moment, the
 * lines in reais, each part and every source sit in the card's one Details.
 */
export function Result({ result, startNote }: { result: BacktestResult; startNote: string }) {
  const tr = useT();
  const B = tr.copy.backtest;
  const day = (d: string) => dayLabel(d, true, tr.copy.dates);
  const pct = (n: number, digits: number) => formatPercent(n, tr.locale, digits);
  const signed = (n: number, digits: number) => `${n >= 0 ? "+" : ""}${pct(n, digits)}`;
  const m = (value: number) => money(value, result, tr);
  const worstIndex = result.path.findIndex((p) => p.day === result.worst.day);
  const neverBelow = result.worst.drawdownPct === 0 || result.worst.value >= result.startValue;
  const sol = result.parts.find((p) => partForBacktestId(p.id) === "jitosol");
  const comparison = backtestComparison(result);
  const mid = result.path[Math.floor((result.path.length - 1) / 2)];
  const from = day(result.start);
  const to = day(result.end);
  return (
    <Card>
      {result.mode === "snapshot" ? (
        <View className="mb-3">
          <TonePill tone="watch">{B.snapshot(stampLabel(oldestFetch(result), tr.copy.dates))}</TonePill>
        </View>
      ) : null}
      <Text className="font-sans text-[15px] leading-6 text-foreground">
        {B.putInOn(m(result.startValue), from)}
      </Text>
      <Text className="mt-1 font-display text-[40px] leading-[46px]" style={{ color: K.accentText }}>
        {m(result.endValue)}
      </Text>
      <Text className="font-sans text-sm text-muted">
        {B.overDays(signed(result.returnPct, 2), result.days)}
        {result.cdb ? ` ${B.cdbSameDays(m(result.cdb.endValue))}` : ""}
      </Text>

      <View className="mt-4">
        <PriceChart
          height={200}
          series={[
            { id: "plan", values: result.path.map((p) => p.value), label: B.thisProfile, color: K.accent, fill: true, endDot: true, emphasis: true },
            { id: "compare", values: comparison.values, label: comparison.legend, color: K.secondary, dash: "6 5" },
          ]}
          startLabel={from}
          midLabel={mid ? day(mid.day) : undefined}
          endLabel={to}
          formatValue={m}
          rangeLabel={tr.copy.home.goal.plan}
          rangeWords={tr.copy.home.chartRange}
          marker={neverBelow || worstIndex < 0 ? null : worstIndex}
          label={B.chartA11y(from, to, m(result.startValue), m(result.endValue), comparison.legend.toLowerCase())}
        />
        <ChartLegend
          series={[
            { id: "plan", label: B.thisProfile, color: K.accent },
            { id: "compare", label: comparison.legend, color: K.secondary, dash: "6 5" },
          ]}
        />
      </View>
      <View className="mt-2">
        <BacktestCredits sources={backtestCredits(result)} />
      </View>

      <View className="mt-3">
        <AdvancedDisclosure title={DETAILS_TITLE}>
          <Text className="font-sans text-[13px] leading-5 text-foreground">
            {neverBelow
              ? B.neverBelow
              : B.worst(m(result.worst.value), day(result.worst.day), pct(Math.abs(result.worst.drawdownPct), 1))}
          </Text>
          <Text className="font-sans text-xs leading-5 text-muted">{startNote}</Text>
          {result.cdb ? (
            <Text className="font-sans text-[13px] leading-5 text-muted">
              {B.cdbHalf(comparison.legend, m(result.cdb.endValue))}
            </Text>
          ) : null}
          {result.reais ? (
            <View className="rounded-xl border p-3" style={{ borderColor: K.border, backgroundColor: K.surface2 }}>
              <Text className="text-[13px] font-semibold text-foreground">{B.inReais}</Text>
              {reaisLines(result.reais).map((line) => (
                <Text key={line} className="font-sans mt-1 text-[13px] leading-5 text-foreground">
                  {line}
                </Text>
              ))}
              <Text className="font-sans mt-1 text-[12px] leading-5 text-muted">{REAIS_SOURCE_NOTE}</Text>
              {result.reais.fxSource === "CoinGecko" ? <DataCredits sources={["coingecko", "bcb"]} /> : <DataCredits sources={["bcb"]} />}
            </View>
          ) : null}
          {sol ? (
            <Text className="font-sans text-[13px] leading-5 text-muted">
              {B.solAlone(m(sol.startValue), m(sol.endValue), pct(sol.returnPct, 1))}
            </Text>
          ) : null}
          {result.parts.map((p) => {
            const id = partForBacktestId(p.id);
            return (
              <Text key={p.id} className="font-sans text-xs leading-5 text-muted">
                {B.part(pct(p.pct, 0), id ? (tr.copy.plan.partLabel[id] ?? PART_LABEL[id]) : p.id, m(p.startValue), m(p.endValue), pct(p.returnPct, 2))}
              </Text>
            );
          })}
          {comparison.note ? <Text className="font-sans text-xs leading-5 text-muted">{comparison.note}</Text> : null}
          {result.notes.map((note) => (
            <Text key={note} className="font-sans text-xs leading-5 text-muted">
              {note}
            </Text>
          ))}
          {result.gaps.map((gap) => (
            <Text key={`${gap.source}-${gap.from}`} className="font-sans text-xs leading-5 text-muted">
              {B.gap(gap.source, gap.days, day(gap.from), day(gap.to), gap.filled)}
            </Text>
          ))}
          {result.sources.map((source) => (
            <Text key={source.url} className="font-sans text-xs leading-5 text-muted">
              {B.sourceRead(source.label, stampLabel(source.fetchedAt, tr.copy.dates))}
            </Text>
          ))}
          <Text className="font-sans text-xs leading-5 text-muted">{B.heldNote}</Text>
        </AdvancedDisclosure>
      </View>
    </Card>
  );
}

/** "Why dollars, if a CDB pays more?": the honest line in sight, the reasoning in Details. */
function WhyDollars({ why }: { why: { summary: string; details: string[] } }) {
  return (
    <Card>
      <Text className="text-[15px] font-semibold text-foreground">{WHY_DOLLARS_TITLE}</Text>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-foreground">{why.summary}</Text>
      <DataCredits sources={["bcb"]} />
      <AdvancedDisclosure title={DETAILS_TITLE}>
        {why.details.map((line) => (
          <Text key={line} className="font-sans text-[13px] leading-5 text-foreground">
            {line}
          </Text>
        ))}
        <Text className="font-sans text-[12px] leading-5 text-muted">{REAIS_SOURCE_NOTE}</Text>
      </AdvancedDisclosure>
    </Card>
  );
}

/** A profile on real past days: kobby.backtest for its split, the chart, then why-dollars for a saver in Brazil. */
export function ProfileBacktest({ split, goal }: { split: Split; goal: { currency: Currency; target: number | null; phrase: string } }) {
  // One calendar day per visit, so the query (and its cache) does not move while it runs.
  const [today] = useState(() => utcDay(new Date()));
  const tr = useT();
  // A saver in Brazil with a goal that is not in reais also sees the result in reais.
  const reais = useMemo(() => showReaisLines(goal.currency, readRegionHints()), [goal.currency]);
  const input = backtestRequest(split, { currency: goal.currency, target: goal.target }, today, { reais });
  const { limitedBy } = planStart(split.parts, today);
  const query = trpc.kobby.backtest.useQuery(input, { staleTime: 10 * 60_000, retry: 1 });
  // The first time the user's own plan on past days is on screen.
  const pastDaysSeen = query.isSuccess;
  useEffect(() => {
    if (pastDaysSeen) trackOnce("number-past-days", "number_seen", "past_days");
  }, [pastDaysSeen]);
  if (query.isPending) {
    return (
      <Card>
        <View className="flex-row items-center gap-3" accessibilityLiveRegion="polite">
          <ActivityIndicator color={K.accentText} />
          <Text className="font-sans flex-1 text-sm text-muted">{backtestReadingLine(input)}</Text>
        </View>
      </Card>
    );
  }
  if (query.isError) {
    return (
      <Card>
        <ErrorNote {...plainErrorT("runBacktest", query.error, tr)} onRetry={() => void query.refetch()} />
      </Card>
    );
  }
  const why = whyDollarsLines({
    currency: goal.currency,
    hints: readRegionHints(),
    reais: query.data.reais,
    planReturnPct: query.data.returnPct,
    days: query.data.days,
    start: query.data.start,
    end: query.data.end,
    target: goal.target,
    phrase: goal.phrase,
  });
  return (
    <View className="gap-3">
      <Result result={query.data} startNote={startReason(limitedBy)} />
      {why ? <WhyDollars why={why} /> : null}
    </View>
  );
}
