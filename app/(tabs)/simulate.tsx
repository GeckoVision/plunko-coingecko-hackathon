import { router, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { Chip } from "@/components/kobby/learn-ui";
import { DataCredits } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K, Wordmark } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { readRegionHints } from "@/lib/device-region";
import { FONT } from "@/lib/font-names";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { basketRatePct } from "@/shared/baskets";
import { useT } from "@/lib/i18n/use-copy";
import { monthlyAmount, monthsLeft } from "@/shared/goals";
import { formatAmount } from "@/shared/i18n/format";
import { deviceInBrazil } from "@/shared/reais";
import {
  SIM_YEARS,
  defaultMonthly,
  parseMonthly,
  periodLabel,
  simCurrency,
  simulate,
  simWords,
  type SimCurrency,
  simShowsReais,
  type SimRow,
  type SimYears,
} from "@/shared/simulate";
import { strongRows, strongWords } from "@/shared/strong-money";

/** One strong-money row: what the same deposits would hold in dollars, and how far from plain dollars. */
function StrongCard({ name, amount, line, basis, known, a11y }: { name: string; amount: string; line: string; basis: string; known: boolean; a11y: string }) {
  return (
    <Card className="gap-1">
      <View accessible accessibilityLabel={a11y} className="gap-1">
        <View className="flex-row items-baseline justify-between gap-3">
          <Text className="flex-1 text-[16px] font-semibold text-foreground">{name}</Text>
          {known ? <Text className="text-[17px] font-semibold text-foreground">{amount}</Text> : null}
        </View>
        <Text className="font-sans text-[13px] leading-5 text-foreground">{line}</Text>
        <Text className="font-sans text-[12px] leading-5 text-muted">{basis}</Text>
      </View>
    </Card>
  );
}

function RowCard({ row, currency }: { row: SimRow; currency: SimCurrency }) {
  const tr = useT();
  const SIM_COPY = simWords(tr);
  const end = row.endValue === null ? SIM_COPY.notEnoughHistory : formatAmount(Math.round(row.endValue), currency, tr.locale);
  return (
    <Card className="gap-1">
      <View
        accessible
        accessibilityLabel={SIM_COPY.rowA11y(row.name, end, row.line, row.basis)}
        className="gap-1"
      >
        <View className="flex-row items-baseline justify-between gap-3">
          <Text className="flex-1 text-[16px] font-semibold text-foreground">{row.name}</Text>
          <Text className="text-[17px] font-semibold" style={{ color: row.endValue === null ? K.secondary : K.text }}>
            {end}
          </Text>
        </View>
        <Text className="font-sans text-[13px] leading-5 text-foreground">{row.line}</Text>
        <Text className="font-sans text-[12px] leading-5 text-muted">
          {row.basis}. {SIM_COPY.pastNotPromise}
        </Text>
      </View>
    </Card>
  );
}

/**
 * Simulate (founder, 11 Dec 2026): "What if you had saved before?" An amount a month, a period, and
 * what each place would hold now. All the arithmetic and the words live in shared/simulate.ts.
 */
