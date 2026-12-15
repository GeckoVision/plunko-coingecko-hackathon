import { Linking, Pressable, Text, View } from "react-native";

import { Card, Eyebrow } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import { COINGECKO_LOGO_CREDIT } from "@/shared/attribution";
import { countryCurrency, rateCodeFor, type CountryId } from "@/shared/country";
import { dollarToday, dollarTodayLines } from "@/shared/dollar-today";
import { stampLabel, type Currency } from "@/shared/goals";

/**
 * "Dollar today" on the goal home: the goal in the saver's own currency at CoinGecko's USDC price
 * now (kobby.usdcRate), and how far the dollar moved against it since the goal started, from
 * CoinGecko's year of USDC prices (kobby.fxHistory, reais and pesos). Past, never a promise. Hidden
 * for a saver who saves in dollars, while reading, and when CoinGecko cannot be read: the top of
 * the goal home never shows a guessed number.
 */
export function DollarTodayCard({ country, currency, target, startDay }: { country: CountryId | null; currency: Currency; target: number | null; startDay: string | null }) {
  const t = useT();
  const D = t.copy.dollarToday;
  const vs = rateCodeFor(countryCurrency(country));
  const withHistory = vs === "brl" || vs === "ars";
  const rate = trpc.kobby.usdcRate.useQuery({ vs: vs ?? "brl" }, { enabled: vs !== null, staleTime: 10 * 60_000, retry: 1 });
  const history = trpc.kobby.fxHistory.useQuery({ vs: vs === "ars" ? "ars" : "brl" }, { enabled: withHistory, staleTime: 60 * 60_000, retry: 1 });
  if (vs === null || vs === "eur") return null;
  const now = rate.data?.ok ? rate.data.rate : null;
  const points = withHistory && history.data?.ok ? history.data.points : null;
  const result = dollarToday({ currency, target, vs, rate: now, history: points, startDay, today: new Date().toISOString().slice(0, 10) });
  if (!result) return null;
  const readAt = rate.data?.ok ? rate.data.readAt : history.data?.ok ? history.data.readAt : null;
  return (
    <Card className="gap-2">
      <Eyebrow>{D.title}</Eyebrow>
      <View className="gap-1" accessibilityLiveRegion="polite">
        {dollarTodayLines(result, t).map((line, index) => (
          <Text key={line} className={index === 0 ? "font-sans text-[15px] font-semibold leading-6 text-foreground" : "font-sans text-[13px] leading-5 text-foreground"}>
            {line}
          </Text>
        ))}
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityHint={t.copy.home.credits.opens("coingecko.com")}
        onPress={() => void Linking.openURL(COINGECKO_LOGO_CREDIT.url)}
        style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}
      >
        <Text className="font-sans text-[12px] leading-5 text-muted">
          {result.feed ? D.creditFeed : D.credit}
          {readAt ? ` · ${t.copy.home.fx.readAt(stampLabel(readAt, t.copy.dates))}` : ""}
        </Text>
      </Pressable>
    </Card>
  );
}
