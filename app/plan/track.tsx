import { useQuery } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AmountField, parseAmount, useDevicePrices } from "@/components/kobby/buy-ui";
import { GoalCommitment } from "@/components/kobby/goal-commitment";
import { GoalBar, goalTitle } from "@/components/kobby/goal-ui";
import { MomentCard } from "@/components/kobby/moment-card";
import { OnchainBadges } from "@/components/kobby/onchain-badges";
import { DreamHeader, ControlStrip } from "@/components/kobby/dream-header";
import { ErrorNote, partShade } from "@/components/kobby/plan-ui";
import { ReceiptsCard } from "@/components/kobby/receipts-card";
import { AdvancedDisclosure, DataCredits, TrustBadge } from "@/components/kobby/trust";
import { BackButton, Button, Card, Eyebrow, K, Mascot } from "@/components/kobby/ui";
import { VaultReview } from "@/components/kobby/vault-review";
import { ScreenContainer } from "@/components/screen-container";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby, useMoment } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { readWalletFunds, rpcFunds, rpcTokenAtomic } from "@/lib/wallet/device-reads";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { useVaultWithdraw } from "@/lib/wallet/use-vault-withdraw";
import type { PlanPartId } from "@/shared/best-fit";
import { dreamLine } from "@/shared/dream";
import { dayLabel, goalPhrase, goalPhraseCap, monthlyAmount, monthsLeft } from "@/shared/goals";
import type { Tr } from "@/shared/i18n/catalog";
import { formatAmount, formatMoney as formatLocal, formatTime } from "@/shared/i18n/format";
import { outNowUsd, trialStage } from "@/shared/memory";
import { PLAN_ROUTES, partLabel, planLead, trackTotals } from "@/shared/plan";
import { plainError } from "@/shared/plain-error";
import { TRIAL_USD } from "@/shared/sign-preview";
import {
  MOMENTS,
  addLabel,
  countedPhrases,
  firstDepositLine,
  milestoneCelebrates,
  milestoneMoment,
  milestoneReached,
  milestoneText,
  missedMonth,
  missedMonthText,
  monthsSaving,
  withdrawMoveLine,
} from "@/shared/track-copy";
import { JITOSOL_MINT } from "@/shared/trade";
import { KAMINO_VAULTS, isVaultOff, queueWarningLine, vaultRefusalLine, type VaultPart } from "@/shared/vault";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";

/** The commitment message needs an amount and a month; until both exist, say what is missing. */
function CommitmentMissing({ phrase }: { phrase: string }) {
  const words = useT().copy.moneyMove.trackScreen;
  return (
    <View className="rounded-xl border border-dashed p-4" style={{ borderColor: K.accentLine }}>
      <Eyebrow>{words.commitmentEyebrow}</Eyebrow>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{words.commitmentMissing(phrase)}</Text>
      <Button label={words.editGoal} variant="ghost" onPress={() => router.push("/goal/edit")} style={{ marginTop: 8 }} />
    </View>
  );
}

/**
 * Take money out of one vault (steady: Steakhouse USDC; higher: RWA USDC): dollars typed or
 * everything. The server turns dollars into shares and refuses more than can come out instantly;
 * that refusal is shown word for word. VaultReview runs the phone's vault check before the wallet
 * opens. The higher-yield vault shows its live "instant now" figure above the amount.
 */
