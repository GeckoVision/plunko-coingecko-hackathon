// "Is this the real USDC?" on the Baskets tab and on Sign, before any deposit: one line from our
// Gecko dataset `seeker-lookalikes`, the copies behind "See the copies", and the credit for the
// on-chain data it was built from (GeckoTerminal) with the dataset's name and read date.
import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";

import { AdvancedDisclosure, DataCredits } from "@/components/kobby/trust";
import { K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { stampLabel } from "@/shared/goals";
import { LOOKALIKE_DATASET, copyLine, realUsdcCheck, realUsdcLine, realUsdcMintLine } from "@/shared/real-usdc";

const CHECK = realUsdcCheck();

export function RealUsdcCheck() {
  const t = useT();
  const W = t.copy.addMoney.realUsdc;
  if (!CHECK) return null;
  return (
    <View className="gap-2 rounded-xl border border-border bg-surface p-4">
      <View accessibilityRole="summary" className="flex-row items-start gap-2">
        <Ionicons name="checkmark-circle-outline" size={16} color={K.accentText} style={{ marginTop: 2 }} />
        <View className="flex-1">
          <Text className="text-[14px] font-semibold leading-5 text-foreground">{realUsdcLine(CHECK, t)}</Text>
          <Text className="font-sans text-[13px] leading-5 text-foreground">{realUsdcMintLine(CHECK, t)}</Text>
        </View>
      </View>
      {CHECK.copies.length > 0 ? (
        <AdvancedDisclosure title={W.seeCopies}>
          {CHECK.copies.map((token) => (
            <Text key={token.mint} className="font-sans text-[13px] leading-5 text-foreground">
              {copyLine(token, t)}
            </Text>
          ))}
          <Text className="font-sans text-[12px] leading-5 text-muted">{W.rankNote}</Text>
        </AdvancedDisclosure>
      ) : null}
      <DataCredits sources={["geckoterminal"]} detail={W.dataset(LOOKALIKE_DATASET.name, stampLabel(LOOKALIKE_DATASET.builtAt, t.copy.dates))} />
    </View>
  );
}
