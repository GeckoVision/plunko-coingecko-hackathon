import { useState } from "react";
import { Text, View } from "react-native";

import { Chip } from "@/components/kobby/learn-ui";
import { ChartLegend, PriceChart } from "@/components/kobby/price-chart";
import { AdvancedDisclosure, CoinGeckoAttribution, DataCredits } from "@/components/kobby/trust";
import { Card, Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import type { CountryId } from "@/shared/country";
import type { Tr } from "@/shared/i18n/catalog";
import { dayLabel, stampLabel } from "@/shared/goals";
import {
  FX_CURRENCIES,
  FX_LOCAL,
  dollarsVsLocal,
  dollarsVsLocalLines,
  fxCardCurrency,
  fxCompactLines,
  fxHeadline,
  fxMoney,
  localAlternative,
  type DollarsVsLocal,
  type FxCurrency,
  type FxHistory,
} from "@/shared/fx";

/**
 * A year of CoinGecko's USDC price in one currency (the server's one proxied route), turned into
 * the comparison with the local alternative. Null while reading or when the read failed: the
 * caller hides, never shows a made-up figure.
 */
function useFxComparison(vs: FxCurrency | null): { result: DollarsVsLocal | null; data: FxHistory | undefined; pending: boolean } {
  const history = trpc.kobby.fxHistory.useQuery({ vs: vs ?? "brl" }, { enabled: vs !== null, staleTime: 60 * 60_000, retry: 1 });
  const data = vs !== null ? history.data : undefined;
  const result = vs !== null && data?.ok ? dollarsVsLocal(data.points, FX_LOCAL[vs].amount, localAlternative(vs)) : null;
  return { result, data, pending: vs !== null && history.isPending };
}

/** "read 12 Dec 2026, 14:02 UTC", or that it is an earlier reading. */
function readLine(data: FxHistory | undefined, t: Tr): string | null {
  if (!data?.ok) return null;
  return data.stale ? t.copy.home.fx.stale : t.copy.home.fx.readAt(stampLabel(data.readAt, t.copy.dates));
}

/**
 * "Your dollars vs your currency": R$1,000 (or AR$1,000,000) turned into dollars a year ago,
 * valued every week at CoinGecko's USDC price, against the local alternative the country picker
 * names: a CDB at 100% of the CDI in reais, plain cash in pesos. The headline carries both
 * figures, and the lines say which came out ahead and the weeks dollars were under water.
 * Drawn only in the saver's own currency (fxCardCurrency); hidden where Plunko reads none. The
 * currency chips show only before a country is known.
 */
export function DollarsVsLocalCard({ country }: { country: CountryId | null }) {
  const t = useT();
  const FX = t.copy.home.fx;
  const own = fxCardCurrency(country);
  const [picked, setVs] = useState<FxCurrency>(own ?? "brl");
  const vs: FxCurrency | null = own === null ? null : country === null ? picked : own;
  const { result, data, pending } = useFxComparison(vs);
  // A failed read hides the card: the top of Home never carries an error or a guessed number.
  if (vs === null || (!result && !pending)) return null;
  const { symbol, amount } = FX_LOCAL[vs];
  const name = FX.names[vs];
  const fmt = (v: number) => fxMoney(symbol, v, t.locale);
  const bank = result?.alternative.kind === "bank";
  const series = result
    ? [
        { id: "dollars", values: result.dollars, label: FX.turned, color: K.accent, fill: true, endDot: true, emphasis: true },
        { id: "compare", values: result.compare, label: bank ? FX.bankLegend : FX.keptAs(name), color: K.secondary, dash: "6 5" },
      ]
    : [];
  const headline = result ? fxHeadline(result, t) : null;
  const startLabel = result ? dayLabel(result.startDay, true, t.copy.dates) : "";
  return (
    <Card className="gap-3">
      <Eyebrow>{FX.title}</Eyebrow>
      {country === null ? (
        <View className="flex-row gap-2">
          {FX_CURRENCIES.map((c) => (
            <Chip key={c} label={FX_LOCAL[c].symbol} selected={vs === c} onPress={() => setVs(c)} />
          ))}
        </View>
      ) : null}
      {result && headline ? (
        <>
          <View accessibilityLiveRegion="polite">
            <Text className="font-display text-[26px] leading-[32px]" style={{ color: headline.behind ? K.watch : K.text }}>
              {headline.dollars} <Text className="font-sans text-[13px] text-muted">{FX.inYear(name)}</Text>
            </Text>
            {headline.compare ? <Text className="font-sans text-[13px] leading-5 text-foreground">{headline.compare}</Text> : null}
          </View>
          <PriceChart
            height={160}
            series={series}
            label={bank ? FX.chartA11yBank(fmt(amount)) : FX.chartA11y(fmt(amount), name)}
            startLabel={startLabel}
            endLabel={FX.today}
            formatValue={fmt}
            rangeLabel={FX.dollars}
            rangeWords={t.copy.home.chartRange}
          />
          <ChartLegend series={series.map(({ id, label, color, dash }) => ({ id, label, color, dash }))} />
          <View className="gap-1">
            {dollarsVsLocalLines(result, vs, startLabel, t).map((line) => (
              <Text key={line} className="font-sans text-[13px] leading-5 text-foreground">
                {line}
              </Text>
            ))}
          </View>
          <CoinGeckoAttribution detail={readLine(data, t)} />
          {/* The CDB line is Banco Central's CDI: credited only when it is drawn. */}
          {bank ? <DataCredits sources={["bcb"]} /> : null}
          <AdvancedDisclosure title={FX.detailsTitle}>
            <View className="gap-2">
              <Text className="font-sans text-xs leading-5 text-muted">{bank ? FX.detailsBank : FX.detailsCash}</Text>
              <Text className="font-sans text-xs leading-5 text-muted">{FX.earns}</Text>
            </View>
          </AdvancedDisclosure>
        </>
      ) : (
        <Text className="font-sans text-[13px] leading-5 text-muted" accessibilityLiveRegion="polite">
          {FX.reading}
        </Text>
      )}
    </Card>
  );
}

/**
 * The country step's short version (roast 1.0.7, item 2): what one dollar cost a year ago and
 * today, the local alternative beside it, CoinGecko's credit and when it was read. Only for a
 * currency the server reads a year of (reais, pesos); hidden while reading and when the read fails.
 */
export function DollarsVsLocalCompact({ vs }: { vs: FxCurrency | null }) {
  const t = useT();
  const { result, data } = useFxComparison(vs);
  if (!result || vs === null) return null;
  return (
    <View className="gap-1 rounded-xl border border-border bg-surface p-4" accessibilityLiveRegion="polite">
      {fxCompactLines(result, vs, t).map((line, i) => (
        <Text key={line} className={i === 0 ? "font-sans text-[15px] font-semibold leading-6 text-foreground" : "font-sans text-[13px] leading-5 text-muted"}>
          {line}
        </Text>
      ))}
      <CoinGeckoAttribution detail={readLine(data, t)} />
      {result.alternative.kind === "bank" ? <DataCredits sources={["bcb"]} /> : null}
    </View>
  );
}
