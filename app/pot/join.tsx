import { router, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { BackButton, Button, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { FONT } from "@/lib/font-names";
import { useCopy } from "@/lib/i18n/use-copy";
import { potIdFromText } from "@/shared/pots";

/** Paste the invite, the link or the bare code; the pot opens and asks to join there. */
export default function JoinPotScreen() {
  const POT_COPY = useCopy().moneyMove.pots;
  const [text, setText] = useState("");
  const id = potIdFromText(text);
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 20 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback="/" />
        <View>
          <Eyebrow>{POT_COPY.cardTitle}</Eyebrow>
          <Text className="mt-1 font-display text-[30px] leading-[36px] text-foreground">{POT_COPY.join}</Text>
        </View>
        <Text className="font-sans text-[13px] leading-5 text-muted">{POT_COPY.joinLead}</Text>
        <TextInput
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          placeholder={POT_COPY.codePlaceholder}
          placeholderTextColor={K.secondary}
          accessibilityLabel={POT_COPY.codeA11y}
          style={{ minHeight: 96, borderWidth: 1, borderColor: K.border, borderRadius: 8, padding: 14, color: K.text, backgroundColor: K.surface, fontFamily: FONT.text, fontSize: 16, textAlignVertical: "top" }}
        />
        {text.trim() && !id ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{POT_COPY.codeUnreadable}</Text> : null}
        <Button label={POT_COPY.open} disabled={!id} onPress={() => id && router.replace(`/pot/${id}` as Href)} />
      </ScrollView>
    </ScreenContainer>
  );
}
