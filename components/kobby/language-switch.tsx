import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

import { K } from "@/components/kobby/ui";
import { FONT } from "@/lib/font-names";
import { useCopy, useLocale } from "@/lib/i18n/use-copy";
import { LANGUAGE_NAMES, LOCALES, type Locale } from "@/shared/i18n/locale";

/** The BCP 47 tag a screen reader should read each language name in. */
const SPOKEN_AS: Readonly<Record<Locale, string>> = { en: "en", "pt-BR": "pt-BR", es: "es" };

/**
 * A globe and the three languages, each written in itself (English, Português, Español), so a
 * reader finds theirs whatever the screen is in now. On the sign-in screen and the country step;
 * the Me row comes with the Me tab's translation.
 */
export function LanguageSwitch({ align = "center" }: { align?: "center" | "start" }) {
  const { locale, setLanguage } = useLocale();
  const copy = useCopy();
  return (
    <View
      className="flex-row flex-wrap items-center gap-2"
      style={{ justifyContent: align === "center" ? "center" : "flex-start" }}
      accessibilityRole="radiogroup"
      accessibilityLabel={copy.language.label}
      accessibilityHint={copy.language.hint}
    >
      <Ionicons name="globe-outline" size={18} color={K.secondary} accessibilityElementsHidden importantForAccessibility="no" />
      {LOCALES.map((id) => {
        const selected = id === locale;
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLanguage={SPOKEN_AS[id]}
            accessibilityLabel={LANGUAGE_NAMES[id]}
            onPress={() => setLanguage(id)}
            hitSlop={6}
            style={{
              minHeight: 36,
              paddingHorizontal: 12,
              borderRadius: 99,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: selected ? K.accent : K.border,
              backgroundColor: selected ? K.accentSoft : "transparent",
            }}
          >
            <Text style={{ color: selected ? K.accentText : K.text, fontFamily: selected ? FONT.textSemibold : FONT.text, fontSize: 13 }}>
              {LANGUAGE_NAMES[id]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
