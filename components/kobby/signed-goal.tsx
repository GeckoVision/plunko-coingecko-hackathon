import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { K } from "@/components/kobby/ui";
import { signedLine, type StoredCommitment } from "@/shared/commitment";
import { useT } from "@/lib/i18n/use-copy";
import { PLAN_ROUTES } from "@/shared/plan";

/**
 * The goal home's proof that the free goal text was signed: who signed and when, that nothing
 * moved, and a link to the signed text on Track. Shown only when a checked signature is stored.
 */
export function SignedGoalLine({ record }: { record: StoredCommitment | null }) {
  const t = useT();
  const J = t.copy.judgePath;
  if (!record) return null;
  return (
    <View className="flex-row items-start gap-3 rounded-xl border p-4" style={{ borderColor: K.good, backgroundColor: K.surface }} accessibilityLiveRegion="polite">
      <Ionicons name="checkmark-circle" size={22} color={K.good} style={{ marginTop: 1 }} />
      <View className="flex-1">
        <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{J.signedTitle}</Text>
        <Text className="font-sans text-[13px] leading-5 text-foreground">{signedLine(record, t)}</Text>
        <Text className="font-sans text-[13px] leading-5 text-muted">{J.signedFree}</Text>
        <Pressable accessibilityRole="link" onPress={() => router.push(PLAN_ROUTES.track as Href)} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text className="font-sans text-[13px] font-semibold text-primary underline">{J.seeSigned}</Text>
        </Pressable>
      </View>
    </View>
  );
}
