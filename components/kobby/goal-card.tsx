// The Goal home's card (R1-b, Figma "6a Goal home"): the goal's name and pill, the dollars saved in
// blue with the same in the saver's own money, a bar, three facts, and the two link cards ("Still a
// dollar", "Who can freeze this?"). Dollars only when there is no dated rate for the local money.
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { CoinGeckoAttribution } from "@/components/kobby/trust";
import { K } from "@/components/kobby/ui";
import { useUsdcFreeze } from "@/lib/data/use-usdc-freeze";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { countryCurrency, perDollar, rateCodeFor } from "@/shared/country";
import { freezeCardLine } from "@/shared/freeze";
import { daysLeftLine, goalPill, nextDepositLine, planRowLine, savedOfLine, stillDollarLine, walletOnlyLine, type GoalPill } from "@/shared/goal-home";
import { goalPhraseCap, monthlyAmount, monthsLeft } from "@/shared/goals";
import { formatAmount } from "@/shared/i18n/format";
import type { GoalProgress } from "@/shared/plan";
import { chosenProfile, profileRatePct } from "@/shared/profiles";
import { monthKey } from "@/shared/track-copy";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between border-b py-3" style={{ borderColor: K.border }}>
      <Text className="font-sans text-[14px] leading-5 text-muted">{label}</Text>
      <Text className="font-sans flex-shrink pl-3 text-right text-[14px] font-semibold leading-5 text-foreground">{value}</Text>
    </View>
  );
}

function LinkCard({ title, line, href, info }: { title: string; line: string | null; href: Href; info?: boolean }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={line ? `${title}. ${line}` : title}
      onPress={() => router.push(href)}
      className="flex-row items-center rounded-xl border p-4"
      style={{ backgroundColor: info ? K.infoSoft : K.surface, borderColor: info ? K.accentLine : K.border, minHeight: 64 }}
    >
      <View className="flex-1">
        <Text className="font-sans text-[15px] font-semibold leading-5" style={{ color: info ? K.infoText : K.text }}>
          {title}
        </Text>
        {line ? (
          <Text className="font-sans mt-1 text-[12px] leading-4" style={{ color: info ? K.infoText : K.secondary }}>
            {line}
          </Text>
        ) : null}
      </View>
      <Text className="text-[22px]" style={{ color: info ? K.infoText : K.secondary }}>
        ›
      </Text>
    </Pressable>
  );
}

const PILL_TONE: Record<GoalPill, { bg: string; fg: string }> = {
  "On track": { bg: K.infoSoft, fg: K.infoText },
  "Just started": { bg: K.surface2, fg: K.text },
  Behind: { bg: K.watchSoft, fg: K.watch },
};

export function GoalCard({ progress }: { progress: GoalProgress }) {
  const { state } = useKobby();
  const t = useT();
  const GOAL = t.copy.home.goal;
  const now = new Date();
  const months = monthsLeft(state.goalBy, now);
  const dollars = state.currency === "USD";
  const local = countryCurrency(state.country);
  const code = rateCodeFor(local);
  const rateQuery = trpc.kobby.usdcRate.useQuery({ vs: code ?? "brl" }, { enabled: code !== null, staleTime: 10 * 60_000, retry: 1 });
  const usdcPrice = trpc.kobby.usdcPrice.useQuery(undefined, { staleTime: 60_000, retry: 1 });
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const freeze = useUsdcFreeze();

  const rate = rateQuery.data ?? null;
  const per = perDollar(local, rate);
  const saved = progress.saved;
  const profile = chosenProfile(state.profile, months);
  const ratePct = profileRatePct(profile.id, rates.isError ? null : rates.data);
  const monthly = dollars ? monthlyAmount(state.target, saved ?? 0, months) : null;
  const pill = dollars ? goalPill({ savedUsd: saved, targetUsd: state.target, goalBy: state.goalBy, firstDepositDay: state.firstDepositDay, now }) : null;
  const pct = progress.pct ?? 0;

  const walletOnly = walletOnlyLine({ savedUsd: saved, firstDepositDay: state.firstDepositDay, vaultUsd: progress.vaultUsd, walletUsd: progress.walletUsd }, t);
  const days = daysLeftLine(state.goalBy, now, t);
  const next = nextDepositLine({ monthlyUsd: monthly, monthKept: state.depositMonths.includes(monthKey(now)), now }, t);
  const still = stillDollarLine({
    local,
    localRate: rate && rate.ok && per !== null ? { rate: rate.rate, readAt: rate.readAt, official: Boolean(rate.feed) } : null,
    usd: usdcPrice.data?.ok ? { price: usdcPrice.data.usd, readAt: usdcPrice.data.readAt } : null,
  }, t);

  return (
    <View className="gap-4">
      <View className="rounded-xl border p-5" style={{ backgroundColor: K.surface, borderColor: K.border }}>
        <View className="flex-row items-center justify-between gap-3">
          <Text accessibilityRole="header" className="font-display flex-1 text-[22px] leading-[28px] text-foreground">
            {goalPhraseCap(state.goal ?? "own", state.goalName, t.copy.goalPhrase)}
          </Text>
          {pill ? (
            <View className="rounded-full px-3 py-1" style={{ backgroundColor: PILL_TONE[pill].bg }}>
              <Text className="font-sans text-[12px] font-semibold" style={{ color: PILL_TONE[pill].fg }}>
                {GOAL.pills[pill]}
              </Text>
            </View>
          ) : null}
        </View>

        {dollars && state.target !== null && state.target > 0 ? (
          <>
            <Text className="mt-3 font-display text-[40px] leading-[46px]" style={{ color: K.accent }} accessibilityLiveRegion="polite">
              {saved !== null ? formatAmount(saved, "USD", t.locale) : progress.label}
            </Text>
            <Text className="font-sans text-[14px] leading-5 text-muted">{savedOfLine({ savedUsd: saved, targetUsd: state.target, local, perDollar: per }, t)}</Text>
            <View className="mt-3 h-2 overflow-hidden rounded-full" style={{ backgroundColor: K.surface2 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
              <View className="h-2 rounded-full" style={{ width: `${pct}%`, backgroundColor: K.accent }} />
            </View>
            {saved === null ? <Text className="font-sans mt-2 text-[13px] leading-5 text-muted">{progress.detail}</Text> : null}
            {walletOnly ? <Text className="font-sans mt-2 text-[13px] leading-5 text-muted">{walletOnly}</Text> : null}
          </>
        ) : (
          <>
            <Text className="mt-3 font-display text-[26px] leading-[32px] text-foreground">
              {state.target ? formatAmount(state.target, state.currency, t.locale) : GOAL.addAmount}
            </Text>
            <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{progress.detail}</Text>
          </>
        )}

        <View className="mt-2">
          {days ? <Row label={GOAL.daysLeft} value={days} /> : null}
          {next ? <Row label={GOAL.nextDeposit} value={next} /> : null}
          <Row label={GOAL.plan} value={planRowLine(profile.id, ratePct, t)} />
        </View>
        {ratePct !== null ? <Text className="font-sans mt-2 text-[12px] leading-4 text-muted">{t.copy.plan.profiles.footer}</Text> : null}
      </View>

      <View className="gap-1">
        <LinkCard title={GOAL.stillTitle} line={still} href={"/baskets" as Href} />
        {still ? <CoinGeckoAttribution /> : null}
      </View>
      <LinkCard title={GOAL.freezeTitle} line={freezeCardLine(freeze.data ?? null, t)} href={"/freeze" as Href} info />
    </View>
  );
}
