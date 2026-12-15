// The profile pieces (founder, 9 Dec 2026 evening): the three-line chart with its simulate
// controls, and the profile card. Visuals carry the first look; every rate is a past rate from
// Kamino, dated, and labelled "Past rates, not a promise". The chart starts from today's USDC price
// from CoinGecko (the dollar value of the USDC the amount buys), credited under it; no rate is
// CoinGecko's. Rules and copy: shared/profiles.ts.
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { Chip } from "@/components/kobby/learn-ui";
import { SplitBar } from "@/components/kobby/plan-ui";
import { ChartLegend, PriceChart, type ChartSeries } from "@/components/kobby/price-chart";
import { CoinGeckoAttribution, DataCredits } from "@/components/kobby/trust";
import { K, TonePill } from "@/components/kobby/ui";
import { FONT } from "@/lib/font-names";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import { interestLines, interestSummary } from "@/shared/profile-chart";
import { stampLabel } from "@/shared/goals";
import type { Tr } from "@/shared/i18n/catalog";
import { currencySymbol, formatAmount } from "@/shared/i18n/format";
import { MONTH_CHIPS, parseTarget } from "@/shared/onboarding";
import {
  PROFILES,
  aboutRateLine,
  exampleLine,
  profileRatePct,
  profileSplit,
  type Example,
  type ProfileId,
} from "@/shared/profiles";

import { usdcReadLine, usdcTodayLine } from "@/shared/usdc-today";
import type { VaultRates } from "@/shared/vault";

/** Each profile's line on the chart: told apart by lightness and by dash, always next to its name. */
export const PROFILE_LINE: Record<ProfileId, { color: string; dash?: string }> = {
  conservative: { color: K.infoText, dash: "2 5" },
  balanced: { color: K.accentText, dash: "7 5" },
  aggressive: { color: K.accent },
};

export { exampleSeries } from "@/shared/profile-chart";

/** The three interest lines, styled: each profile told apart by lightness and dash, next to its name. */
export function profileChartSeries(example: Example, rates: VaultRates | null | undefined, selected: ProfileId, usdcUsd: number | null = null, t?: Tr): ChartSeries[] {
  return interestLines(example, rates, usdcUsd, t).map((line) => ({
    ...line,
    color: PROFILE_LINE[line.id].color,
    dash: PROFILE_LINE[line.id].dash,
    emphasis: line.id === selected,
    endDot: line.id === selected,
  }));
}

/**
 * The chart at the top of the profile screen: what the example becomes under each profile, then
 * the simulate controls (monthly amount and months, as chips plus a field). The controls change
 * only this chart, never the goal.
 */
export function ProfileChart({
  example,
  onExample,
  rates,
  ratesPending,
  selected,
}: {
  example: Example;
  onExample: (example: Example) => void;
  rates: VaultRates | null | undefined;
  ratesPending: boolean;
  selected: ProfileId;
}) {
  const t = useT();
  const CHART = t.copy.home.profileChart;
  const pastRates = t.copy.plan.profiles.footer;
  // Today's USDC price from CoinGecko starts the chart; unread, the chart stays in USDC at $1.
  const usdc = trpc.kobby.usdcPrice.useQuery(undefined, { staleTime: 60_000, retry: 1 });
  const usdcUsd = usdc.data?.ok ? usdc.data.usd : null;
  const series = profileChartSeries(example, rates, selected, usdcUsd, t);
  const readAt = rates && rates.ok ? stampLabel(rates.readAt, t.copy.dates) : null;
  const what = example.kind === "monthly" ? CHART.monthlyWhat(formatAmount(Math.round(example.monthly), "USD", t.locale)) : CHART.lumpWhat(formatAmount(example.amount, "USD", t.locale));
  const label = CHART.chartA11y(what, example.months, pastRates);
  const line = interestSummary(example, interestLines(example, rates, usdcUsd, t), usdcUsd, t);
  return (
    <View className="gap-2">
      {series.length > 0 ? (
        <>
          <Text className="font-sans text-[13px] font-semibold text-foreground">{CHART.interestTitle}</Text>
          <PriceChart height={170} series={series} label={label} startLabel={CHART.today} endLabel={CHART.months(example.months)} formatValue={(v) => `+${formatAmount(Math.round(v), "USD", t.locale)}`} rangeLabel={CHART.interest} rangeWords={t.copy.home.chartRange} />
          <ChartLegend series={series} />
          {line ? (
            <Text className="font-sans text-[13px] leading-5 text-foreground" accessibilityLiveRegion="polite">
              {line}
            </Text>
          ) : null}
        </>
      ) : (
        <Text className="font-sans text-[13px] leading-5 text-muted" accessibilityLiveRegion="polite">
          {ratesPending ? CHART.reading : CHART.unread}
        </Text>
      )}
      {usdc.data?.ok ? (
        <View>
          <Text className="font-sans text-[12px] leading-5 text-foreground">{usdcTodayLine(usdc.data.usd, t)}</Text>
          <CoinGeckoAttribution detail={usdcReadLine(usdc.data.readAt, usdc.data.stale, t)} />
        </View>
      ) : null}
      <Text className="font-sans text-[12px] font-semibold leading-5 text-foreground">{pastRates}</Text>
      <DataCredits sources={["kamino"]} detail={readAt ? CHART.ratesRead(readAt) : null} />
      <SimulateControls example={example} onExample={onExample} />
    </View>
  );
}

