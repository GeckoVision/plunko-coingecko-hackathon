// The recommendation card at the top of the plan screen (UX review, 11 Dec 2026): Plunko's
// suggestion in plain words, its past 90-day rate, today's rate as a second line, what the
// example reaches by the goal date, and the screen's primary button (passed in as children).
// The vault's own title, its manager, the fee and the queue record stay inside Details.
// Rules and copy: shared/plan-suggestion.ts.
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Answer, SourceLink } from "@/components/kobby/goal-ui";
import { AdvancedDisclosure, DataCredits } from "@/components/kobby/trust";
import { Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { planPart } from "@/shared/best-fit";
import { stampLabel } from "@/shared/goals";
import type { SuggestionCard as SuggestionCardData } from "@/shared/plan-suggestion";

export function SuggestionCard({
  card,
  ratesPending,
  readAt,
  children,
}: {
  card: SuggestionCardData;
  ratesPending: boolean;
  /** When Kamino's rates were read (ISO), or null when unread. */
  readAt: string | null;
  /** The primary button. */
  children: ReactNode;
}) {
  const t = useT();
  const words = t.copy.plan.suggestion;
  const extra = t.copy.planCard;
  const page = t.copy.baskets.page;
  // The source link and its date stay the vault's own; the words around them follow the language.
  const steady = planPart("steady");
  return (
    <View className="gap-1 rounded-xl border p-5" style={{ borderColor: K.accent, backgroundColor: K.surface }}>
      <Eyebrow>{words.eyebrow}</Eyebrow>
      <Text accessibilityRole="header" className="font-display text-[26px] leading-[32px] text-foreground">
        {card.name}
      </Text>
      <Text className="font-sans text-[15px] leading-6 text-foreground">{words.what}</Text>
      <Text className="mt-2 font-display text-[22px] leading-[28px]" style={{ color: K.accentText }} accessibilityLiveRegion="polite">
        {card.rate ?? (ratesPending ? extra.readingRate : extra.rateUnread)}
      </Text>
      {card.today ? <Text className="font-sans text-[13px] leading-5 text-muted">{card.today}</Text> : null}
      {card.atGoal ? <Text className="font-sans text-[14px] leading-5 text-foreground">{extra.atThatRate(card.atGoal)}</Text> : null}
      <Text className="mt-2 font-sans text-[14px] leading-5 text-foreground">{words.out}</Text>
      <Text className="font-sans text-[14px] leading-5 text-foreground">{words.lose}</Text>
      <Text className="font-sans text-[12px] font-semibold leading-5 text-foreground">{extra.pastRates}</Text>
      <DataCredits sources={["kamino"]} detail={readAt ? t.copy.home.profileChart.ratesRead(stampLabel(readAt, t.copy.dates)) : null} />
      <View className="mt-3">{children}</View>
      <View className="mt-3">
        <AdvancedDisclosure title={t.copy.onboarding.details}>
          <Text className="text-[13px] font-semibold text-foreground">{extra.partTitle.steady}</Text>
          <Text className="font-sans text-[13px] leading-5 text-muted">{t.copy.review.runBy.steady}</Text>
          <Answer q={page.whoPays} a={extra.steady.whoPays} />
          <Answer q={page.takeOut} a={extra.steady.takeOut} />
          <Answer q={page.howLose} a={extra.steady.howLose} />
          <SourceLink source={steady.source} />
        </AdvancedDisclosure>
      </View>
    </View>
  );
}
