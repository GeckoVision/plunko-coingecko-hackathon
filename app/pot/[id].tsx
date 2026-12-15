import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, ScrollView, Share, Text, TextInput, View } from "react-native";

import { PotBar, potFailureLine, usePot, usePotSigner } from "@/components/kobby/pots-ui";
import { QrCode } from "@/components/kobby/qr-code";
import { AdvancedDisclosure } from "@/components/kobby/trust";
import { BackButton, Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { FONT } from "@/lib/font-names";
import { useT } from "@/lib/i18n/use-copy";
import { SITE_URL } from "@/lib/site";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { monthLabel } from "@/shared/goals";
import { formatAmount } from "@/shared/i18n/format";
import { cleanMemberName, isPotId, potInviteText } from "@/shared/pots";

/** The app's own link for this pot: a phone camera that scans it opens Plunko on the pot. */
const appLink = (id: string) => `kobby://pot/${id}`;

export default function PotScreen() {
  const params = useLocalSearchParams<{ id?: string; invite?: string }>();
  const id = typeof params.id === "string" && isPotId(params.id) ? params.id : null;
  const { state, addPot, removePot } = useKobby();
  const t = useT();
  const POT_COPY = t.copy.moneyMove.pots;
  const usd = (value: number) => formatAmount(value, "USD", t.locale);
  const pot = usePot(id);
  const signer = usePotSigner();
  const join = trpc.kobby.potJoin.useMutation();
  const leave = trpc.kobby.potLeave.useMutation();
  const utils = trpc.useUtils();
  const [memberName, setMemberName] = useState("");
  const [busy, setBusy] = useState<"join" | "leave" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(params.invite === "1");

  const view = pot.data ?? null;
  const youAreIn = Boolean(view?.members.some((m) => m.you));
  // A member seen here is kept on this phone's list, so the pot shows on the Goal tab.
  useEffect(() => {
    if (id && youAreIn) addPot(id);
  }, [addPot, id, youAreIn]);

  if (!id) {
    return (
      <ScreenContainer>
        <View style={{ padding: 20, gap: 16 }}>
          <BackButton fallback="/" />
          <Text className="font-sans text-[15px] text-foreground">{POT_COPY.linkUnreadable}</Text>
        </View>
      </ScreenContainer>
    );
  }

  async function onInvite() {
    if (!view || !id) return;
    const message = potInviteText({ id, name: view.name }, SITE_URL, t);
    try {
      if (Platform.OS !== "web") {
        await Share.share({ message });
        return;
      }
    } catch {
      // Falls through to copying.
    }
    await Clipboard.setStringAsync(message);
    setCopied(true);
  }

  async function onJoin() {
    if (!view || !id) return;
    setBusy("join");
    setError(null);
    try {
      const signed = await signer.signJoin({ id, name: view.name, targetUsd: view.targetUsd, byMonth: view.byMonth }, memberName);
      await join.mutateAsync(signed);
      addPot(id);
      await utils.kobby.potStatus.invalidate();
    } catch (caught) {
      setError(potFailureLine(caught, t));
    } finally {
      setBusy(null);
    }
  }

  async function onLeave() {
    if (!id) return;
    setBusy("leave");
    setError(null);
    try {
      const signed = await signer.signLeave(id);
      await leave.mutateAsync(signed);
      removePot(id);
      await utils.kobby.potStatus.invalidate();
      router.replace("/");
    } catch (caught) {
      setError(potFailureLine(caught, t));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback="/" />
        {pot.isPending ? <Text className="font-sans text-[15px] text-muted">{POT_COPY.readingPot}</Text> : null}
        {pot.isError ? <Text className="font-sans text-[15px]" style={{ color: K.watch }}>{potFailureLine(pot.error, t)}</Text> : null}
        {pot.isSuccess && !view ? (
          <Card className="gap-2">
            <Text className="font-sans text-[15px] font-semibold text-foreground">{POT_COPY.noPot}</Text>
            <Text className="font-sans text-[13px] leading-5 text-muted">{POT_COPY.noPotBody}</Text>
          </Card>
        ) : null}

        {view ? (
          <>
            <View>
              <Eyebrow>{POT_COPY.cardTitle}</Eyebrow>
              <Text className="mt-1 font-display text-[30px] leading-[36px] text-foreground">{view.name}</Text>
              <Text className="font-mono mt-1 text-[12px] uppercase text-muted" style={{ letterSpacing: 1 }}>
                {POT_COPY.byMonth(monthLabel(view.byMonth, t.copy.dates))}
              </Text>
            </View>

            <Card className="gap-3">
              <Text className="font-display text-[28px] leading-[34px] text-foreground" accessibilityLiveRegion="polite">
                {usd(view.totalUsd)} <Text className="font-sans text-[15px] text-muted">{POT_COPY.of(usd(view.targetUsd))}</Text>
              </Text>
              <PotBar progress={view.progress} />
              <Text className="font-sans text-[13px] text-muted">{POT_COPY.together(Math.round(view.progress * 100))}</Text>
              {view.unread > 0 ? <Text className="font-sans text-xs" style={{ color: K.watch }}>{POT_COPY.unread}</Text> : null}
            </Card>

            <Card className="gap-1">
              <Eyebrow>{POT_COPY.whosIn}</Eyebrow>
              {view.members.map((m) => (
                <View key={`${m.name}-${m.wallet}`} className="flex-row items-center justify-between" style={{ minHeight: 44 }}>
                  <View>
                    <Text className="font-sans text-[15px] font-semibold text-foreground">
                      {m.name}
                      {m.you ? POT_COPY.you : ""}
                      {m.creator ? POT_COPY.startedIt : ""}
                    </Text>
                    <Text className="font-mono text-[12px] text-muted">{m.wallet}</Text>
                  </View>
                  <Text className="font-sans text-[15px] text-foreground">{m.savedUsd === null ? "—" : usd(m.savedUsd)}</Text>
                </View>
              ))}
            </Card>

            {youAreIn ? (
              <>
                <Button label={copied ? POT_COPY.inviteCopied : POT_COPY.invite} icon="share-social-outline" onPress={onInvite} />
                <Button label={showQr ? POT_COPY.hideQr : POT_COPY.showQr} icon="qr-code-outline" variant="secondary" onPress={() => setShowQr(!showQr)} />
                {showQr ? (
                  <Card className="gap-3">
                    <QrCode value={appLink(id)} label={POT_COPY.qrLabel(view.name)} />
                    <Text className="font-sans text-center text-[13px] leading-5 text-muted">{POT_COPY.qrBody(id)}</Text>
                  </Card>
                ) : null}
              </>
            ) : (
              <Card className="gap-3">
                <Text className="font-sans text-[15px] font-semibold text-foreground">{POT_COPY.joinThis}</Text>
                <TextInput
                  value={memberName}
                  onChangeText={setMemberName}
                  maxLength={24}
                  placeholder={POT_COPY.namePlaceholder}
                  placeholderTextColor={K.secondary}
                  accessibilityLabel={POT_COPY.nameA11y}
                  style={{ minHeight: 48, borderWidth: 1, borderColor: K.border, borderRadius: 8, paddingHorizontal: 14, color: K.text, backgroundColor: K.surface, fontFamily: FONT.text, fontSize: 16 }}
                />
                <Text className="font-sans text-[13px] leading-5 text-muted">{POT_COPY.whatYouSign}</Text>
                <Button
                  label={busy === "join" ? POT_COPY.waitingWallet : POT_COPY.signJoin}
                  icon="create-outline"
                  loading={busy === "join"}
                  disabled={!cleanMemberName(memberName) || busy !== null || !signer.available}
                  onPress={onJoin}
                />
                {!signer.available ? <Text className="font-sans text-xs text-muted">{POT_COPY.openInWallet}</Text> : null}
              </Card>
            )}

            {error ? (
              <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
                {error}
              </Text>
            ) : null}

            <AdvancedDisclosure title={POT_COPY.detailsTitle}>
              <View className="gap-2">
                <Text className="font-sans text-xs leading-5 text-muted">{POT_COPY.howItWorks}</Text>
                <Text className="font-sans text-xs leading-5 text-muted">{POT_COPY.sameMoney}</Text>
                <Text className="font-sans text-xs leading-5 text-muted">{POT_COPY.leaveNote}</Text>
              </View>
            </AdvancedDisclosure>

            {youAreIn || state.pots.includes(id) ? (
              <Button label={busy === "leave" ? POT_COPY.waitingWallet : POT_COPY.leave} variant="danger" loading={busy === "leave"} disabled={busy !== null || !signer.available} onPress={onLeave} />
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </ScreenContainer>
  );
}
