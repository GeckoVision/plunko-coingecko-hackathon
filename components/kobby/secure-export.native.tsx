import { openBrowserAsync } from "expo-web-browser";
import { Text, View } from "react-native";

import { Button } from "@/components/kobby/ui";
import { useCopy } from "@/lib/i18n/use-copy";
import { EXPORT_WEB_URL } from "@/shared/export-account";

// Phone: Coinbase forbids rendering its export iframe inside a React Native WebView (it strips the
// browser isolation that keeps the key away from the app's JavaScript), and names a hosted web page
// opened in the browser as the preferred path. So the phone opens Plunko's own /me/export page in
// the browser. The phone's Coinbase session lives in the app's secure storage and is not shared
// with the browser, and no token is put in the address, so the saver signs in there again with the
// same Google, email or Apple; the same CDP project gives back the same Solana account.

export function SecureExport() {
  const EXPORT_COPY = useCopy().moneyMove.accountExport;
  return (
    <View className="gap-3">
      <Text className="font-sans text-sm leading-5 text-foreground">{EXPORT_COPY.phoneLead}</Text>
      {EXPORT_COPY.phoneSteps.map((step, index) => (
        <Text key={step} className="font-sans text-sm leading-5 text-foreground">{`${index + 1}. ${step}`}</Text>
      ))}
      <Button label={EXPORT_COPY.openBrowser} icon="open-outline" onPress={() => void openBrowserAsync(EXPORT_WEB_URL)} />
      <Text className="font-sans text-[13px] leading-5 text-muted">{EXPORT_COPY.phoneElsewhere(EXPORT_WEB_URL)}</Text>
      <Text className="font-sans text-[13px] leading-5 text-muted">{EXPORT_COPY.stillHere}</Text>
    </View>
  );
}
