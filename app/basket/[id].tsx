import { Ionicons } from "@expo/vector-icons";
import { Redirect, router, useLocalSearchParams, type Href } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { PartCheck, PartDetails } from "@/components/kobby/basket-detail";
import { Answer, SourceLink } from "@/components/kobby/goal-ui";
import { PriceChart } from "@/components/kobby/price-chart";
import { AdvancedDisclosure, DataCredits, TrustBadge } from "@/components/kobby/trust";
import { UsdcToday } from "@/components/kobby/usdc-today";
import { BackButton, Button, Card, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { useT } from "@/lib/i18n/use-copy";
import { CDB_RATE_SOURCE, basketFor, basketRatePct, basketRateLine, basketScreenWords, isBasketId } from "@/shared/baskets";
import { CDI_LAST_12M, comparisons } from "@/shared/best-fit";
import { lumpSeries } from "@/shared/dream";
import { stampLabel } from "@/shared/goals";
import { formatAmount, formatPercent } from "@/shared/i18n/format";
import { learnedLessonFor } from "@/shared/lessons";
import { PLAN_ROUTES } from "@/shared/plan";
import { EXAMPLE_LUMP_USD, EXAMPLE_MONTHS, exampleGain } from "@/shared/profiles";
import { USDC_MINT } from "@/shared/saving-rates";
import { PART_CAN_LOSE } from "@/shared/summary";

/**
 * One basket (founder, 9 Dec 2026 evening). Summary first: its name, its rate, an example
 * ("$1,000 for 12 months at this rate ≈ +$44") and a small chart of that example. That it can lose
 * money stays in sight; how, who runs it and how fast it comes out sit behind Details. Plunko can
 * only deposit into the two vaults; the CDB is at the saver's own bank.
 */
export default function BasketScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { state } = useKobby();
  const tr = useT();
  const W = basketScreenWords(tr);
  const P = W.page;
  const past = tr.copy.plan.profiles.footer.replace(/\.$/, "");
  const usd = (n: number) => formatAmount(Math.round(n), "USD", tr.locale);
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  if (!isBasketId(id)) return <Redirect href={"/baskets" as Href} />;
  const basket = basketFor(id, tr);
  const read = rates.isError ? null : rates.data;
  const pct = basketRatePct(id, read);
  const example = { kind: "lump" as const, amount: EXAMPLE_LUMP_USD, months: EXAMPLE_MONTHS };
  const gain = exampleGain(example, pct);
  const cdb = id === "cdb" ? comparisons().find((c) => c.id === "cdb") : null;
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback={"/baskets" as Href} />
        <View className="flex-row items-center gap-3">
          <View className="items-center justify-center rounded-full" style={{ width: 48, height: 48, backgroundColor: K.accentSoft }}>
            <Ionicons name={basket.icon} size={24} color={K.accentText} />
          </View>
          <Text accessibilityRole="header" className="flex-1 font-display text-[28px] leading-[34px] text-foreground">
            {basket.name}
          </Text>
        </View>

        <Card>
          <Text className="font-display text-[30px] leading-[36px]" style={{ color: K.accentText }}>
            {basketRateLine(id, read, tr)}
          </Text>
          {gain !== null ? (
            <Text className="font-sans mt-1 text-[15px] leading-6 text-foreground">
              {P.example(usd(EXAMPLE_LUMP_USD), EXAMPLE_MONTHS, usd(gain))}
            </Text>
          ) : null}
          {pct !== null && pct > 0 ? (
            <View className="mt-3">
              <PriceChart
                height={110}
                values={lumpSeries(EXAMPLE_LUMP_USD, EXAMPLE_MONTHS, pct)}
                startLabel={P.today}
                endLabel={P.months(EXAMPLE_MONTHS)}
                label={P.chartA11y(usd(EXAMPLE_LUMP_USD), EXAMPLE_MONTHS, formatPercent(pct, tr.locale), past)}
              />
            </View>
          ) : null}
          <Text className="font-sans mt-2 text-[12px] font-semibold leading-5 text-foreground">{past}.</Text>
          {id === "cdb" ? (
            <SourceLink source={CDB_RATE_SOURCE} />
          ) : id !== "keep" ? (
            <DataCredits sources={["kamino"]} detail={read && read.ok ? W.ratesRead(stampLabel(read.readAt, tr.copy.dates)) : null} />
          ) : null}
          <Text className="font-sans mt-2 text-[13px] leading-5 text-foreground">{basket.out}.</Text>
          <Text className="font-sans text-[13px] leading-5 text-foreground">{PART_CAN_LOSE}</Text>
        </Card>

        <UsdcToday />

        {basket.part ? (
          <>
            <AdvancedDisclosure title={P.details}>
              <PartDetails id={basket.part} pct={100} learned={learnedLessonFor(basket.part, state.completedLessons)} />
            </AdvancedDisclosure>
            <AdvancedDisclosure title={P.howFast}>
              <PartCheck id={basket.part} usd={EXAMPLE_LUMP_USD} />
            </AdvancedDisclosure>
          </>
        ) : cdb ? (
          <AdvancedDisclosure title={P.details}>
            <Text className="font-sans text-[13px] leading-5 text-muted">
              {P.cdbGross(formatPercent(CDI_LAST_12M.grossPct, tr.locale), CDI_LAST_12M.window)}
            </Text>
            <Answer q={P.whoPays} a={cdb.whoPays} />
            <Answer q={P.howLose} a={cdb.howLose} />
            <Answer q={P.takeOut} a={cdb.takeOut} />
            <Answer q={P.tax} a={cdb.tax} />
            <Text className="font-sans text-[12px] leading-5 text-muted">{cdb.where}</Text>
          </AdvancedDisclosure>
        ) : null}

        {basket.part ? (
          <Button
            label={P.checkUsdc}
            variant="ghost"
            onPress={() => router.push({ pathname: "/token/[mint]", params: { mint: USDC_MINT } })}
          />
        ) : null}
        {/* A basket is not a step on its own: the path puts baskets together as profiles. */}
        <Button label={P.choosePlan} variant="secondary" onPress={() => router.push(PLAN_ROUTES.plan as Href)} />
        <TrustBadge />
      </ScrollView>
    </ScreenContainer>
  );
}
