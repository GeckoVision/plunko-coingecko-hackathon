import { useSolanaAddress, useSolanaKeyExportIframe } from "@coinbase/cdp-hooks";
import { useMemo, useRef } from "react";
import { Text, View } from "react-native";

import { K } from "@/components/kobby/ui";
import { useCopy } from "@/lib/i18n/use-copy";
import { cdpConfigured } from "@/src/features/core/data-access/app-providers";

// Web: Coinbase's secure export iframe (@coinbase/cdp-hooks useSolanaKeyExportIframe). The iframe
// is served from Coinbase's own origin, fetches the key there and copies it to the clipboard; this
// file only gives it a box to sit in and reads its status word (ready, success, error, expired).
// The key never reaches Plunko's JavaScript, so nothing here can store, log or send it. The status
// `message` is not kept or shown either: plain copy covers each case. The phone build uses
// secure-export.native.tsx, because Coinbase forbids this iframe inside a React Native WebView.

/** The account the CDP session holds now, which is the one Coinbase will export. */
export function SecureExport() {
  const EXPORT_COPY = useCopy().moneyMove.accountExport;
  if (!cdpConfigured) return <Text className="font-sans text-sm leading-5 text-muted">{EXPORT_COPY.notConfigured}</Text>;
  return <SecureExportSignedIn />;
}

function SecureExportSignedIn() {
  const { solanaAddress } = useSolanaAddress();
  const EXPORT_COPY = useCopy().moneyMove.accountExport;
  if (!solanaAddress) return <Text className="font-sans text-sm leading-5 text-foreground">{EXPORT_COPY.signInAgain}</Text>;
  return <CoinbaseExportFrame address={solanaAddress} />;
}

function CoinbaseExportFrame({ address }: { address: string }) {
  // On the web a View renders a div, which is the container the hook appends Coinbase's iframe to.
  const containerRef = useRef<HTMLElement | null>(null);
  const EXPORT_COPY = useCopy().moneyMove.accountExport;
  // A stable theme: a new object each render would remount the iframe.
  const theme = useMemo(() => ({ buttonBg: K.accent, buttonText: K.onAccent, buttonBorder: K.accent, buttonBorderRadius: 8 }), []);
  const { status } = useSolanaKeyExportIframe({
    address,
    containerRef,
    action: "copy",
    exportFormat: "private_key",
    label: EXPORT_COPY.copyLabel,
    copiedLabel: EXPORT_COPY.copiedLabel,
    theme,
  });
  return (
    <View className="gap-3">
      <Text className="font-sans text-sm leading-5 text-foreground">{EXPORT_COPY.howLead}</Text>
      {EXPORT_COPY.steps.map((step, index) => (
        <Text key={step} className="font-sans text-sm leading-5 text-foreground">{`${index + 1}. ${step}`}</Text>
      ))}
      {status === null ? (
        <Text className="font-sans text-[13px] leading-5 text-muted">{EXPORT_COPY.loading}</Text>
      ) : null}
      <View
        ref={(node) => {
          containerRef.current = node as unknown as HTMLElement | null;
        }}
        style={{ minHeight: 52 }}
      />
      <View accessibilityLiveRegion="polite">
        {status === "success" ? <Text className="font-sans text-sm leading-5 text-foreground">{EXPORT_COPY.copied}</Text> : null}
        {status === "error" ? <Text className="font-sans text-sm leading-5" style={{ color: K.destructive }}>{EXPORT_COPY.failed}</Text> : null}
        {status === "expired" ? <Text className="font-sans text-sm leading-5 text-muted">{EXPORT_COPY.expired}</Text> : null}
      </View>
      <Text className="font-sans text-[13px] leading-5 text-muted">{EXPORT_COPY.stillHere}</Text>
    </View>
  );
}
