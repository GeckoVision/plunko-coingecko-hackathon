import { ExternalLink } from "@/components/external-link";
import { Text, View } from "react-native";

import { useCopy } from "@/lib/i18n/use-copy";
import { PRIVACY_URL, TERMS_URL } from "@/lib/site";

/**
 * "Privacy · Terms", opening the policy pages (in-app browser on native). Without
 * EXPO_PUBLIC_SITE_URL they open on the app's own deployment, which serves both pages.
 */
export function LegalLinks({ align = "center" }: { align?: "center" | "left" }) {
  const W = useCopy().legal;
  return (
    <View
      className="flex-row items-center gap-3"
      style={{ justifyContent: align === "center" ? "center" : "flex-start" }}
    >
      <ExternalLink href={PRIVACY_URL} accessibilityRole="link">
        <Text className="font-sans text-xs text-primary underline">{W.privacy}</Text>
      </ExternalLink>
      <Text className="font-sans text-xs text-muted" importantForAccessibility="no">
        ·
      </Text>
      <ExternalLink href={TERMS_URL} accessibilityRole="link">
        <Text className="font-sans text-xs text-primary underline">{W.terms}</Text>
      </ExternalLink>
    </View>
  );
}
