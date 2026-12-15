import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";

import { K } from "@/components/kobby/ui";

/**
 * The wireframes' option card: a title, an optional line and note, and a blue border and fill when
 * chosen. Moved out of the onboarding (11 Dec 2026) so Me · Country and currency uses the same one.
 */
/**
 * `reserveLines` keeps room for that many lines under the title, so a card does not change height
 * when the screen's language changes under the finger (the country step switches language).
 */
export function OptionCard({ title, line, note, selected, onPress, reserveLines }: { title: string; line?: string; note?: string; selected: boolean; onPress: () => void; reserveLines?: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={[title, line, note].filter(Boolean).join(". ")}
      className="rounded-xl border p-4"
      style={{ borderColor: selected ? K.accent : K.border, backgroundColor: selected ? K.accentSoft : K.surface, minHeight: 56 }}
    >
      <View className="flex-row items-center gap-3">
        <View className="flex-1 gap-0.5">
          <Text className="font-sans text-[16px] font-semibold leading-6 text-foreground">{title}</Text>
          {line ? (
            <Text className="font-sans text-[13px] leading-5 text-muted" style={reserveLines ? { minHeight: reserveLines * 20 } : undefined}>
              {line}
            </Text>
          ) : null}
          {note ? <Text className="font-sans text-[12px] leading-5" style={{ color: K.accentText }}>{note}</Text> : null}
        </View>
        <Ionicons name={selected ? "radio-button-on" : "chevron-forward"} size={20} color={selected ? K.accent : K.secondary} />
      </View>
    </Pressable>
  );
}