function VaultWithdraw({
  owner,
  valueUsd,
  part,
  moveLine,
  trialIn = false,
}: {
  owner: string;
  valueUsd: number;
  part: VaultPart;
  moveLine: (amountUsd: number) => string | null;
  /** True while the "$1 to try" sits in this vault: the section leads with "Take the $1 back out". */
  trialIn?: boolean;
}) {
  // The landed moment for a withdrawal the user signed here, once it landed and matched.
  const [moment, setMoment] = useState<{ usd: number | null; signature: string; trial: boolean } | null>(null);
  const t = useT();
  const words = t.copy.moneyMove.trackScreen;
  const vault = KAMINO_VAULTS[part];
  const instant = trpc.kobby.vaultInstant.useQuery({ part }, { enabled: vault.queueWarning === true, staleTime: 60_000, retry: 1 });
  const withdraw = useVaultWithdraw(owner, part);
  const { prepare, request } = withdraw;
  const [text, setText] = useState("");
  const amount = parseAmount(text);
  const amountOk = Number.isFinite(amount) && amount > 0;
  // What this withdrawal does to the goal's month, said before anything is prepared.
  const moves = amountOk ? moveLine(amount) : null;

  const ask = (all: boolean) => withdraw.ask(all ? { all: true } : { amountUsd: amount });
  const again = withdraw.again;
  // The $1 try comes back out through the same prepare, review and signature as any withdrawal.
  // When the vault holds about a dollar, "all" avoids leaving dust behind.
  const takeTrialOut = () => {
    const all = valueUsd <= TRIAL_USD + 0.01;
    setText(String(TRIAL_USD));
    withdraw.ask(all ? { all: true } : { amountUsd: TRIAL_USD });
  };

  const prepared = prepare.data;
  const failure = prepare.error ? plainError("prepare the withdrawal", prepare.error, { beforeSend: true, tr: t }) : null;
  return (
    <View className="mt-3 gap-3 border-t border-border pt-3">
      <Text className="text-[15px] font-semibold text-foreground">{words.withdrawFrom(vault.name)}</Text>
      {vault.queueWarning ? (
        <Text className="font-sans text-[13px] leading-5" style={{ color: K.watch }} accessibilityLiveRegion="polite">
          {queueWarningLine(instant.data?.ok ? { instantUsd: instant.data.instantUsd, tvlUsd: instant.data.tvlUsd } : null, t)} {words.onlyNow}
        </Text>
      ) : null}
      {trialIn && !moment ? (
        <View className="gap-2 rounded-xl border p-3" style={{ borderColor: K.accentLine }}>
          <Text className="font-sans text-[13px] leading-5 text-foreground">{t.copy.home.memory.takeTrialOutLine}</Text>
          <Button label={t.copy.home.memory.takeTrialOut} variant="secondary" onPress={takeTrialOut} loading={prepare.isPending} disabled={prepare.isPending} />
        </View>
      ) : null}
      <AmountField label={words.howMuch} value={text} onChange={setText} unit="USD" hint={words.inVault(formatLocal(valueUsd, "USD", t.locale, { decimals: 2 }))} />
      {moves ? (
        <Text className="font-sans text-[13px] leading-5 text-foreground" accessibilityLiveRegion="polite">
          {moves}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button label={words.withdrawThis} onPress={() => ask(false)} loading={prepare.isPending} disabled={!amountOk || prepare.isPending} />
        </View>
        <View className="flex-1">
          <Button label={words.withdrawAll} variant="secondary" onPress={() => ask(true)} disabled={prepare.isPending} />
        </View>
      </View>
      {failure ? <ErrorNote line={failure.line} detail={failure.detail} onRetry={again} /> : null}
      {prepared && !prepared.ok ? <ErrorNote line={vaultRefusalLine("withdraw", prepared.reason)} tone={isVaultOff(prepared.reason) ? "watch" : "error"} /> : null}
      {prepared?.ok && request ? (
        <VaultReview
          request={request}
          prepared={prepared}
          onReprepare={again}
          onLanded={withdraw.onLanded}
          onVerified={(signatures) => {
            // Only a withdrawal that landed and matched what Plunko checked is kept as a receipt.
            const { usd, signature } = withdraw.onVerified(signatures);
            setMoment({ usd, signature, trial: trialIn });
          }}
        />
      ) : null}
      {moment ? (
        <MomentCard kind="withdraw" part={part} usd={moment.usd} signature={moment.signature} trial={moment.trial} fish>
          {moment.trial ? <Button label={t.copy.home.memory.fullStep} variant="secondary" onPress={() => router.push(PLAN_ROUTES.sign as Href)} /> : null}
        </MomentCard>
      ) : null}
    </View>
  );
}

function partValue(
  id: PlanPartId,
  values: { usdc: number | null; vaultUsd: number | null; higherUsd: number | null; jitoUsd: number | null; owner: string | null },
  t: Tr,
): string {
  const words = t.copy.moneyMove.trackScreen;
  const usd = (value: number) => formatAmount(value, "USD", t.locale);
  if (!values.owner) return words.countedAfter;
  if (id === "keep") return values.usdc !== null ? words.usdcAmount(usd(values.usdc)) : words.notRead;
  if (id === "steady") return values.vaultUsd !== null ? usd(values.vaultUsd) : words.notRead;
  if (id === "jitosol") return values.jitoUsd !== null ? words.about(usd(values.jitoUsd)) : words.noneYet;
  return values.higherUsd !== null ? usd(values.higherUsd) : words.notRead;
}

export default function TrackScreen() {
  const { state, update, saveReading } = useKobby();
  const wallet = useWallet();
  const t = useT();
  const words = t.copy.moneyMove.trackScreen;
  const usd = (value: number) => formatAmount(value, "USD", t.locale);
  const now = new Date();
  const months = monthsLeft(state.goalBy, now);
  const phrase = goalPhrase(state.goal, state.goalName, t.copy.goalPhrase);
  const phraseCap = goalPhraseCap(state.goal, state.goalName, t.copy.goalPhrase);
  const plan = planLead({ currency: state.currency, months }, state.profile);
  const owner = wallet.connected ? wallet.address : null;
  // Read on this device from the public RPC; the address never goes to Plunko's server here.
  const funds = useQuery({
    queryKey: ["track-funds", owner],
    queryFn: () => readWalletFunds(rpcFunds, owner as string),
    enabled: Boolean(owner),
    ...BALANCE_REFRESH,
    retry: 1,
  });
  const holdsJito = plan.split.parts.some((p) => p.id === "jitosol");
  const jito = useQuery({
    queryKey: ["track-jitosol", owner],
    queryFn: () => rpcTokenAtomic(owner as string, JITOSOL_MINT),
    enabled: Boolean(owner) && holdsJito,
    staleTime: 30_000,
    retry: 1,
  });
  const prices = useDevicePrices();
  const hasSteady = plan.split.parts.some((p) => p.id === "steady");
  // The vault value is read by Plunko's server (share balance and share price), so it gets the address.
  const position = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "steady" }, { enabled: Boolean(owner) && hasSteady, staleTime: 30_000, retry: 1 });
  // Read whenever a wallet is connected, not only when the plan holds the part: a user who changed
  // the mix to 0% may still have money in the higher-yield vault and must be able to see and withdraw it.
  const higher = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "higher" }, { enabled: Boolean(owner), staleTime: 30_000, retry: 1 });
  const usdc = funds.data ? Number(funds.data.usdcAtomic) / 1e6 : null;
  const vaultUsd = position.data?.ok ? position.data.valueUsd : null;
  const higherUsd = higher.data?.ok ? higher.data.valueUsd : null;
  const hasHigher = plan.split.parts.some((p) => p.id === "higher");
  const higherHeld = higher.data?.ok === true && BigInt(higher.data.shares) > 0n;
  const totals = trackTotals({
    currency: state.currency,
    usdc,
    vaultUsd,
    higherUsd,
    jitoAtomic: jito.data ?? null,
    jitoPriceUsd: prices.data?.usd[JITOSOL_MINT] ?? null,
  });
  // With no wallet connected the bar shows what this phone last read, with its date: never a bare zero.
  const last = state.lastReading;
  const saved = owner === null && last && state.currency === "USD" ? last.savedUsd : totals.saved;
  const monthly = monthlyAmount(state.target, saved, months);
  // How much could leave each vault now: read only for a vault that holds money, for "what could come out".
  const steadyHeld = position.data?.ok === true && BigInt(position.data.shares) > 0n;
  const steadyFree = trpc.kobby.vaultInstant.useQuery({ part: "steady" }, { enabled: steadyHeld, staleTime: 60_000, retry: 1 });
  const higherFree = trpc.kobby.vaultInstant.useQuery({ part: "higher" }, { enabled: higherHeld, staleTime: 60_000, retry: 1 });
  const steadyFreeUsd = steadyFree.data?.ok ? steadyFree.data.instantUsd : null;
  const higherFreeUsd = higherFree.data?.ok ? higherFree.data.instantUsd : null;
  const steadyShare = position.data?.ok ? position.data.tokensPerShare : null;
  // Each time Track reads the wallet, the phone keeps the reading and its day. The Goal tab reads it
  // back when no wallet is connected. It waits for every read to settle, so a half-read total is never kept.
  const settled = owner !== null && state.currency === "USD" && funds.isSuccess && !(hasSteady && position.isPending) && !higher.isPending && !(steadyHeld && steadyFree.isPending) && !(higherHeld && higherFree.isPending);
  const totalSaved = totals.saved;
  useEffect(() => {
    if (!settled || usdc === null) return;
    saveReading({
      savedUsd: totalSaved,
      vaultUsd: vaultUsd === null && higherUsd === null ? null : (vaultUsd ?? 0) + (higherUsd ?? 0),
      tokensPerShare: steadyShare,
      outNowUsd: outNowUsd({ usdc, steadyUsd: vaultUsd, higherUsd, steadyFreeUsd, higherFreeUsd }),
    });
  }, [settled, usdc, totalSaved, vaultUsd, higherUsd, steadyShare, steadyFreeUsd, higherFreeUsd, saveReading]);
  const trial = trialStage(state.receipts);
  const readAt = formatTime(new Date(funds.dataUpdatedAt));
  const readFailure = funds.isError ? plainError("read your wallet", funds.error, { tr: t }) : null;
  // The goal's moments. All of them count only what was put in, the same as the bar above.
  const counted = owner !== null && funds.isSuccess && state.currency === "USD";
  const started = useMoment(MOMENTS.firstDeposit, counted && state.firstDepositDay !== null);
  const reached = counted ? milestoneReached(saved, state.target) : 0;
  const milestone =
    reached > 0 && state.target !== null
      ? milestoneText({ milestone: reached, phrase, phraseCap, saved, target: state.target, monthsLeft: months, monthsSaving: monthsSaving(state.firstDepositDay, now), holdsHigher: higherHeld }, t)
      : null;
  const milestoneFirst = useMoment(milestoneMoment(reached), reached > 0 && milestoneCelebrates(reached));
  const missed = missedMonth({ now, firstDepositDay: state.firstDepositDay, depositMonths: state.depositMonths, missedAck: state.missedAck });
  const missedText = missed ? missedMonthText({ month: missed, phrase, saved, target: state.target, currency: state.currency, goalBy: state.goalBy, now }, t) : null;
  const moveLine = (amountUsd: number) => withdrawMoveLine({ amountUsd, saved, target: state.target, currency: state.currency, goalBy: state.goalBy, now, phraseCap }, t);
  // Counts signatures made on this screen, so the badge card below reads the new one.
  const [signedCount, setSignedCount] = useState(0);

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback="/" />
        <DreamHeader />
        <ControlStrip link={false} />
        <View>
          <Eyebrow>{words.eyebrow}</Eyebrow>
          <Text className="mt-1 font-display text-[22px] leading-[28px] text-foreground">{words.title}</Text>
        </View>

        <Card>
          <GoalBar saved={saved} target={state.target} currency={state.currency} />
          {readFailure ? (
            <View className="mt-2">
              <ErrorNote line={readFailure.line} detail={readFailure.detail} onRetry={() => void funds.refetch()} />
            </View>
          ) : (
            <Text className="font-sans mt-2 text-xs leading-5 text-muted" accessibilityLiveRegion="polite">
              {owner === null
                ? last && state.currency === "USD"
                  ? words.lastRead(dayLabel(last.day, true, t.copy.dates), t.copy.home.memory.connectToRefresh)
                  : words.maybePart
                : funds.isPending
                  ? words.readingWallet
                  : state.currency === "USD"
                    ? totals.counted.length > 0
                      ? words.readAt(readAt)
                      : words.nothingCounted(readAt)
                    : words.otherCurrency(t.copy.currencyName[state.currency])}
            </Text>
          )}
          {owner === null && wallet.mode === "wallet" ? (
            <Button label={t.copy.home.memory.connectToRefresh} variant="secondary" icon="wallet-outline" loading={wallet.connecting} onPress={() => void wallet.connect()} style={{ marginTop: 12 }} />
          ) : null}
          {monthly !== null && monthly > 0 && state.goalBy ? (
            <Text className="font-sans mt-1 text-sm text-foreground">
              {dreamLine({ kind: state.goal, name: state.goalName, monthly, currency: state.currency, goalBy: state.goalBy }, t)} {t.copy.onboarding.dream.contributionsOnly}
            </Text>
          ) : null}
          {owner !== null && funds.isSuccess && state.currency === "USD" && (totals.counted.length > 0 || holdsJito) ? (
            <View className="mt-3">
              <AdvancedDisclosure title={t.copy.onboarding.details}>
                {totals.counted.length > 0 ? <Text className="font-sans text-xs leading-5 text-muted">{words.counts(countedPhrases(totals.counted, t).join(words.and))}</Text> : null}
                {holdsJito ? <Text className="font-sans text-xs leading-5 text-muted">{words.jitoNotCounted}</Text> : null}
              </AdvancedDisclosure>
            </View>
          ) : null}
        </Card>

        {/* The first deposit, then each milestone: one calm line. The fish celebrates the first
            deposit, half and the whole, once each. */}
        {started ? (
          <View className="flex-row items-center gap-3" accessibilityLiveRegion="polite">
            <Mascot size={48} mood="celebrating" />
            <Text className="font-sans flex-1 text-[15px] font-semibold leading-6 text-foreground">{firstDepositLine(phrase, saved, state.target, t)}</Text>
          </View>
        ) : null}
        {milestone ? (
          <View className="flex-row items-center gap-3 rounded-xl border p-4" style={{ borderColor: K.accentLine, backgroundColor: K.surface }} accessibilityLiveRegion="polite">
            <Mascot size={milestone.milestone === 100 ? 64 : 44} mood={milestoneFirst ? "celebrating" : "idle"} />
            <View className="flex-1">
              <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{milestone.line}</Text>
              {milestone.next ? <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{milestone.next}</Text> : null}
            </View>
          </View>
        ) : null}

        {/* A month with no deposit: the fact, what is still there, and two ways on. No blame. */}
        {missed && missedText ? (
          <Card>
            <Text className="font-sans text-[15px] leading-6 text-foreground" accessibilityLiveRegion="polite">
              {missedText.line}
            </Text>
            {missedText.keepLabel && missedText.moveLabel ? (
              <View className="mt-3 flex-row gap-2">
                <View className="flex-1">
                  <Button label={missedText.keepLabel} variant="secondary" onPress={() => update({ missedAck: missed })} />
                </View>
                <View className="flex-1">
                  <Button label={missedText.moveLabel} variant="secondary" onPress={() => update({ missedAck: missed, goalBy: missedText.movedGoalBy })} />
                </View>
              </View>
            ) : (
              <Button label={words.ok} variant="ghost" onPress={() => update({ missedAck: missed })} style={{ marginTop: 8 }} />
            )}
          </Card>
        ) : null}

        <Card>
          <Eyebrow>{words.partsEyebrow}</Eyebrow>
          {plan.split.parts.map((p, i) => (
            <View key={p.id} className="flex-row items-center gap-3 border-t border-border py-3">
              <View style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: partShade(i) }} />
              <View className="flex-1">
                <Text className="text-[15px] font-semibold text-foreground">
                  {p.pct}% {partLabel(p.id, t)}
                </Text>
                <Text className="font-sans text-xs text-muted">{t.copy.planCard.partTitle[p.id]}</Text>
              </View>
              <Text className="font-sans text-right text-xs text-muted">{partValue(p.id, { usdc, vaultUsd, higherUsd, jitoUsd: totals.jitoUsd, owner }, t)}</Text>
            </View>
          ))}
          {usdc !== null ? <Text className="font-sans mt-2 text-xs text-muted">{words.usdcNow(usd(usdc))}</Text> : null}
          {position.data && !position.data.ok ? (
            <Text className="font-sans mt-1 text-xs" style={{ color: K.watch }} accessibilityLiveRegion="polite">
              {position.data.reason}
            </Text>
          ) : null}
          {position.isError ? (
            <View className="mt-1">
              <ErrorNote line={plainError("read your vault savings", position.error, { tr: t }).line} detail={position.error.message} onRetry={() => void position.refetch()} tone="watch" />
            </View>
          ) : null}
          {totals.jitoUsd !== null ? (
            <View className="mt-1">
              <Text className="font-sans text-xs text-muted">{words.jitoPrice}</Text>
              <DataCredits sources={["coingecko"]} detail={prices.data?.updatedAt ? words.priceRead(formatTime(new Date(prices.data.updatedAt))) : null} />
            </View>
          ) : null}
          {!hasHigher && higherHeld && higherUsd !== null ? (
            <Text className="font-sans mt-2 text-xs text-muted">{words.higherOut(usd(higherUsd))}</Text>
          ) : null}
          {hasHigher && higher.data && !higher.data.ok ? (
            <Text className="font-sans mt-1 text-xs" style={{ color: K.watch }} accessibilityLiveRegion="polite">
              {higher.data.reason}
            </Text>
          ) : null}
          {vaultUsd !== null || higherUsd !== null ? <DataCredits sources={["kamino"]} /> : null}
          {owner && position.data?.ok && BigInt(position.data.shares) > 0n ? <VaultWithdraw owner={owner} valueUsd={position.data.valueUsd} part="steady" moveLine={moveLine} trialIn={trial === "in"} /> : null}
          {owner && higherHeld && higherUsd !== null ? <VaultWithdraw owner={owner} valueUsd={higherUsd} part="higher" moveLine={moveLine} /> : null}
        </Card>

        {state.target && state.goalBy ? (
          <GoalCommitment
            goal={goalTitle(state)}
            amount={state.target}
            currency={state.currency}
            byMonth={state.goalBy}
            parts={plan.split.parts.map((p) => ({ label: t.copy.planCard.partTitle[p.id], pct: p.pct }))}
            onSigned={() => setSignedCount((count) => count + 1)}
          />
        ) : (
          <CommitmentMissing phrase={phrase} />
        )}
        {/* Shows only once a goal is signed and badges are switched on. */}
        <OnchainBadges variant="track" refreshKey={signedCount} />

        {/* The moves signed here that landed and matched, kept on this phone. */}
        <ReceiptsCard receipts={state.receipts} />

        <Button label={addLabel({ now, monthly, currency: state.currency }, t)} onPress={() => router.push({ pathname: PLAN_ROUTES.sign, params: { add: "1" } } as Href)} />
        <TrustBadge more={[t.copy.home.trust.signer]} />
      </ScrollView>
    </ScreenContainer>
  );
}
