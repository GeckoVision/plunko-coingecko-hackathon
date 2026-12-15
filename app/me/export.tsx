import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { SecureExport } from "@/components/kobby/secure-export";
import { BackButton, Card, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useCopy } from "@/lib/i18n/use-copy";
import { useSession } from "@/lib/state/session";
import { canExportAccount } from "@/lib/wallet/wallet-source";

/**
 * Export my account (shared/export-account.ts): the warning first, then "I understand", and only
 * then Coinbase's secure export (web: its iframe; phone: the same page in the browser). The key is
 * never in this screen: Coinbase's iframe copies it to the clipboard from Coinbase's own origin.
 */
export default function ExportAccountScreen() {
  const { session } = useSession();
  const [understood, setUnderstood] = useState(false);
  const EXPORT_COPY = useCopy().moneyMove.accountExport;
  const allowed = canExportAccount(session);
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/me" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {EXPORT_COPY.title}
          </Text>
        </View>
        {allowed ? (
          <>
            <Card className="gap-3" style={{ borderColor: K.destructive }}>
              <View className="flex-row gap-3">
                <Ionicons name="warning-outline" size={24} color={K.destructive} />
                <Text className="font-sans flex-1 text-[15px] leading-6 text-foreground">{EXPORT_COPY.warning}</Text>
              </View>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: understood }}
                accessibilityLabel={EXPORT_COPY.understand}
                onPress={() => setUnderstood((value) => !value)}
                className="flex-row items-center gap-3"
                style={{ minHeight: 44 }}
              >
                <Ionicons name={understood ? "checkbox" : "square-outline"} size={24} color={understood ? K.accentText : K.text} />
                <Text className="font-sans flex-1 text-[15px] leading-5 text-foreground">{EXPORT_COPY.understand}</Text>
              </Pressable>
            </Card>
            {/* Coinbase's export mounts only after the box is ticked, and unmounts if it is unticked. */}
            {understood ? (
              <Card className="gap-3">
                <SecureExport />
              </Card>
            ) : null}
          </>
        ) : (
          <Text className="font-sans text-sm leading-5 text-foreground">
            {session?.method === "wallet" ? EXPORT_COPY.notEmbedded : EXPORT_COPY.noAccount}
          </Text>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}
