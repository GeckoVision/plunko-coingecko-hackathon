import { router } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { KobbyBubble } from "@/components/kobby/learn-ui";
import { BackButton, Button, Card, Disclosure, Eyebrow, TonePill } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { trpc } from "@/lib/trpc";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { BUY_ACTIONS } from "@/shared/buy";
import { DEFAULT_TRADE_MAX_USD } from "@/shared/trade";

function Answer({ label, text }: { label: string; text: string }) {
  return (
    <View className="mt-3">
      <Text className="text-[11px] font-semibold uppercase text-muted">{label}</Text>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-foreground">{text}</Text>
    </View>
  );
}

export default function BuyScreen() {
  const wallet = useWallet();
  const status = trpc.kobby.tradeStatus.useQuery(undefined, { staleTime: 60_000, retry: 1 });
  const switchedOn = { swap: status.data?.swap, open: status.data?.open, close: status.data?.close };
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback="/" />
        <View>
          <Eyebrow>Do it for real</Eyebrow>
          <Text className="mt-1 font-display text-[32px] leading-[38px] text-foreground">Move money from your wallet</Text>
        </View>
        <KobbyBubble text="Three actions, always in this order. None is ranked. Each one answers the same three questions." />
        {wallet.mode === "preview" ? (
          <Text className="font-sans text-[13px] leading-5 text-muted">
            This web preview shows what each action would prepare. To sign, open Plunko inside your wallet app&apos;s browser (Phantom or Solflare), or use the Android app.
          </Text>
        ) : null}

        {BUY_ACTIONS.map((action) => (
          <Card key={action.id}>
            <View className="flex-row items-center justify-between gap-3">
              <Text className="flex-1 font-display text-[22px] leading-7 text-foreground">{action.title}</Text>
              {switchedOn[action.id] === false ? (
                <TonePill tone="unknown" compact>
                  Switched off
                </TonePill>
              ) : null}
            </View>
            <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{action.line}</Text>
            <Answer label="Who pays" text={action.whoPays} />
            <Answer label="How you could lose" text={action.howLose} />
            <Answer label="Can you take it out" text={action.takeOut} />
            <Button label={action.title} variant="secondary" onPress={() => router.push(action.route)} style={{ marginTop: 14 }} />
          </Card>
        ))}

        <Disclosure>
          Plunko prepares each move and checks it on this phone. Your own wallet signs and sends it. Money going in is limited to ${DEFAULT_TRADE_MAX_USD} per
          transaction. You decide.
        </Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
