import { Linking, View } from "react-native";

import { Button } from "@/components/kobby/ui";
import { openInWalletLinks } from "@/lib/wallet/web-standard";
import { useCopy } from "@/lib/i18n/use-copy";
import { PLUNKO_SITE_URL } from "@/shared/site";

/**
 * Web, no wallet in this browser: open Plunko inside Phantom's or Solflare's own browser, the
 * same buttons the web sign-in shows. A phone user can continue from there.
 */
export function OpenInWalletButtons() {
  const LOGIN_COPY = useCopy().login;
  const pageUrl = typeof window !== "undefined" ? window.location.origin : PLUNKO_SITE_URL;
  return (
    <View className="mt-3 gap-2">
      {openInWalletLinks(pageUrl).map((link) => (
        <Button key={link.name} label={LOGIN_COPY.web.openIn(link.name)} icon="open-outline" variant="secondary" onPress={() => void Linking.openURL(link.url)} />
      ))}
    </View>
  );
}
