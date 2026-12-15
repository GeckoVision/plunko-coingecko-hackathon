import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { OpenInWalletButtons } from "@/components/kobby/open-in-wallet";
import { Button, Card, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { shortWallet, walletStatus, type WalletStatusKind } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";

const ICON: Record<WalletStatusKind, keyof typeof Ionicons.glyphMap> = {
  connected: "checkmark-circle-outline",
  connecting: "time-outline",
  idle: "wallet-outline",
  "not-installed": "alert-circle-outline",
  cancelled: "close-circle-outline",
  failed: "alert-circle-outline",
  unavailable: "information-circle-outline",
};

/**
 * The wallet as one status row: connected (with the address), waiting, or why it isn't, with the
 * one action that state allows. Shared by Sign and the Me tab. It never connects by itself: the
 * caller passes `onConnect`, which runs only on a tap.
 */
export function WalletStatusRow({
  onConnect,
  connectLabel,
  idleCopy,
}: {
  onConnect: () => void;
  connectLabel?: string;
  /** The idle state's own words on a screen that has them (Sign); the other states are never reworded. */
  idleCopy?: { title: string; body: string };
}) {
  const wallet = useWallet();
  const W = useT().copy.review.walletRow;
  const [copied, setCopied] = useState(false);
  const status = walletStatus({ mode: wallet.mode, address: wallet.connected ? wallet.address : null, connecting: wallet.connecting, error: wallet.error });
  const base = status === "idle" && idleCopy ? idleCopy : W.status[status];
  // The wallet made at a Google or email sign-in is named as Plunko's, not as a connected app.
  const copy = status === "connected" && wallet.source === "plunko" ? { title: W.plunkoTitle, body: W.plunkoBody } : base;
  const warn = status === "not-installed" || status === "failed" || status === "cancelled";
  const address = status === "connected" ? wallet.address : null;
  return (
    <Card>
      <View className="flex-row items-center gap-3" accessibilityLiveRegion="polite">
        {status === "connecting" ? (
          <ActivityIndicator color={K.accentText} />
        ) : (
          <Ionicons name={ICON[status]} size={22} color={warn ? K.watch : status === "connected" ? K.accentText : K.secondary} />
        )}
        <View className="flex-1">
          <Text className="font-sans text-sm font-semibold text-foreground">{copy.title}</Text>
          {address ? (
            <Text className="font-mono mt-0.5 text-xs text-muted" accessibilityLabel={W.walletA11y(shortWallet(address))}>
              {shortWallet(address)}
            </Text>
          ) : (
            <Text className="font-sans mt-0.5 text-[13px] leading-5" style={{ color: warn ? K.watch : K.secondary }}>
              {copy.body}
            </Text>
          )}
        </View>
        {address ? (
          <Button
            label={copied ? W.copied : W.copy}
            variant="ghost"
            icon="copy-outline"
            onPress={() => {
              void Clipboard.setStringAsync(address).then(() => setCopied(true));
            }}
          />
        ) : null}
      </View>
      {status === "idle" || warn ? (
        <Button label={warn ? W.tryAgain : (connectLabel ?? W.connect)} icon="wallet-outline" onPress={onConnect} style={{ marginTop: 12 }} />
      ) : null}
      {/* No wallet in this browser: the way on is to open Plunko inside a wallet app. */}
      {status === "unavailable" ? <OpenInWalletButtons /> : null}
    </Card>
  );
}
