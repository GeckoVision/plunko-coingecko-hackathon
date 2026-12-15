import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { LanguageSwitch } from "@/components/kobby/language-switch";
import { AdvancedDisclosure, TrustBadge } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K, Wordmark } from "@/components/kobby/ui";
import { LegalLinks } from "@/components/kobby/legal-links";
import { LinkSignIn } from "@/components/kobby/link-sign-in";
import { OnchainBadges } from "@/components/kobby/onchain-badges";
import { ReminderSettings } from "@/components/kobby/reminders-ui";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import { MONTHLY_REMINDER_ID } from "@/shared/reminders";
import { SeekerSaverBadge } from "@/components/kobby/seeker-badge";
import { ProfileSyncCard, useProfileSync } from "@/components/kobby/profile-sync";
import { QuickStartCard, useQuickStart } from "@/components/kobby/quickstart-card";
import { SavingsPlanCard } from "@/components/kobby/savings-plan-card";
import { WhoDoesWhatCard } from "@/components/kobby/who-does-what";
import { ScreenContainer } from "@/components/screen-container";
import { useCopy, useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { deleteEverything, markDeleted } from "@/lib/state/reset";
import { sessionStorage } from "@/lib/state/session-storage";
import { isEmbeddedSession, isPreviewSession, upgradeHref, useSession } from "@/lib/state/session";
import { accountLine } from "@/lib/state/sign-in-account";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { canExportAccount } from "@/lib/wallet/wallet-source";
import { EXPORT_ROUTE } from "@/shared/export-account";
import { badgeDefsFor } from "@/shared/lessons";
import { countrySummary } from "@/shared/me-country";
import { cdpConfigured } from "@/src/features/core/data-access/app-providers";

export default function MeScreen() {
  const { state, reset } = useKobby();
  const copy = useCopy();
  const ME = copy.me;
  const BADGES = badgeDefsFor(useT());
  const { session, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [allBadges, setAllBadges] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const wallet = useWallet();
  const quick = useQuickStart();
  const queryClient = useQueryClient();
  const profileSync = useProfileSync();
  const earnedBadges = BADGES.filter((b) => state.badges.includes(b.id));
  const lockedBadges = BADGES.filter((b) => !state.badges.includes(b.id));
  const lockedShown = allBadges ? lockedBadges : lockedBadges.slice(0, 4);
  const shownBadges = [...earnedBadges, ...lockedShown];
  const hiddenLocked = lockedBadges.length - lockedShown.length;
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}>
        <Wordmark />
        {/* The savings plan replaced "Total in pools" here (11 Dec 2026); pool positions live under Learn -> Advanced. */}
        <SavingsPlanCard />
        {/* Quick start stays here even after the Goal tab hides it. */}
        {state.goal ? <QuickStartCard steps={quick.steps} /> : null}
        <View className="flex-row gap-3">
          {[
            [ME.monthsKept, `${state.depositMonths.length}`],
            [ME.lessonsDone, `${state.completedLessons.length}`],
            [ME.restDays, `${state.freezeTokens}`],
          ].map(([k, v]) => (
            <Card key={k} className="flex-1 items-center">
              <Text className="font-display text-[28px] text-foreground">{v}</Text>
              <Text className="font-sans text-xs text-muted">{k}</Text>
            </Card>
          ))}
        </View>
        {/* Deposits are a plain fact: no streak, no XP and no badge depends on them. */}
        <Text className="font-sans text-xs leading-5 text-muted">
          {ME.monthsKeptNote} {ME.lessonStreak(state.streak)} {ME.restDayNote}
        </Text>

        <View>
          <Eyebrow>{ME.badges(state.badges.length, BADGES.length)}</Eyebrow>
          {/* Two columns, earned first, then locked ones (up to four until "Show all"). Locked is an
              outline icon and the word "Locked", never a dimmed card that drops text below AA. */}
          <View className="mt-2 flex-row flex-wrap justify-between" style={{ rowGap: 10 }}>
            {shownBadges.map((b) => {
              const earned = state.badges.includes(b.id);
              return (
                <View
                  key={b.id}
                  accessible
                  accessibilityLabel={`${b.title}. ${earned ? ME.earned : `${ME.locked}. ${b.description}`}`}
                  className="rounded-xl border p-3"
                  style={{ width: "48%", backgroundColor: K.surface, borderColor: earned ? K.accentLine : K.border }}
                >
                  <Ionicons name={earned ? "ribbon" : "lock-closed-outline"} size={32} color={earned ? K.accentText : K.secondary} />
                  <Text className="mt-2 text-[13px] font-semibold text-foreground">{b.title}</Text>
                  <Text className="font-sans text-[12px] leading-4 text-muted">{earned ? ME.earned : `${ME.locked} · ${b.description}`}</Text>
                </View>
              );
            })}
          </View>
          {hiddenLocked > 0 ? (
            <Button label={ME.showAllBadges(BADGES.length)} variant="ghost" onPress={() => setAllBadges(true)} style={{ marginTop: 10 }} />
          ) : null}
        </View>

        {/* Badges Plunko puts in the user's own wallet. The grid above stays local to this phone. */}
        <SeekerSaverBadge />
        <OnchainBadges />

        {/* Local reminders: scheduled on this phone only. */}
        <ReminderSettings />

        {/* Me · Country and currency (Figma 9c): the onboarding's answer, changeable here. */}
        <Card className="gap-3">
          <Eyebrow>{ME.country.eyebrow}</Eyebrow>
          <Text className="font-sans text-sm text-foreground">{countrySummary(state.country, ME.country, copy.country)}</Text>
          <Button label={ME.changeCountry} variant="secondary" icon="globe-outline" onPress={() => router.push("/country")} />
        </Card>

        {/* Me · Language: the same three choices as the sign-in screen, kept as KobbyState.language. */}
        <Card className="gap-3">
          <Eyebrow>{copy.language.label}</Eyebrow>
          <Text className="font-sans text-xs text-muted">{copy.language.hint}</Text>
          <LanguageSwitch align="start" />
        </Card>

        <Card className="gap-3">
          <Eyebrow>{copy.login.me.eyebrow}</Eyebrow>
          {/* "Signed in with Google · wallet AD4H…A9b": CDP opens a different account for each way
              in unless they are linked, so the way and the wallet are both named (12 Dec 2026). */}
          <Text className="font-sans text-sm text-foreground">{accountLine(session, copy)}</Text>
          {isEmbeddedSession(session) ? (
            <>
              <Text className="font-sans text-xs text-foreground">{copy.account.sameWay}</Text>
              <Text className="font-sans text-xs text-muted">{copy.login.email.buyNote}</Text>
            </>
          ) : null}
          {cdpConfigured && isEmbeddedSession(session) ? <LinkSignIn /> : null}
          {/* Only a Google, email or Apple account has a Coinbase key to export (app/me/export.tsx). */}
          {canExportAccount(session) ? (
            <Button label={copy.moneyMove.accountExport.row} variant="secondary" icon="key-outline" onPress={() => router.push(EXPORT_ROUTE)} />
          ) : null}
          {isPreviewSession(session) ? (
            // The preview has no wallet: the way to start saving is a real sign-in, then back here.
            <Button label={ME.signIn} icon="log-in-outline" onPress={() => router.push(upgradeHref("/me") as Href)} />
          ) : session ? (
            <Button
              label={copy.login.me.signOut}
              variant="secondary"
              icon="log-out-outline"
              loading={signingOut}
              onPress={() => {
                setSigningOut(true);
                // Signing out forgets the wallet; the plan and the backtest still open without one.
                signOut().finally(() => setSigningOut(false));
              }}
            />
          ) : (
            // The wallet is optional until Sign; signing in here is for those who want it earlier.
            <Button label={ME.signInWallet} variant="secondary" icon="wallet-outline" onPress={() => router.push("/login")} />
          )}
        </Card>

        <Card className="gap-3">
          <Eyebrow>{ME.yourData}</Eyebrow>
          {/* What is stored, and where, before the button that deletes it. */}
          <AdvancedDisclosure title={ME.keepsTitle}>
            <Text className="font-sans text-[13px] font-semibold leading-5 text-foreground">{ME.keepsPhoneLead}</Text>
            {ME.keepsPhone.map((line) => (
              <View key={line} className="flex-row gap-2">
                <Text className="font-sans text-[13px] leading-5 text-muted">•</Text>
                <Text className="font-sans flex-1 text-[13px] leading-5 text-foreground">{line}</Text>
              </View>
            ))}
            <Text className="font-sans text-[13px] leading-5 text-foreground">{ME.keepsServer}</Text>
            <Text className="font-sans text-[13px] leading-5 text-muted">{ME.keepsElsewhere}</Text>
          </AdvancedDisclosure>
          <ProfileSyncCard />
          {confirmReset ? (
            <View className="gap-2" accessibilityLiveRegion="polite">
              <Text className="font-sans text-sm leading-5 text-foreground">{ME.startOverConfirm}</Text>
              <Button
                label={ME.startOverYes}
                variant="secondary"
                loading={deleting}
                disabled={deleting}
                onPress={() => {
                  setDeleting(true);
                  // The plan saved on the server, then everything on this phone: the stored keys (the signed commitment and the session
                  // included), the wallet session and what is held in memory.
                  void deleteEverything({
                    storage: AsyncStorage,
                    sessionStorage,
                    eraseServerProfile: profileSync.erase,
                    signOut,
                    disconnect: wallet.disconnect,
                    clearCache: () => queryClient.clear(),
                    cancelReminders: () => notificationsApi.cancel(MONTHLY_REMINDER_ID),
                  }).finally(() => {
                    markDeleted();
                    reset();
                    router.replace("/onboarding");
                  });
                }}
              />
              <Button label={ME.startOverNo} variant="ghost" onPress={() => setConfirmReset(false)} />
            </View>
          ) : (
            <Button label={ME.startOver} variant="ghost" onPress={() => setConfirmReset(true)} />
          )}
        </Card>
        <WhoDoesWhatCard />
        <Button label={copy.glossary.link} variant="ghost" icon="book-outline" onPress={() => router.push("/words")} />
        <TrustBadge />
        <Text className="font-sans text-xs leading-5 text-muted">{ME.pretendMoney}</Text>
        <LegalLinks align="left" />
      </ScrollView>
    </ScreenContainer>
  );
}