const MONTHLY_CHIPS = [50, 100, 250] as const;

/** "Simulate": a monthly amount and a number of months, as chips plus a field. */
export function SimulateControls({ example, onExample }: { example: Example; onExample: (example: Example) => void }) {
  const t = useT();
  const CHART = t.copy.home.profileChart;
  const monthly = example.kind === "monthly" ? example.monthly : null;
  const [typed, setTyped] = useState(monthly !== null && !MONTHLY_CHIPS.includes(Math.round(monthly) as (typeof MONTHLY_CHIPS)[number]) ? String(Math.round(monthly)) : "");
  const setMonthly = (value: number) => onExample({ kind: "monthly", monthly: value, months: example.months });
  return (
    <View className="gap-2" accessibilityLabel={CHART.simulate}>
      <Text className="text-[13px] font-semibold text-foreground">{CHART.simulateMonth}</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        {MONTHLY_CHIPS.map((m) => (
          <Chip key={m} label={formatAmount(m, "USD", t.locale)} selected={monthly !== null && Math.round(monthly) === m && typed === ""} onPress={() => { setTyped(""); setMonthly(m); }} />
        ))}
        {/* The typed amount carries its currency, as the chips beside it do ("84" alone read as no money at all). */}
        <View style={{ minHeight: 44, minWidth: 110, flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: K.border, borderRadius: 99, paddingHorizontal: 14, backgroundColor: K.surface }}>
          <Text style={{ color: typed === "" ? K.secondary : K.text, fontFamily: FONT.textSemibold, fontSize: 14 }}>{currencySymbol("USD", t.locale)}</Text>
          <TextInput
            value={typed}
            onChangeText={(text) => {
              const clean = text.replace(/[^\d]/g, "").slice(0, 6);
              setTyped(clean);
              const value = parseTarget(clean);
              if (value !== null) setMonthly(value);
            }}
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder={CHART.other}
            placeholderTextColor={K.secondary}
            accessibilityLabel={CHART.monthlyA11y}
            style={{ flex: 1, minHeight: 42, minWidth: 56, color: K.text, fontFamily: FONT.textSemibold, fontSize: 14 }}
          />
        </View>
      </View>
      <Text className="text-[13px] font-semibold text-foreground">{CHART.monthsLabel}</Text>
      <View className="flex-row flex-wrap gap-2">
        {MONTH_CHIPS.map((m) => (
          <Chip key={m} label={String(m)} selected={example.months === m} onPress={() => onExample({ ...example, months: m })} />
        ))}
      </View>
    </View>
  );
}

/**
 * One profile, summary first: its name, "About X% a year", the example line, the split bar and
 * that it can lose money. The card is a radio: tapping it picks it. "What's inside" opens the detail.
 */
export function ProfileCard({
  id,
  selected,
  suggested,
  rates,
  example,
  goalBy,
  onPick,
  onOpen,
}: {
  id: ProfileId;
  selected: boolean;
  suggested: boolean;
  rates: VaultRates | null | undefined;
  example: Example;
  goalBy: string | null;
  onPick: () => void;
  onOpen: () => void;
}) {
  const t = useT();
  const CHART = t.copy.home.profileChart;
  const profile = PROFILES[id];
  const name = t.copy.plan.profiles.names[id];
  const canLose = t.copy.home.canLoseShort;
  const pct = profileRatePct(id, rates);
  const rate = aboutRateLine(pct, t);
  const line = exampleLine(example, pct, example.kind === "monthly" ? goalBy : null, t);
  return (
    <View style={{ borderRadius: 12, borderWidth: selected ? 2 : 1, borderColor: selected ? K.accent : K.border, backgroundColor: K.surface }}>
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected, checked: selected }}
        accessibilityLabel={`${name}${suggested ? `, ${CHART.suggestion}` : ""}. ${rate ?? CHART.rateUnread}. ${line ?? ""} ${canLose}`}
        onPress={onPick}
        style={{ minHeight: 44, padding: 14 }}
      >
        <View className="flex-row items-center gap-2">
          <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20} color={selected ? K.accentText : K.secondary} />
          <Ionicons name={profile.icon} size={18} color={K.accentText} />
          <Text className="flex-1 text-[17px] font-semibold text-foreground">{name}</Text>
          {suggested ? (
            <TonePill tone="info" compact>
              {CHART.suggestion}
            </TonePill>
          ) : null}
        </View>
        <Text className="mt-2 font-display text-[24px] leading-[30px]" style={{ color: K.accentText }}>
          {rate ?? "…"}
        </Text>
        {line ? <Text className="font-sans text-[13px] leading-5 text-foreground">{line}</Text> : null}
        <View className="mt-3">
          <SplitBar split={profileSplit(id)} />
        </View>
        <Text className="font-sans mt-2 text-[13px] leading-5 text-muted">{canLose}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={CHART.insideA11y(name)}
        onPress={onOpen}
        className="flex-row items-center gap-1 px-4 pb-3"
        style={{ minHeight: 44 }}
      >
        <Text className="font-sans text-[13px] font-semibold text-primary underline">{CHART.inside}</Text>
        <Ionicons name="chevron-forward" size={14} color={K.accentText} />
      </Pressable>
    </View>
  );
}
