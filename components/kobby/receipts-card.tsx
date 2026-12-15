// "Your receipts" on Track: the moves the user signed here that landed and matched, read from the
// phone's own state. One summary line; the list sits behind Details. Nothing is fetched.
import * as Linking from "expo-linking";
import { Pressable, Text, View } from "react-native";

import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Card, Eyebrow } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { explorerUrl } from "@/shared/buy";
import { receiptLine, receiptsSummary, shortSignature, type Receipt } from "@/shared/memory";

export function ReceiptsCard({ receipts }: { receipts: readonly Receipt[] }) {
  const t = useT();
  const MEMORY_COPY = t.copy.home.memory;
  const DETAILS_TITLE = t.copy.onboarding.details;
  if (receipts.length === 0) return null;
  // Newest first, without changing the stored order.
  const rows = [...receipts].reverse();
  return (
    <Card>
      <Eyebrow>{MEMORY_COPY.receiptsTitle}</Eyebrow>
      <Text className="font-sans mt-2 text-[13px] leading-5 text-foreground">{receiptsSummary(receipts, t)}</Text>
      <View className="mt-3">
        <AdvancedDisclosure title={DETAILS_TITLE}>
          {rows.map((receipt) => (
            <View key={receipt.signature} className="border-t border-border pt-2">
              <Text className="font-sans text-[13px] leading-5 text-foreground">{receiptLine(receipt, t.copy.plan.partLabel, t)}</Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`${MEMORY_COPY.viewTransaction}: ${shortSignature(receipt.signature)}`}
                onPress={() => void Linking.openURL(explorerUrl(receipt.signature))}
                style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
              >
                <Text className="font-mono text-xs text-primary underline">{shortSignature(receipt.signature)}</Text>
              </Pressable>
            </View>
          ))}
        </AdvancedDisclosure>
      </View>
    </Card>
  );
}
