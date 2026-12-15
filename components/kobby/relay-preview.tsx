import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";

import { K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { relayPreviewLines, type RelayPreview } from "@/lib/wallet/relay-preview";

/**
 * "Checked on this phone" on a fee-relayed review card: what this phone's own simulation says
 * moves (lib/wallet/relay-preview.ts). Renders nothing when there is no readable preview, so a
 * failed or unreadable simulation never shows a number. `walletNote` adds the line about the
 * wallet's own "couldn't preview" sheet: only for a wallet app on the relay path.
 */
export function RelayPreviewBlock({ preview, recipientLabel, walletNote }: { preview: RelayPreview | null | undefined; recipientLabel?: string; walletNote: boolean }) {
  const t = useT();
  const lines = relayPreviewLines(preview ?? null, t, recipientLabel);
  if (lines.length === 0) return null;
  const words = t.copy.review.relayPreview;
  return (
    <View className="gap-1 rounded-lg border p-3" style={{ borderColor: K.border }} accessibilityLiveRegion="polite">
      <View className="flex-row items-center gap-2">
        <Ionicons name="shield-checkmark-outline" size={15} color={K.good} />
        <Text className="font-sans text-[13px] font-semibold text-foreground">{words.title}</Text>
      </View>
      {lines.map((line) => (
        <Text key={line.key} className="font-sans text-[14px] leading-5 text-foreground">
          {line.text}
        </Text>
      ))}
      {walletNote ? <Text className="font-sans mt-1 text-[12px] leading-5 text-muted">{words.walletNote}</Text> : null}
    </View>
  );
}
