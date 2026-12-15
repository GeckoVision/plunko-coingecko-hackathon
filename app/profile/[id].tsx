import { Ionicons } from "@expo/vector-icons";
import { Redirect, router, useLocalSearchParams, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { PartCheck, PartDetails } from "@/components/kobby/basket-detail";
import { ProfileBacktest } from "@/components/kobby/backtest-card";
import { DreamHeader } from "@/components/kobby/dream-header";
import { MonthsQuestion } from "@/components/kobby/months-question";
import { SplitBar, partShade } from "@/components/kobby/plan-ui";
import { AdvancedDisclosure, TrustBadge } from "@/components/kobby/trust";
import { BackButton, Button, Card, Eyebrow, K, TonePill } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { track } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { planDetail } from "@/shared/events";
import { addMonths, goalPhrase, monthLabel, monthlyAmount, monthsLeft, type Currency } from "@/shared/goals";
import { learnedLessonFor } from "@/shared/lessons";
import { mixWaitLine } from "@/shared/mix";
import type { Split } from "@/shared/best-fit";
import { PLAN_ROUTES, backtestRequest, basketHref, explainLabel, explainRequest, firstStepUsd, partLabel, planLead, splitAmounts, utcDay } from "@/shared/plan";
import { PROFILES, aboutRateLine, chosenProfile, exampleFor, exampleLine, holdsHigher, isProfileId, profileRatePct, profileSplit } from "@/shared/profiles";

// A profile in full (founder, 9 Dec 2026 evening). It replaced the separate Backtest and Check
// screens. Summary first: the rate, the example, the past-days chart, the baskets inside (each a
// tap to its page) and, for Balanced and Aggressive, the queue line in sight. How it can lose and
// how fast it comes out sit behind Details. One primary button: "Choose <profile>".
/**
 * "Why this profile fits you", written from its numbers: kobby.explainPlan, once the profile's
 * backtest has answered. It sits inside a closed Details, so neither query runs until the user
 * opens it. While it loads a skeleton stands in; if it fails nothing is shown.
 */
function WhyItFits({ split, goal }: { split: Split; goal: { currency: Currency; target: number | null; months: number | null } }) {
  const [today] = useState(() => utcDay(new Date()));
  const backtest = trpc.kobby.backtest.useQuery(backtestRequest(split, { currency: goal.currency, target: goal.target }, today), { staleTime: 10 * 60_000, retry: 1 });
  const settled = backtest.isSuccess || backtest.isError;
  const t = useT();
  const { locale } = t;
  // The locale rides with the numbers: the model writes in the screen's language, cached per language.
  const input = { ...explainRequest(split, { currency: goal.currency, months: goal.months, feeling: null }, backtest.data), locale };
  const explain = trpc.kobby.explainPlan.useQuery(input, { enabled: settled, staleTime: 60 * 60_000, retry: 0 });

  if (explain.isError) return null;
  if (!settled || explain.isPending) {
    return (
      <View accessibilityLabel={t.copy.profileDetail.writingA11y} className="mt-2 gap-2">
        {[0.95, 0.88, 0.6].map((width) => (
          <View key={width} style={{ height: 12, width: `${width * 100}%`, borderRadius: 6, backgroundColor: K.surface2 }} />
        ))}
      </View>
    );
  }
  return (
    <View className="mt-1">
      <Text className="font-sans text-[13px] leading-5 text-foreground">{explain.data.text}</Text>
      <Text className="font-sans mt-1 text-[12px] leading-4 text-muted">{explainLabel(explain.data.source, t)}</Text>
    </View>
  );
}

export default function ProfileDetailScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { state, update } = useKobby();
  const t = useT();
  const D = t.copy.profileDetail;
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  if (!isProfileId(id)) return <Redirect href={PLAN_ROUTES.plan as Href} />;
  const profile = PROFILES[id];
  const split = profileSplit(id);
  const months = monthsLeft(state.goalBy, new Date());
  const chosen = chosenProfile(state.profile, months);
  // The reasons for this profile: its own line, one line per part, then the ones tied to the goal.
  const plan = planLead({ currency: state.currency, months }, id, t);
  const why = [...plan.splitWhy, ...plan.goalWhy];
  const pct = profileRatePct(id, rates.isError ? null : rates.data);
  const example = exampleFor({ currency: state.currency, monthly: monthlyAmount(state.target, 0, months), months });
  const line = exampleLine(example, pct, example.kind === "monthly" ? state.goalBy : null, t);
  const wait = holdsHigher(id) ? mixWaitLine(state.goalBy ? monthLabel(state.goalBy, t.copy.dates) : null, t) : null;
  const name = t.copy.plan.profiles.names[id];
  // The same first step Sign starts from, so "How fast it comes out" speaks of the amount the user will sign.
  const first = firstStepUsd({ currency: state.currency, target: state.target, months });

  const choose = () => {
    update({ profile: id });
    const detail = planDetail(id);
    if (detail) track("plan_changed", detail);
    router.push(PLAN_ROUTES.sign as Href);
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback={PLAN_ROUTES.plan as Href} />
        <DreamHeader />
        <View className="gap-1">
          <View className="flex-row items-center gap-2">
            <Ionicons name={profile.icon} size={22} color={K.accentText} />
            <Text accessibilityRole="header" className="flex-1 font-display text-[28px] leading-[34px] text-foreground">
              {name}
            </Text>
            {chosen.suggested === id ? <TonePill tone="info" compact>{t.copy.plan.suggestion.eyebrow}</TonePill> : null}
          </View>
          <Text className="mt-1 font-display text-[32px] leading-[38px]" style={{ color: K.accentText }}>
            {aboutRateLine(pct, t) ?? (rates.isPending ? t.copy.baskets.reading : D.rateUnread)}
          </Text>
          {line ? <Text className="font-sans text-[15px] leading-6 text-foreground">{line}</Text> : null}
          <Text className="font-sans text-[12px] leading-5 text-muted">{t.copy.planCard.pastRates}.</Text>
        </View>

        {state.goalBy === null ? <MonthsQuestion card months={null} onMonths={(m) => update({ goalBy: addMonths(new Date(), m) })} /> : null}

        {/* The queue is never behind Details: it stays in sight on every profile that holds the higher vault. */}
        {wait ? (
          <View className="rounded-xl border p-3" style={{ borderColor: K.watch, backgroundColor: K.watchSoft }}>
            <Text className="font-sans text-[13px] leading-5 text-foreground">
              <Text className="font-semibold">{wait.lead} </Text>
              {wait.rest}
            </Text>
          </View>
        ) : null}

        <ProfileBacktest split={split} goal={{ currency: state.currency, target: state.target, phrase: goalPhrase(state.goal, state.goalName) }} />

        <Card>
          <Eyebrow>{D.inside}</Eyebrow>
          <View className="mt-3">
            <SplitBar split={split} />
          </View>
          {plan.split.parts.map((p, i) => (
            <Pressable
              key={p.id}
              accessibilityRole="link"
              accessibilityLabel={D.partA11y(String(p.pct), partLabel(p.id, t))}
              onPress={() => router.push(basketHref(p.id) as Href)}
              className="mt-2 flex-row items-center gap-3 border-t border-border pt-2"
              style={{ minHeight: 48 }}
            >
              <View style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: partShade(i) }} />
              <Text className="w-12 text-[17px] font-semibold text-foreground">{p.pct}%</Text>
              <Text className="flex-1 text-[15px] font-semibold text-foreground">{partLabel(p.id, t)}</Text>
              <Ionicons name="chevron-forward" size={18} color={K.secondary} />
            </Pressable>
          ))}
          <Text className="font-sans mt-2 text-[13px] leading-5 text-muted">{t.copy.home.canLoseShort}</Text>
        </Card>

        <AdvancedDisclosure title={D.why}>
          {why.map((reason) => (
            <View key={reason} className="flex-row gap-2">
              <Text className="font-sans text-[13px] leading-5 text-muted">•</Text>
              <Text className="font-sans flex-1 text-[13px] leading-5 text-foreground">{reason}</Text>
            </View>
          ))}
          <WhyItFits split={split} goal={{ currency: state.currency, target: state.target, months }} />
        </AdvancedDisclosure>
        <AdvancedDisclosure title={D.howLose}>
          {split.parts.map((p) => (
            <PartDetails key={p.id} id={p.id} pct={p.pct} learned={learnedLessonFor(p.id, state.completedLessons)} />
          ))}
        </AdvancedDisclosure>
        <AdvancedDisclosure title={D.howFast}>
          {splitAmounts(split, first).map((a) => (
            <PartCheck key={a.id} id={a.id} usd={a.usd} />
          ))}
        </AdvancedDisclosure>

        <Button label={t.copy.plan.suggestion.choose(name)} onPress={choose} />
        <TrustBadge more={[D.chartNote]} />
      </ScrollView>
    </ScreenContainer>
  );
}
