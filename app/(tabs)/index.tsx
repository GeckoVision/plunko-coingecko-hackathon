import { router, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { GoalCard } from "@/components/kobby/goal-card";
import { MoneyHeader } from "@/components/kobby/money-header";
import { QuickStartCard, useQuickStart } from "@/components/kobby/quickstart-card";
import { DreamHeader } from "@/components/kobby/dream-header";
import { DollarsVsLocalCard } from "@/components/kobby/dollars-vs-local";
import { DollarTodayCard } from "@/components/kobby/dollar-today";
import { SignedGoalLine } from "@/components/kobby/signed-goal";
import { useStoredCommitment } from "@/lib/data/use-stored-commitment";
import { goalStartDay } from "@/shared/dollar-today";
import { MonthsQuestion } from "@/components/kobby/months-question";
import { SharedPotsCard } from "@/components/kobby/pots-ui";
import { ThisWeek } from "@/components/kobby/this-week";
import { TrustBadge } from "@/components/kobby/trust";
import { Button, K, Mascot, Wordmark } from "@/components/kobby/ui";
import { DreamPreviewCard } from "@/components/kobby/welcome-preview";
import { MilestoneWatcher } from "@/components/kobby/milestone-watcher";
import { SeekerSaverBadge } from "@/components/kobby/seeker-badge";
import { ScreenContainer } from "@/components/screen-container";
import { trackOnce } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { useGoalProgress } from "@/lib/data/use-goal-progress";
import { useWalletUsdc } from "@/lib/data/use-wallet-usdc";
import { dayKey, useKobby } from "@/lib/state/kobby-store";
import { QUICKSTART_HIDDEN, showQuickStartOnGoal } from "@/shared/quickstart";
import { TAKE_OUT_ROUTES, goalReachedDue, goalReachedKey, homeShowsTakeOut } from "@/shared/take-out";
import { addMonths, goalPhraseCap, monthlyAmount, monthsLeft, type GoalKind } from "@/shared/goals";
import { returnBucket } from "@/shared/events";
import { daysSince, returnCard } from "@/shared/memory";
import { PLAN_ROUTES, goalStep, homePrimary } from "@/shared/plan";
import { monthKey, welcomeBackLine } from "@/shared/track-copy";

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} style={{ minHeight: 44, justifyContent: "center" }}>
      <Text className="font-sans text-[13px] font-semibold text-primary underline">{label}</Text>
    </Pressable>
  );
}

/**
 * The Goal tab: the goal card with its progress ring, and one primary button into the path
 * (nextStep), which follows what the user has really done: set the goal, see the plan, make the
 * first deposit, add this month's amount, or see the progress. A saver who comes back sees one
 * card built from what this phone remembers (the last reading and the receipts): no wallet, no network. With no goal yet the tab never shows a card of zeros: it shows the dream preview
 * (the same card as Welcome), and the dream tapped travels to the goal screen as its first answer. Track and Edit are text links inside the card. Simulate, the Jar and pools live
 * under Ask Plunko -> Advanced.
 */
