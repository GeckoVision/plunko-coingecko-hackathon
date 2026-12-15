import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { OpenInWalletButtons } from "@/components/kobby/open-in-wallet";
import { Button, Card, Eyebrow, TonePill } from "@/components/kobby/ui";
import { WalletStatusRow } from "@/components/kobby/wallet-status";
import { usePortfolio } from "@/lib/data/use-portfolio";
import { WALLET_CARD_ROUTE, WALLET_STATUS_COPY, connectedCardLines, shortWallet, walletCardState } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { BUY_ROUTES } from "@/shared/buy";

/**
 * Today's "Your wallet" card. It reads the user's own wallet and nothing else: a connected wallet
 * app, or the wallet Coinbase made at a Google or email sign-in (lib/wallet/wallet-source.ts). The
 * saved build wallet never shows here, so a number on this card is always the user's own.
 */
export function WalletCard() {
  const wallet = useWallet();
  const state = walletCardState({ mode: wallet.mode, address: wallet.address });
  const address = state === "connected" ? wallet.address : null;
  const portfolio = usePortfolio(address ?? "", Boolean(address));

  if (state === "lookup") {
    return (
      <Card>
        <View className="flex-row items-center justify-between">
          <Eyebrow>Your wallet</Eyebrow>
          <TonePill tone="unknown" compact>
            Read-only
          </TonePill>
        </View>
        <Text className="font-sans mt-2 text-sm leading-6 text-muted">
          {WALLET_STATUS_COPY.unavailable.title}. {WALLET_STATUS_COPY.unavailable.body} Here you can look up what any wallet holds. Nothing is signed or sent.
        </Text>
        <OpenInWalletButtons />
        <Button
          label="Look up a wallet"
          variant="secondary"
          icon="search-outline"
          onPress={() => router.push(WALLET_CARD_ROUTE)}
          style={{ marginTop: 12 }}
        />
        <Button
          label="See what a swap or position would prepare"
          variant="ghost"
          onPress={() => router.push(BUY_ROUTES.index)}
          style={{ marginTop: 8 }}
        />
      </Card>
    );
  }

  if (state === "connect") {
    // The same status row as Sign: idle, waiting, or why it didn't connect, with one action.
    return <WalletStatusRow onConnect={() => void wallet.connect()} />;
  }

  const data = portfolio.data;
  const lines = address && data ? connectedCardLines(address, data, wallet.source) : null;

  return (
    <View className="gap-2">
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        lines ? `Your wallet ${lines.wallet}. ${lines.total}. ${lines.detail}. See your positions.` : "Your wallet. See your positions."
      }
      onPress={() => router.push(WALLET_CARD_ROUTE)}
    >
      <Card>
        <View className="flex-row items-center justify-between">
          <Eyebrow>Your wallet</Eyebrow>
          {address ? <Text className="font-mono text-[11px] text-muted">{shortWallet(address)}</Text> : null}
        </View>
        {portfolio.status === "loading" ? (
          <Text className="font-sans mt-2 text-sm text-muted">Reading your positions…</Text>
        ) : portfolio.status === "error" || !lines ? (
          <View className="mt-2 gap-3">
            <Text className="font-sans text-sm leading-6 text-muted">
              Plunko couldn&apos;t read your positions right now. That does not mean the wallet is empty.
            </Text>
            <Button label="Try again" variant="secondary" onPress={portfolio.retry} />
          </View>
        ) : (
          <>
            <Text className="mt-2 text-[11px] font-semibold uppercase text-muted">Total in pools</Text>
            <Text className="mt-1 text-[28px] font-semibold text-foreground">{lines.total}</Text>
            <Text className="font-sans mt-1 text-sm text-muted">{lines.detail}</Text>
          </>
        )}
        <Text className="mt-3 text-sm font-semibold text-primary">See your positions</Text>
      </Card>
    </Pressable>
    {/* Outside the Pressable: a button inside a button is invalid on web. */}
    <Button label="Swap or open a position" variant="secondary" icon="swap-horizontal-outline" onPress={() => router.push(BUY_ROUTES.index)} />
    </View>
  );
}
