import * as Clipboard from "expo-clipboard";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { QrCode } from "@/components/kobby/qr-code";
import { AdvancedDisclosure } from "@/components/kobby/trust";
import { BackButton, Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { shortWallet } from "@/lib/wallet/today-wallet";
import { useCopy, useT } from "@/lib/i18n/use-copy";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { FONT } from "@/lib/font-names";
import { formatAtomicUsd, receiveLink, sendAtomic } from "@/shared/send";

/**
 * Receive USDC (Figma 4d, 11 Dec 2026): a Solana Pay QR code any wallet can scan, the address to
 * copy, the network warning, then "I've sent it". The balance reads itself again (K9), so the
 * Goal tab shows the money once it lands.
 */
export default function ReceiveScreen() {
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  const [copied, setCopied] = useState(false);
  const words = useCopy().moneyMove.receive;
  const t = useT();
  // An amount typed here goes into the code, so whoever scans it sees it before signing.
  const [askText, setAskText] = useState("");
  const askAtomic = sendAtomic(askText);
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback="/" />
        <View>
          <Eyebrow>{words.eyebrow}</Eyebrow>
          <Text className="mt-1 font-display text-[30px] leading-[36px] text-foreground">{words.title}</Text>
        </View>
        {owner ? (
          <>
            <Card className="gap-3">
              <QrCode value={receiveLink(owner, askAtomic === null ? undefined : Number(askAtomic) / 1e6)} label={words.qrLabel} />
              {askAtomic !== null ? (
                <Text className="font-sans text-center text-[13px] leading-5 text-muted" accessibilityLiveRegion="polite">
                  {words.asking(formatAtomicUsd(askAtomic, t))}
                </Text>
              ) : null}
              <Text className="font-sans text-center text-[18px] font-semibold text-foreground">{shortWallet(owner)}</Text>
              <Text className="font-mono text-center text-[12px] text-muted" selectable>
                {owner}
              </Text>
              <Text className="text-[13px] font-semibold text-foreground">{words.askLabel}</Text>
              <TextInput
                value={askText}
                onChangeText={setAskText}
                keyboardType="decimal-pad"
                inputMode="decimal"
                maxLength={9}
                placeholder={words.askPlaceholder}
                placeholderTextColor={K.secondary}
                accessibilityLabel={words.askA11y}
                style={{ minHeight: 48, borderWidth: 1, borderColor: K.border, borderRadius: 8, paddingHorizontal: 14, color: K.text, backgroundColor: K.surface, fontFamily: FONT.textSemibold, fontSize: 18 }}
              />
              <Button
                label={copied ? words.copied : words.copyAddress}
                icon="copy-outline"
                variant="secondary"
                onPress={async () => {
                  await Clipboard.setStringAsync(owner);
                  setCopied(true);
                }}
              />
            </Card>
            <View
              accessibilityRole="alert"
              className="gap-1 rounded-lg border p-3.5"
              style={{ backgroundColor: K.watchSoft, borderColor: K.watch }}
            >
              <Text className="font-sans text-[15px] font-semibold" style={{ color: K.watch }}>
                {words.warningTitle}
              </Text>
              <Text className="font-sans text-[13px] leading-5" style={{ color: K.watch }}>
                {words.warningBody}
              </Text>
            </View>
            <Text className="font-sans text-[13px] leading-5 text-muted">
              {words.arrives(shortWallet(owner))}
            </Text>
            <Button label={words.sent} onPress={() => router.replace("/" as Href)} />
            <AdvancedDisclosure title={words.detailsTitle}>
              <Text className="font-sans text-xs leading-5 text-muted">
                {words.details}
              </Text>
            </AdvancedDisclosure>
          </>
        ) : (
          <Card className="gap-3">
            <Text className="font-sans text-[15px] text-foreground">{words.connect}</Text>
            <Button label={words.connectButton} icon="wallet-outline" loading={wallet.connecting} onPress={() => void wallet.connect()} />
          </Card>
        )}
        <Text className="font-sans text-xs" style={{ color: K.secondary }}>
          {words.readsOnly}
        </Text>
      </ScrollView>
    </ScreenContainer>
  );
}
