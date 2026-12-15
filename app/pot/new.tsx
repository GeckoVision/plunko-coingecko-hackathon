import * as Crypto from "expo-crypto";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { Chip } from "@/components/kobby/learn-ui";
import { potFailureLine, usePotSigner } from "@/components/kobby/pots-ui";
import { BackButton, Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { FONT } from "@/lib/font-names";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { shortWallet } from "@/lib/wallet/today-wallet";
import { addMonths, monthLabel } from "@/shared/goals";
import { formatAmount } from "@/shared/i18n/format";
import { POT_MONTH_CHOICES, POT_TARGET_CHOICES, cleanMemberName, cleanPotName, potIdFrom } from "@/shared/pots";

const input = {
  minHeight: 48,
  borderWidth: 1,
  borderColor: K.border,
  borderRadius: 8,
  paddingHorizontal: 14,
  color: K.text,
  backgroundColor: K.surface,
  fontFamily: FONT.text,
  fontSize: 16,
} as const;

/** Start a shared pot: a name, a goal, a month and the name the others see; then one signature. */
export default function NewPotScreen() {
  const { addPot } = useKobby();
  const t = useT();
  const POT_COPY = t.copy.moneyMove.pots;
  const signer = usePotSigner();
  const create = trpc.kobby.potCreate.useMutation();
  const [name, setName] = useState("");
  const [targetText, setTargetText] = useState("1000");
  const [months, setMonths] = useState<number>(12);
  const [memberName, setMemberName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = Number(targetText.replace(/[^\d]/g, "")) || null;
  const byMonth = addMonths(new Date(), months);
  const ready = Boolean(cleanPotName(name)) && Boolean(cleanMemberName(memberName)) && target !== null && signer.available;

  async function onCreate() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const id = potIdFrom(Crypto.getRandomBytes(16));
      const signed = await signer.signJoin({ id, name: cleanPotName(name), targetUsd: target, byMonth }, memberName);
      await create.mutateAsync(signed);
      addPot(id);
      router.replace({ pathname: "/pot/[id]", params: { id, invite: "1" } } as unknown as Href);
    } catch (caught) {
      setError(potFailureLine(caught, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 20 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback="/" />
        <View>
          <Eyebrow>{POT_COPY.cardTitle}</Eyebrow>
          <Text className="mt-1 font-display text-[30px] leading-[36px] text-foreground">{POT_COPY.newTitle}</Text>
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{POT_COPY.potName}</Text>
          <TextInput value={name} onChangeText={setName} maxLength={40} placeholder={POT_COPY.potNamePlaceholder} placeholderTextColor={K.secondary} accessibilityLabel={POT_COPY.potName} style={input} />
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{POT_COPY.goalDollars}</Text>
          <View className="flex-row flex-wrap gap-2">
            {POT_TARGET_CHOICES.map((choice) => (
              <Chip key={choice} label={formatAmount(choice, "USD", t.locale)} selected={target === choice} onPress={() => setTargetText(String(choice))} />
            ))}
          </View>
          <TextInput value={targetText} onChangeText={setTargetText} keyboardType="number-pad" inputMode="numeric" accessibilityLabel={POT_COPY.goalDollars} style={{ ...input, fontFamily: FONT.textSemibold, fontSize: 18 }} />
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{POT_COPY.byWhen}</Text>
          <View className="flex-row flex-wrap gap-2">
            {POT_MONTH_CHOICES.map((m) => (
              <Chip key={m} label={monthLabel(addMonths(new Date(), m), t.copy.dates)} selected={months === m} onPress={() => setMonths(m)} />
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Text className="text-[13px] font-semibold text-foreground">{POT_COPY.yourName}</Text>
          <TextInput value={memberName} onChangeText={setMemberName} maxLength={24} placeholder={POT_COPY.yourNamePlaceholder} placeholderTextColor={K.secondary} accessibilityLabel={POT_COPY.yourName} style={input} />
        </View>

        <Card className="gap-2">
          <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{POT_COPY.howTitle}</Text>
          <Text className="font-sans text-[13px] leading-5 text-muted">{POT_COPY.howItWorks}</Text>
          <Text className="font-sans text-[13px] leading-5 text-muted">{POT_COPY.whatYouSign}</Text>
        </Card>

        <Button label={busy ? POT_COPY.waitingWallet : POT_COPY.signStart} icon="create-outline" loading={busy} disabled={!ready || busy} onPress={onCreate} />
        {!signer.available ? <Text className="font-sans text-xs text-muted">{POT_COPY.openInWallet}</Text> : null}
        {error ? (
          <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
            {error}
          </Text>
        ) : null}
        {error && signer.mayAskWhichWallet && signer.address ? (
          <Text className="font-sans text-xs text-muted">{POT_COPY.whichWallet(shortWallet(signer.address))}</Text>
        ) : null}
      </ScrollView>
    </ScreenContainer>
  );
}
