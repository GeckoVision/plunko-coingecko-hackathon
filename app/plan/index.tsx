import { router, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Answer, SourceLink } from "@/components/kobby/goal-ui";
import { DreamHeader, ControlStrip } from "@/components/kobby/dream-header";
import { MonthsQuestion } from "@/components/kobby/months-question";
import { PathStep } from "@/components/kobby/plan-ui";
import { ProfileCard, ProfileChart } from "@/components/kobby/profile-ui";
import { SuggestionCard } from "@/components/kobby/suggestion-card";
import { AdvancedDisclosure, TrustBadge } from "@/components/kobby/trust";
import { BackButton, Button, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { track } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { CDI_LAST_12M, comparisons } from "@/shared/best-fit";
import { planDetail } from "@/shared/events";
import { addMonths, monthLabel, monthlyAmount, monthsLeft } from "@/shared/goals";
import { mixWaitLine } from "@/shared/mix";
import { CDB_WINDOW, PLAN_ROUTES, planLead, profileHref } from "@/shared/plan";
import { exampleFor, holdsHigher, planIntro, type Example, type ProfileId } from "@/shared/profiles";
import { exploreButtonLabel, exploreOpenAtStart, exploreProfiles, exploreSelection, suggestionCard } from "@/shared/plan-suggestion";
import { higherWarningHref } from "@/shared/higher-yield";
import { formatPercent } from "@/shared/i18n/format";

// Step 2 of 3, the plan (UX review, 11 Dec 2026: the decision first). One recommendation card
// leads: Plunko's suggestion, Steady dollars, its past 90-day rate from Kamino, what the user's
// own example reaches by the goal date, and the one primary button. The chart of every profile
// waits behind "See the projection", closed by default. Balanced and Aggressive wait behind
// "Explore a higher return" and still go through the higher-yield warning (Figma 3b). A goal in
// reais leads with the CDB card. A goal with no date is asked "How many months until your goal?" first.

function CdbCard({ netPct, why, onDollar }: { netPct: number; why: string[]; onDollar: () => void }) {
  const t = useT();
  const words = t.copy.plan.screen;
  const cdb = comparisons().find((c) => c.id === "cdb");
  return (
    <View className="rounded-xl border p-5" style={{ borderColor: K.accent, backgroundColor: K.surface }}>
      <Eyebrow>{words.cdbEyebrow}</Eyebrow>
      <Text className="mt-1 font-display text-[28px] leading-[34px] text-foreground">{words.cdbTitle}</Text>
      <Text className="mt-3 font-display text-[40px] leading-[46px]" style={{ color: K.accentText }}>
        {formatPercent(netPct, t.locale)}
      </Text>
      <Text className="font-sans text-sm leading-5 text-muted">{words.cdbAfterTax(CDB_WINDOW)}</Text>
      <Button label={words.cdbDollarAnyway} variant="secondary" onPress={onDollar} style={{ marginTop: 12 }} />
      <View className="mt-3">
        <AdvancedDisclosure title={t.copy.onboarding.details}>
          <Text className="font-sans text-[13px] leading-5 text-muted">{words.cdbBeforeTax(formatPercent(CDI_LAST_12M.grossPct, t.locale))}</Text>
          <Text className="text-[13px] font-semibold text-foreground">{words.why}</Text>
          {why.map((line) => (
            <View key={line} className="flex-row gap-2">
              <Text className="font-sans text-[13px] leading-5 text-muted">•</Text>
              <Text className="font-sans flex-1 text-[13px] leading-5 text-muted">{line}</Text>
            </View>
          ))}
          {cdb ? <Answer q={words.howLose} a={cdb.howLose} /> : null}
          <Text className="font-sans text-[12px] leading-5 text-muted">{words.cdbWhere}</Text>
          <SourceLink source={CDI_LAST_12M.source} />
        </AdvancedDisclosure>
      </View>
    </View>
  );
}

export default function ProfileScreen() {
  const { state, update } = useKobby();
  const t = useT();
  const words = t.copy.plan;
  const months = monthsLeft(state.goalBy, new Date());
  const plan = planLead({ currency: state.currency, months }, state.profile);
  const [dollar, setDollar] = useState(plan.lead === "split");
  const showSplit = plan.lead === "split" || dollar;
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const readRates = rates.isError ? null : rates.data;
  // The example: the user's own monthly step and months, else $1,000 for 12 months. Simulate changes only the chart.
  const goalExample = exampleFor({ currency: state.currency, monthly: monthlyAmount(state.target, 0, months), months });
  const [simulated, setSimulated] = useState<Example | null>(null);
  const example = simulated ?? goalExample;
  const suggestion = suggestionCard({ profile: plan.profile.suggested, rates: readRates, example: goalExample, goalBy: state.goalBy }, t);
  // The higher-return profiles wait behind one link; a saver who already chose one sees it open.
  const [exploring, setExploring] = useState(exploreOpenAtStart(plan.profile.id, plan.profile.suggested));
  const [picked, setPicked] = useState<ProfileId | null>(null);
  const explored = exploreSelection(picked, plan.profile.id);
  const wait = explored && holdsHigher(explored) ? mixWaitLine(state.goalBy ? monthLabel(state.goalBy) : null) : null;

  const choose = (selected: ProfileId) => {
    // Figma 3b: a profile with a higher-yield part goes through its warning first; it is saved there.
    if (holdsHigher(selected)) {
      router.push(higherWarningHref(selected) as Href);
      return;
    }
    update({ profile: selected });
    // Counted as the profile now in force, whoever suggested it.
    const detail = planDetail(selected);
    if (detail) track("plan_changed", detail);
    router.push(PLAN_ROUTES.sign as Href);
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback="/" />
        <DreamHeader />
        <ControlStrip />
        <View>
          <Text className="mb-1 font-sans text-[13px] font-semibold text-muted">{words.profiles.step}</Text>
          <PathStep stage="Plan" />
          <Text className="mt-1 font-display text-[22px] leading-[28px] text-foreground">
            {words.profiles.heading}
          </Text>
          <Text className="mt-1 font-sans text-[15px] leading-6 text-muted">{planIntro(state.goalBy ? monthLabel(state.goalBy, t.copy.dates) : null, t)}</Text>
        </View>

        {/* No date yet: the one question, before any number that needs it. */}
        {state.goalBy === null ? <MonthsQuestion card months={null} onMonths={(m) => update({ goalBy: addMonths(new Date(), m) })} /> : null}

        {/* A goal in reais: the CDB card comes first, before any dollar profile. */}
        {plan.lead === "cdb" && plan.cdbNetPct !== null ? <CdbCard netPct={plan.cdbNetPct} why={plan.why} onDollar={() => setDollar(true)} /> : null}

        {showSplit ? (
          <>
            {/* The decision first: one suggestion and its button, before the chart and the other profiles. */}
            <SuggestionCard card={suggestion} ratesPending={rates.isPending} readAt={readRates && readRates.ok ? readRates.readAt : null}>
              <Button label={suggestion.button} onPress={() => choose(plan.profile.suggested)} />
            </SuggestionCard>

            <AdvancedDisclosure title={words.suggestion.projection}>
              <ProfileChart example={example} onExample={setSimulated} rates={readRates} ratesPending={rates.isPending} selected={explored ?? plan.profile.suggested} />
            </AdvancedDisclosure>

            <Button
              label={words.suggestion.explore}
              variant="secondary"
              onPress={() => {
                setExploring((open) => !open);
                if (exploring) setPicked(null);
              }}
            />
            {exploring ? (
              <>
                <Text className="font-sans text-[13px] leading-5 text-muted">{words.suggestion.exploreHint}</Text>
                <View className="gap-3" accessibilityRole="radiogroup" accessibilityLabel={words.screen.higherA11y}>
                  {exploreProfiles(plan.profile.suggested).map((id) => (
                    <ProfileCard
                      key={id}
                      id={id}
                      selected={id === explored}
                      suggested={false}
                      rates={readRates}
                      example={example}
                      goalBy={state.goalBy}
                      onPick={() => setPicked(id)}
                      onOpen={() => router.push(profileHref(id) as Href)}
                    />
                  ))}
                </View>
                {/* The higher part's queue is never behind Details. */}
                {wait ? (
                  <Text className="font-sans text-[13px] leading-5 text-foreground" accessibilityLiveRegion="polite">
                    <Text className="font-semibold">{wait.lead} </Text>
                    {wait.rest}
                  </Text>
                ) : null}
                <Button label={exploreButtonLabel(explored, t)} variant="secondary" disabled={explored === null} onPress={() => explored && choose(explored)} />
              </>
            ) : null}
          </>
        ) : null}

        <Text className="font-sans text-center text-xs text-muted">{words.profiles.footer}</Text>
        <TrustBadge more={[words.screen.trust]} />
      </ScrollView>
    </ScreenContainer>
  );
}