export default function SimulateTab() {
  const { state } = useKobby();
  const tr = useT();
  const SIM_COPY = simWords(tr);
  const inBrazil = useMemo(() => deviceInBrazil(readRegionHints()), []);
  // Reais only for a saver in Brazil: a Bolivia saver sees dollars alone (13 Dec 2026).
  const reais = simShowsReais(state.country, inBrazil);
  const [picked, setCurrency] = useState<SimCurrency>(() => simCurrency(state.currency, state.goal !== null, inBrazil));
  const currency: SimCurrency = reais ? picked : "USD";
  const goalMonthly = state.goal ? monthlyAmount(state.target, 0, monthsLeft(state.goalBy, new Date())) : null;
  const [amountText, setAmountText] = useState(() => String(defaultMonthly(currency, state.currency, goalMonthly)));
  const [years, setYears] = useState<SimYears>(1);

  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const fx = trpc.kobby.fxHistory.useQuery({ vs: "brl" }, { enabled: currency === "BRL", staleTime: 60 * 60_000, retry: 1 });
  // Dollars next to euros, pounds, Singapore dollars and gold (CoinGecko), in the dollar view.
  const strongHistory = trpc.kobby.strongHistory.useQuery(undefined, { enabled: currency === "USD", staleTime: 60 * 60_000, retry: 1 });
  const STRONG = strongWords(tr);
  const read = rates.isError ? null : rates.data;
  const monthly = parseMonthly(amountText);

  const result = useMemo(
    () =>
      monthly === null
        ? null
        : simulate({
            currency,
            monthly,
            years,
            steadyPct: basketRatePct("steady", read),
            higherPct: basketRatePct("higher", read),
            fx: fx.data?.ok ? fx.data.points : null,
          }, tr),
    [currency, monthly, years, read, fx.data, tr],
  );

  const strong = useMemo(
    () => (currency === "USD" && monthly !== null && strongHistory.data?.ok ? strongRows({ monthly, years, series: strongHistory.data.series }, tr) : null),
    [currency, monthly, years, strongHistory.data, tr],
  );

  const switchCurrency = (next: SimCurrency) => {
    setCurrency(next);
    setAmountText(String(defaultMonthly(next, state.currency, goalMonthly)));
  };

  const credits = currency === "BRL" ? (["bcb", "coingecko", "kamino"] as const) : (["coingecko", "kamino"] as const);

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        <Wordmark compact />
        <View>
          <Eyebrow>{SIM_COPY.eyebrow}</Eyebrow>
          <Text accessibilityRole="header" className="mt-1 font-display text-[30px] leading-[36px] text-foreground">
            {SIM_COPY.title}
          </Text>
          <Text className="font-sans mt-1 text-sm leading-5 text-muted">{SIM_COPY.lead}</Text>
        </View>

        <Card className="gap-3">
          <Text className="text-[14px] font-semibold text-foreground">{SIM_COPY.amountLabel}</Text>
          <View className="flex-row items-center gap-2">
            {reais ? <Chip label="R$" selected={currency === "BRL"} onPress={() => switchCurrency("BRL")} /> : null}
            <Chip label="US$" selected={currency === "USD"} onPress={() => switchCurrency("USD")} />
            <TextInput
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={7}
              accessibilityLabel={SIM_COPY.amountA11y(tr.copy.currencyName[currency])}
              placeholderTextColor={K.secondary}
              style={{
                flex: 1,
                minHeight: 48,
                borderWidth: 1,
                borderColor: K.border,
                borderRadius: 8,
                paddingHorizontal: 14,
                color: K.text,
                fontFamily: FONT.textSemibold,
                fontSize: 18,
              }}
            />
          </View>
          <Text className="text-[14px] font-semibold text-foreground">{SIM_COPY.periodLabel}</Text>
          <View className="flex-row gap-2">
            {SIM_YEARS.map((y) => (
              <Chip key={y} label={SIM_COPY.yearsChip(y)} selected={years === y} onPress={() => setYears(y)} />
            ))}
          </View>
        </Card>

        {result ? (
          <>
            <Text className="font-sans text-[13px] text-muted" accessibilityLiveRegion="polite">
              {SIM_COPY.putInLine(formatAmount(result.putIn, currency, tr.locale), periodLabel(years, tr))}
            </Text>
            {result.rows.map((row) => (
              <RowCard key={row.id} row={row} currency={currency} />
            ))}
            <Card>
              <Text className="font-sans text-[15px] leading-6 text-foreground" accessibilityLiveRegion="polite">
                {result.takeaway}
              </Text>
            </Card>
          </>
        ) : (
          <Text className="font-sans text-[13px] text-muted">{SIM_COPY.typeAmount}</Text>
        )}

        {currency === "USD" && result ? (
          <View className="gap-3">
            <View>
              <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
                {STRONG.title}
              </Text>
              <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{STRONG.lead}</Text>
            </View>
            {strong ? (
              <>
                {strong.rows.map((row) => {
                  const amount = row.endValue === null ? "" : formatAmount(Math.round(row.endValue), "USD", tr.locale);
                  return <StrongCard key={row.id} name={row.name} amount={amount} line={row.line} basis={row.basis} known={row.endValue !== null} a11y={STRONG.rowA11y(row.name, amount, row.line)} />;
                })}
                {strong.summary ? (
                  <Card>
                    <Text className="font-sans text-[15px] leading-6 text-foreground" accessibilityLiveRegion="polite">
                      {strong.summary}
                    </Text>
                  </Card>
                ) : null}
              </>
            ) : (
              <Text className="font-sans text-[13px] text-muted" accessibilityLiveRegion="polite">
                {strongHistory.isPending ? STRONG.reading : STRONG.unread}
              </Text>
            )}
          </View>
        ) : null}

        <Button label={SIM_COPY.startGoal} onPress={() => router.push("/goal/edit" as Href)} />
        <Button label={SIM_COPY.seeBaskets} variant="secondary" onPress={() => router.push("/baskets" as Href)} />

        <Text className="font-sans text-[12px] leading-5 text-muted">{SIM_COPY.footnote}</Text>
        <DataCredits sources={credits} />
      </ScrollView>
    </ScreenContainer>
  );
}
