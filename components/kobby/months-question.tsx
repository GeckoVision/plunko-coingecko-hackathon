// "How many months until your goal?" (founder, 9 Dec 2026): the one question every screen asks
// when the goal has no date, with the same chips everywhere (3, 6, 12, 24, Other). A chip answers
// at once; "Other" opens a field whose number is used only when the user taps "Use N months", so a
// half-typed "1" of "18" never becomes the date.
import { useState } from "react";
import { Text, TextInput, View } from "react-native";

import { Chip } from "@/components/kobby/learn-ui";
import { Button, K } from "@/components/kobby/ui";
import { FONT } from "@/lib/font-names";
import { useCopy } from "@/lib/i18n/use-copy";
import { MONTH_CHIPS, parseMonths } from "@/shared/onboarding";

export function MonthsQuestion({
  months,
  onMonths,
  card = false,
}: {
  /** The months already answered, or null. */
  months: number | null;
  onMonths: (months: number) => void;
  /** Draw it as its own bordered card (on a screen that found no date). */
  card?: boolean;
}) {
  const ONBOARDING_COPY = useCopy().onboarding;
  const MONTHS_QUESTION = ONBOARDING_COPY.months;
  const [other, setOther] = useState(months !== null && !MONTH_CHIPS.includes(months));
  const [typed, setTyped] = useState(months !== null && !MONTH_CHIPS.includes(months) ? String(months) : "");
  const typedMonths = parseMonths(typed);
  return (
    <View
      className={card ? "gap-2 rounded-xl border p-4" : "gap-2"}
      style={card ? { borderColor: K.accentLine, backgroundColor: K.surface } : undefined}
      accessibilityRole="radiogroup"
      accessibilityLabel={MONTHS_QUESTION}
    >
      <Text accessibilityRole="header" className="text-[15px] font-semibold text-foreground">
        {MONTHS_QUESTION}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {MONTH_CHIPS.map((m) => (
          <Chip
            key={m}
            label={String(m)}
            selected={!other && months === m}
            onPress={() => {
              setOther(false);
              onMonths(m);
            }}
          />
        ))}
        <Chip label={ONBOARDING_COPY.whenOther} selected={other} onPress={() => setOther(true)} />
      </View>
      {other ? (
        <View className="gap-2">
          <TextInput
            value={typed}
            onChangeText={(text) => setTyped(text.replace(/[^\d]/g, "").slice(0, 3))}
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder={ONBOARDING_COPY.monthsOther}
            placeholderTextColor={K.secondary}
            accessibilityLabel={ONBOARDING_COPY.monthsA11y}
            onSubmitEditing={() => {
              if (typedMonths !== null) onMonths(typedMonths);
            }}
            style={{
              minHeight: 48,
              borderWidth: 1,
              borderColor: K.border,
              borderRadius: 8,
              paddingHorizontal: 14,
              color: K.text,
              backgroundColor: K.surface,
              fontFamily: FONT.textSemibold,
              fontSize: 16,
            }}
          />
          <Button
            label={typedMonths !== null ? ONBOARDING_COPY.monthsButton(typedMonths) : ONBOARDING_COPY.typeMonths}
            variant="secondary"
            disabled={typedMonths === null || typedMonths === months}
            onPress={() => {
              if (typedMonths !== null) onMonths(typedMonths);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
