import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { OptionCard } from "@/components/kobby/option-card";
import { BackButton, Button, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useKobby } from "@/lib/state/kobby-store";
import { goalPhraseCap } from "@/shared/goals";
import { ME_COUNTRY_COPY, countryCards, goalCurrencyRows } from "@/shared/me-country";
import type { CountryId } from "@/shared/country";

/**
 * Me · Country and currency (Figma 9c). The country from the onboarding, changeable here; Save
 * writes it to this phone, and Add money and the local amounts follow it. Goals keep their own
 * currency, listed underneath.
 */
export default function CountryScreen() {
  const { state, update } = useKobby();
  const [picked, setPicked] = useState<CountryId | null>(state.country);
  const [saved, setSaved] = useState(false);
  const cards = countryCards();
  const goals = state.goal ? goalCurrencyRows([{ label: goalPhraseCap(state.goal, state.goalName), currency: state.currency }]) : [];
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/me" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {ME_COUNTRY_COPY.title}
          </Text>
        </View>
        <Text className="font-sans text-[15px] leading-6 text-muted">{ME_COUNTRY_COPY.intro}</Text>
        <View className="gap-3" accessibilityRole="radiogroup" accessibilityLabel={ME_COUNTRY_COPY.title}>
          {cards.map((card) => (
            <OptionCard
              key={card.id}
              title={card.title}
              line={card.way}
              note={card.tag}
              selected={picked === card.id}
              onPress={() => {
                setPicked(card.id);
                setSaved(false);
              }}
            />
          ))}
        </View>
        {goals.length ? (
          <View>
            <Text className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-muted">{ME_COUNTRY_COPY.goalsEyebrow}</Text>
            {goals.map((row) => (
              <View key={row.label} className="flex-row items-center justify-between border-b py-3" style={{ borderColor: K.border }}>
                <Text className="font-sans flex-1 pr-3 text-[15px] leading-6 text-muted">{row.label}</Text>
                <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{row.value}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {saved ? (
          <Text className="font-sans text-[13px] leading-5 text-muted" accessibilityLiveRegion="polite">
            {ME_COUNTRY_COPY.saved}
          </Text>
        ) : null}
        <Button
          label={ME_COUNTRY_COPY.save}
          disabled={picked === null || picked === state.country}
          onPress={() => {
            if (!picked) return;
            update({ country: picked });
            setSaved(true);
          }}
        />
      </ScrollView>
    </ScreenContainer>
  );
}