export default function GoalTab() {
  const { state, ready, previousOpenDay, update, markMoment } = useKobby();
  const t = useT();
  const HOME = t.copy.plan.home;
  const quick = useQuickStart();
  const now = new Date();
  const months = monthsLeft(state.goalBy, now);
  const progress = useGoalProgress();
  // The signed goal kept on this phone: its proof shows under the goal card, and its day starts "Dollar today".
  const commitment = useStoredCommitment();
  // What the wallet holds decides the button: Add money when empty, "Put my $X to work" with dollars.
  const walletUsdc = useWalletUsdc().usdc;
  // The vault position read from Solana counts as a deposit, as Earnings counts it.
  const vaultUsd = progress.vaultUsd;
  const stepKind = goalStep({ ...state, walletUsdc, vaultUsd }, now, t).kind;
  const primary = homePrimary({ ...state, walletUsdc, vaultUsd }, now, t);
  // Saving has started: this month's step or progress is next (the wallet line under the buttons).
  const saving = stepKind === "add-month" || stepKind === "see-progress";
  // "Take it out" whenever anything is counted or was put in, the "$1 to try" included.
  const canTakeOut = homeShowsTakeOut({ hasGoal: Boolean(state.goal), savedUsd: progress.saved, receipts: state.receipts.length });
  // One primary button (homePrimary): the button labelled Add money always opens Add money, never Sign.
  const onPrimary = () => (state.goal ? router.push(primary.href as Href) : router.push({ pathname: "/goal/edit", params: { dream } }));
  const [dream, setDream] = useState<GoalKind>("school");
  // "Welcome back" after a gap: the store read the last open day once, when the app started.
  const welcomeBack = state.goal
    ? welcomeBackLine({
        lastOpenDay: previousOpenDay,
        today: dayKey(),
        phraseCap: goalPhraseCap(state.goal, state.goalName, t.copy.goalPhrase),
        saved: progress.saved,
        target: state.currency === "USD" ? state.target : null,
      }, t)
    : null;

  // What is still there, the change since the reading before, or this month's step: never a
  // sub-cent figure, always with the reading's date.
  const back = state.goal
    ? returnCard({
        today: dayKey(),
        firstDepositDay: state.firstDepositDay,
        receipts: state.receipts,
        lastReading: state.lastReading,
        currency: state.currency,
        monthly: monthlyAmount(state.target, state.lastReading?.savedUsd ?? 0, months),
        monthKept: state.depositMonths.includes(monthKey(now)),
        monthName: t.copy.dates.months[now.getMonth()],
      }, t)
    : null;

  // A saver with a receipt opened the app again: counted once per start, as a bucket of days.
  // Figma 7c: the first time what is saved reaches the target, "You kept your date." opens once.
  const reachedDue =
    ready && goalReachedDue({ savedUsd: progress.saved, targetUsd: state.target, currency: state.currency, key: goalReachedKey(state), seenKey: state.goalReachedFor });
  useEffect(() => {
    if (reachedDue) router.push(TAKE_OUT_ROUTES.reached as Href);
  }, [reachedDue]);

  const openBucket = ready && state.receipts.length > 0 ? returnBucket(daysSince(state.firstDepositDay, dayKey())) : null;
  useEffect(() => {
    if (openBucket) trackOnce("return-open", "return_open", openBucket);
  }, [openBucket]);

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}>
        {/* With a goal, the goal is the header and the wordmark is the fish alone. */}
        {state.goal ? <DreamHeader /> : <Wordmark compact />}

        {/* What you hold and the four things people look for first: Add, Receive, Send, Pot. */}
        {state.goal ? <MoneyHeader country={state.country} /> : null}
        {/* Why dollars, right under the balance (seen on a Seeker, 12 Dec 2026: below quick start it was the third screen). It hides itself while it cannot show a real figure. */}
        {state.goal ? <DollarsVsLocalCard country={state.country} /> : null}
        {/* Dollar today: the goal in the saver's own currency now, and the dollar's move since the goal started (CoinGecko). */}
        {state.goal ? <DollarTodayCard country={state.country} currency={state.currency} target={state.target} startDay={goalStartDay([state.firstDepositDay, commitment?.at])} /> : null}

        {/* Quick start: the five first steps, until all are done or the saver hides it (Me keeps it). */}
        {state.goal && showQuickStartOnGoal(quick.steps, state.moments) ? (
          <QuickStartCard steps={quick.steps} onHide={() => markMoment(QUICKSTART_HIDDEN)} />
        ) : null}

        {!state.goal ? (
          <>
            <Text accessibilityRole="header" className="font-display text-[30px] leading-[36px] text-foreground">
              {t.copy.onboarding.dream.heading}
            </Text>
            <DreamPreviewCard kind={dream} onKind={setDream} />
            {/* No goal yet: the comparison follows the dream preview, so the first thing a new saver sees is the dream. */}
            <DollarsVsLocalCard country={state.country} />
          </>
        ) : (
          <>
            {back ? (
              <View className="flex-row items-center gap-3 rounded-xl border p-4" style={{ borderColor: K.border, backgroundColor: K.surface }} accessibilityLiveRegion="polite">
                <Mascot size={40} mood="idle" />
                <View className="flex-1">
                  <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{back.line}</Text>
                  {back.sub ? <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{back.sub}</Text> : null}
                </View>
              </View>
            ) : welcomeBack ? (
              <View className="flex-row items-center gap-3" accessibilityLiveRegion="polite">
                <Mascot size={40} mood="idle" />
                <Text className="font-sans flex-1 text-[15px] leading-6 text-foreground">{welcomeBack}</Text>
              </View>
            ) : null}

            <GoalCard progress={progress} />
            <SeekerSaverBadge />
            <MilestoneWatcher savedUsd={progress.saved} />
            <SignedGoalLine record={commitment} />
            <View className="flex-row gap-5">
              <TextLink label={HOME.myProgress} onPress={() => router.push(PLAN_ROUTES.track as Href)} />
              <TextLink label={HOME.editGoal} onPress={() => router.push("/goal/edit")} />
            </View>
          </>
        )}

        {/* A goal without a date: the same one question every screen asks. */}
        {state.goal && state.goalBy === null ? <MonthsQuestion card months={null} onMonths={(m) => update({ goalBy: addMonths(new Date(), m) })} /> : null}

        {/* Figma 6a: Add money (or Put my $X to work) and Take it out once saving has started; before that, the next step in the path. */}
        <View className="gap-2">
          <View className="flex-row gap-3">
            <Button label={primary.label} style={{ flex: 1 }} onPress={onPrimary} />
            {canTakeOut ? <Button label={HOME.takeOut} variant="secondary" style={{ flex: 1 }} onPress={() => router.push(TAKE_OUT_ROUTES.takeOut as Href)} /> : null}
          </View>
          {state.goal && saving ? <Text className="font-sans text-[12px] leading-4 text-muted">{t.copy.home.goal.walletLine}</Text> : null}
        </View>

        {/* Shared pots: one goal with family or friends, each saving in their own wallet. Hidden while the switch is off. */}
        <SharedPotsCard />

        <ThisWeek />

        <TrustBadge />
      </ScrollView>
    </ScreenContainer>
  );
}
