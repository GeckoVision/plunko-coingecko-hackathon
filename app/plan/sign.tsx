import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams, usePathname, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { AmountField, parseAmount, Row, useDevicePrices } from "@/components/kobby/buy-ui";
import { GoalCommitment } from "@/components/kobby/goal-commitment";
import { goalTitle } from "@/components/kobby/goal-ui";
import { MomentCard } from "@/components/kobby/moment-card";
import { DreamHeader } from "@/components/kobby/dream-header";
import { ErrorNote, PathStep } from "@/components/kobby/plan-ui";
import { ApprovalPreviewCard, FirstStepChoice, WalletBalances } from "@/components/kobby/sign-cards";
import { CoinGeckoLine, TradeReview } from "@/components/kobby/trade-review";
import { RealUsdcCheck } from "@/components/kobby/real-usdc";
import { AdvancedDisclosure, DataCredits, SignerLine, TrustBadge } from "@/components/kobby/trust";
import { VaultReview } from "@/components/kobby/vault-review";
import { BackButton, Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { WalletStatusRow } from "@/components/kobby/wallet-status";
import { ScreenContainer } from "@/components/screen-container";
import { track } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { amountInputText, formatMoney as formatLocal, formatNumber } from "@/shared/i18n/format";
import { useWalletUsdc } from "@/lib/data/use-wallet-usdc";
import { dayKey, useKobby } from "@/lib/state/kobby-store";
import { isPreviewSession, upgradeHref, useSession } from "@/lib/state/session";
import { trpc } from "@/lib/trpc";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import type { TradeRequest } from "@/lib/wallet/trade-guard";
import { WALLET_IDLE_AT_SIGN } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import type { PlanPartId } from "@/shared/best-fit";
import { quoteLines, swapAmountCheck, toAtomicAmount } from "@/shared/buy";
import { goalPhrase, monthsLeft, stampLabel } from "@/shared/goals";
import { depositDetail } from "@/shared/events";
import { putInUsd, trialOnly } from "@/shared/memory";
import { nothingSentLine, plainErrorT } from "@/shared/plain-error";
import { PLAN_ROUTES, firstStepLine, firstStepUsd, partLabel, planLead, signKind, signSteps, signSummary, solNeeded, solNeededFor, splitAmounts, vaultPartOf } from "@/shared/plan";
import { MONEY_ROUTES } from "@/shared/money";
import {
  TRIAL_USD,
  approvalPreview,
  depositAction,
  fundingOffer,
  parseUsdParam,
  relayPaidFor,
  signDepositsBanner,
  signFeeLine,
  signRelayPaid,
  signStart,
  solToHold,
  trialOffer,
} from "@/shared/sign-preview";
import { relayAsk } from "@/shared/fee-route";
import { MOMENTS, depositLandedLine, monthDoneLine, recordDeposit } from "@/shared/track-copy";
import { TRADE_TOKENS, VAULT_TOTAL_CEILING_USD } from "@/shared/trade";
import { zeroFeeRow } from "@/shared/trust-copy";
import {
  KAMINO_VAULTS,
  depositsState,
  expectedShares,
  isVaultOff,
  queueWarningLine,
  retryPrepareSelfPaid,
  vaultDepositAsk,
  vaultRefusalLine,
  vaultRoomUsd,
  vaultTotalCap,
  type VaultPart,
  type VaultRequest,
} from "@/shared/vault";
import { refreshBalances } from "@/lib/data/balance-refresh";


type SwapPair = { from: "USDC" | "SOL"; to: "JitoSOL" | "USDC" };

/**
 * One guarded swap for one part, on the existing path: swapPrepare on the server, then the
 * phone's TradeReview (guard, simulation, funding, the wallet signs). The amount comes from the
 * plan; SOL amounts are valued at the price this phone read itself.
 */
function PartSwap({ pair, usd }: { pair: SwapPair; usd: number }) {
  const t = useT();
  const S = t.copy.sign;
  const usdText = (value: number) => formatLocal(value, "USD", t.locale, { decimals: 2 });
  const wallet = useWallet();
  const prices = useDevicePrices();
  const prepare = trpc.kobby.swapPrepare.useMutation();
  const [request, setRequest] = useState<TradeRequest | null>(null);
  const solPrice = prices.data?.usd[TRADE_TOKENS.SOL.mint] ?? null;
  const amountUi = pair.from === "USDC" ? usd : solPrice ? Math.floor((usd / solPrice) * 1e6) / 1e6 : Number.NaN;
  const check = swapAmountCheck({ from: pair.from, amountUi, solPriceUsd: solPrice });
  const owner = wallet.address;

  const ask = () => {
    if (!check.ok || !owner) return;
    const inAmount = toAtomicAmount(amountUi, TRADE_TOKENS[pair.from].decimals).toString();
    setRequest({ action: "swap", owner, inputMint: TRADE_TOKENS[pair.from].mint, outputMint: TRADE_TOKENS[pair.to].mint, inAmount });
    prepare.mutate({ owner, from: pair.from, to: pair.to, amountUi });
  };

  const prepared = prepare.data;
  const lines = prepared?.ok && prepared.quote ? quoteLines(prepared.quote) : null;
  const fee = zeroFeeRow(PLUNKO_FEE_BPS);
  const failure = prepare.error ? plainErrorT("prepareSwap", prepare.error, t, { beforeSend: true }) : null;

  return (
    <View className="gap-3">
      <Row
        label={S.putIn}
        value={pair.from === "USDC" ? `${formatNumber(usd, t.locale, { decimals: 2 })} USDC` : Number.isFinite(amountUi) ? S.solAbout(String(amountUi), usdText(usd)) : S.readingSol}
      />
      <Row label={S.get} value={pair.to} />
      {fee ? <Row label={fee.label} value={fee.value} /> : null}
      {pair.from === "SOL" && solPrice !== null ? <CoinGeckoLine updatedAt={prices.data?.updatedAt} /> : null}
      {check.reason && !(pair.from === "SOL" && solPrice === null) ? <Text className="font-sans text-xs leading-5" style={{ color: K.watch }}>{check.reason}</Text> : null}
      <Button label={S.getQuote} onPress={ask} loading={prepare.isPending} disabled={!check.ok || !owner || prepare.isPending} />
      {!owner ? <Text className="font-sans text-xs leading-5 text-muted">{S.connectQuote}</Text> : null}
      {failure ? <ErrorNote line={failure.line} detail={failure.detail} onRetry={ask} /> : null}
      {prepared && !prepared.ok ? <ErrorNote line={S.stopped(nothingSentLine(prepared.reason))} /> : null}
      {prepared?.ok && lines ? (
        <Card>
          <Eyebrow>{S.jupiterQuote}</Eyebrow>
          <Row label={S.expect} value={lines.expectedOut} />
          <Row label={S.least} value={lines.minimumOut} />
          <Row label={S.route} value={lines.venues} />
        </Card>
      ) : null}
      {prepared?.ok && request ? <TradeReview request={request} prepared={prepared} onReprepare={ask} /> : null}
    </View>
  );
}

/**
 * "No dollars yet?" under each part. A wallet app is offered the guarded SOL to USDC swap; the
 * sign-in wallet holds no SOL, so it is sent to Add money instead.
 */
function NoDollarsYet({ usd, spaced = false }: { usd: number; spaced?: boolean }) {
  const t = useT();
  const wallet = useWallet();
  const [swap, setSwap] = useState(false);
  const offer = fundingOffer(relayPaidFor(wallet.source), t);
  const style = spaced ? { marginTop: 12 } : undefined;
  if (offer.kind === "add-money") return <Button label={offer.label} variant="secondary" onPress={() => router.push(MONEY_ROUTES.add as Href)} style={style} />;
  return swap ? <PartSwap pair={{ from: "SOL", to: "USDC" }} usd={usd} /> : <Button label={offer.label} variant="secondary" onPress={() => setSwap(true)} style={style} />;
}

/**
 * A real Kamino vault deposit for one part (steady: Steakhouse USDC; higher: RWA USDC). The device
 * builds the VaultRequest from the typed amount, the server prepares it (vaultDepositPrepare), and
 * VaultReview runs the phone's vault check on its own compile before the wallet opens. A
 * kill-switch refusal is said plainly, and the SOL to USDC swap stays offered, because a deposit
 * needs USDC in the wallet first.
 *
 * The higher-yield vault adds one step before anything is prepared: the queue warning with the
 * live "instant now" figure, and a tick the user must make (QueueTick, at the top of Sign, for
 * every profile that holds the higher vault). Without it this card is not even shown, the request
 * is never built, the server refuses, and the phone check refuses.
 */
function VaultDeposit({
  part,
  usd,
  trial = false,
  acknowledged,
  walletUsdc,
}: {
  part: VaultPart;
  usd: number;
  trial?: boolean;
  acknowledged: boolean;
  /** The wallet's USDC, or null while unread: an empty wallet makes Add money the step. */
  walletUsdc: number | null;
}) {
  const t = useT();
  const S = t.copy.sign;
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  const utils = trpc.useUtils();
  const queryClient = useQueryClient();
  const vault = KAMINO_VAULTS[part];
  const needsAck = vault.queueWarning === true;
  const prepare = trpc.kobby.vaultDepositPrepare.useMutation();
  const relayConfig = trpc.kobby.relayConfig.useQuery(undefined, { enabled: wallet.source === "wallet-app", staleTime: 60_000, retry: 1 });
  const instant = trpc.kobby.vaultInstant.useQuery({ part }, { staleTime: 60_000, retry: 1 });
  const position = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part }, { enabled: Boolean(owner), staleTime: 30_000, retry: 1 });
  const [request, setRequest] = useState<VaultRequest | null>(null);
  // What a landed deposit says, kept for this card: the first one ever starts the goal.
  const { state, update, addReceipt } = useKobby();
  const [landed, setLanded] = useState<{ line: string; signature: string; usd: number } | null>(null);
  const action = depositAction(walletUsdc, t, { landed: landed !== null });
  const switchedOff = instant.data?.enabled === false || isVaultOff(prepare.data?.reason);

  const ask = () => {
    if (!owner) return;
    // The phone holds one deposit to the hard ceiling; the saver's live total is the server's to check.
    const built = vaultDepositAsk(owner, usd, part, VAULT_TOTAL_CEILING_USD, { queueAcknowledged: acknowledged });
    if (!built) return;
    setRequest(built.request);
    // Kora pays (the sign-in wallet, or a wallet app while the relay is on for it): the server
    // simulates with Kora paying. A wallet app the server can't prepare that way is asked again
    // with the wallet paying (retryPrepareSelfPaid, below).
    prepare.mutate(relayAsk(wallet.source, relayConfig.data) ? { ...built.input, relay: true } : built.input);
  };
  useEffect(() => {
    const asked = prepare.variables;
    if (asked?.relay && retryPrepareSelfPaid(wallet.source, prepare.data)) prepare.mutate({ ...asked, relay: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per prepared answer
  }, [prepare.data, wallet.source]);

  const prepared = prepare.data;
  const failure = prepare.error ? plainErrorT("prepareDeposit", prepare.error, t, { beforeSend: true }) : null;
  const tokensPerShare = position.data?.ok ? position.data.tokensPerShare : null;
  const shares = request?.action === "deposit" ? expectedShares(BigInt(request.atomic), tokensPerShare) : null;
  return (
    <View className="gap-3">
      <Text className="font-sans text-[13px] leading-5 text-muted">{S.deposit(formatLocal(usd, "USD", t.locale, { decimals: 2 }), vault.name)}</Text>
      <AdvancedDisclosure title={t.copy.onboarding.details}>
        <Text className="font-sans text-xs leading-5 text-muted">
          {S.sharesBack} {t.copy.review.runBy[part]}
        </Text>
      </AdvancedDisclosure>
      {switchedOff ? (
        <Text className="font-sans text-sm leading-6" style={{ color: K.watch }} accessibilityLiveRegion="polite">
          {t.copy.review.vaultScreen.depositsOffInline}
        </Text>
      ) : (
        <>
          {/* With $0 in the wallet, adding money is the step; Prepare waits, and says why. */}
          {action.addMoneyFirst ? <Button label={S.addMoneyFirst} onPress={() => router.push(MONEY_ROUTES.add as Href)} /> : null}
          <Button
            label={S.prepareDeposit}
            variant={action.addMoneyFirst ? "secondary" : undefined}
            onPress={ask}
            loading={prepare.isPending}
            disabled={action.addMoneyFirst || !owner || prepare.isPending || usd <= 0 || (needsAck && !acknowledged)}
          />
          {action.reason ? <Text className="font-sans text-xs leading-5 text-muted">{action.reason}</Text> : null}
        </>
      )}
      {!owner ? <Text className="font-sans text-xs leading-5 text-muted">{S.connectDeposit}</Text> : null}
      {failure ? <ErrorNote line={failure.line} detail={failure.detail} onRetry={ask} /> : null}
      {prepared && !prepared.ok && !isVaultOff(prepared.reason) ? <ErrorNote line={S.stopped(vaultRefusalLine("deposit", prepared.reason, t))} /> : null}
      {prepared?.ok && request ? (
        <VaultReview
          request={request}
          prepared={prepared}
          sharesExpected={shares}
          onReprepare={ask}
          // The wallet's USDC moved too: read it again, so the total never counts the same dollars twice.
          onLanded={() => void refreshBalances(queryClient, utils)}
          onVerified={(signatures) => {
            // Only a deposit that landed and matched what Plunko checked is recorded, as a plain fact
            // (its month, and the first day ever). It never touches the lesson streak or XP.
            const first = state.firstDepositDay === null;
            // What was signed is the prepared request, not the amount the screen shows now: the two can differ after a change.
            const landedUsd = request.action === "deposit" ? Number(request.atomic) / 1e6 : usd;
            const months = monthsLeft(state.goalBy, new Date());
            const line = depositLandedLine({ usd: landedUsd, part, first, phrase: goalPhrase(state.goal, state.goalName, t.copy.goalPhrase) }, t);
            const signature = signatures[signatures.length - 1] ?? "";
            setLanded({ line: first ? line : `${line} ${monthDoneLine({ now: new Date(), monthsLeft: months, phrase: goalPhrase(state.goal, state.goalName, t.copy.goalPhrase) }, t)}`, signature, usd: landedUsd });
            update({ ...recordDeposit(state, dayKey()), signStartChoice: null });
            track("deposit_signed", depositDetail({ trial, first }));
            // The receipt stays on this phone: kind, part, amount, date and the public signature.
            addReceipt({ kind: "deposit", part, usd: landedUsd, at: new Date().toISOString(), signature, ...(trial ? { trial: true as const } : {}) });
          }}
        />
      ) : null}
      {/* The landed moment: the goal, what moved, the ring filling once, the transaction. No fish on Sign. */}
      {landed ? (
        <MomentCard kind="deposit" part={part} usd={landed.usd} signature={landed.signature} trial={trial} line={trial ? undefined : landed.line}>
          {trial ? <Button label={t.copy.home.memory.takeTrialOut} variant="secondary" onPress={() => router.push(PLAN_ROUTES.track as Href)} /> : null}
        </MomentCard>
      ) : null}
      {action.addMoneyFirst || landed ? null : <NoDollarsYet usd={usd} />}
    </View>
  );
}

/**
 * A part with no guarded deposit (none today: both vaults deposit) is never a step to sign. Its
 * share of the first step is kept as USDC, and the card says so before any review.
 */
function ComingSoonPart({ id, usd }: { id: PlanPartId; usd: number }) {
  const t = useT();
  return (
    <Card>
      <Text className="text-[13px] font-semibold text-muted">{partLabel(id, t)}</Text>
      <Text className="mt-1 font-display text-[22px] leading-[28px] text-foreground">{t.copy.sign.heldTitle(formatLocal(usd, "USD", t.locale, { decimals: 2 }))}</Text>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{t.copy.sign.heldBody(t.copy.planCard.partTitle[id])}</Text>
      <NoDollarsYet usd={usd} spaced />
    </Card>
  );
}

function KeepPart({ usd }: { usd: number }) {
  const t = useT();
  return (
    <View className="gap-3">
      <Text className="font-sans text-[13px] leading-5 text-muted">{t.copy.sign.keepPart(formatLocal(usd, "USD", t.locale, { decimals: 2 }))}</Text>
      <NoDollarsYet usd={usd} />
    </View>
  );
}

/**
 * Sign's one deposits banner, for every vault the profile holds whose switch is not on. It fails
 * closed: while a switch is still being read, or the read failed, it says so instead of showing
 * nothing.
 */
function DepositsBanner({ banner, onRetry }: { banner: NonNullable<ReturnType<typeof signDepositsBanner>>; onRetry: () => void }) {
  const checkAgain = useT().copy.sign.checkAgain;
  const calm = banner.state === "checking";
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="rounded-2xl border p-4"
      style={{ borderColor: calm ? K.border : K.watch, backgroundColor: calm ? K.surface : K.watchSoft }}
    >
      <Text className="font-sans text-[15px] font-semibold" style={{ color: calm ? K.text : K.watch }}>
        {banner.title}
      </Text>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-foreground">{banner.body}</Text>
      {banner.state === "unknown" ? <Button label={checkAgain} variant="secondary" onPress={onRetry} style={{ marginTop: 12 }} /> : null}
    </View>
  );
}

/**
 * The queue tick, before anything is prepared, whenever the chosen profile holds the higher-yield
 * vault: the warning with the live "instant now" figure and a box the user must tick. Unticking
 * takes the yes back: the step below is unmounted, so a review prepared under it is dropped.
 */
function QueueTick({ acknowledged, onChange }: { acknowledged: boolean; onChange: (next: boolean) => void }) {
  const t = useT();
  const instant = trpc.kobby.vaultInstant.useQuery({ part: "higher" }, { staleTime: 60_000, retry: 1 });
  const reading = instant.data?.ok ? { instantUsd: instant.data.instantUsd, tvlUsd: instant.data.tvlUsd } : null;
  return (
    <View className="rounded-xl border p-3" style={{ borderColor: K.watch, backgroundColor: K.watchSoft }}>
      <Text className="text-[13px] font-semibold" style={{ color: K.watch }}>
        {t.copy.sign.queueTitle}
      </Text>
      <Text className="font-sans mt-1 text-[13px] leading-5 text-foreground" accessibilityLiveRegion="polite">
        {queueWarningLine(reading, t)}
      </Text>
      <DataCredits sources={["kamino"]} detail={instant.data?.ok ? t.copy.higher.read(stampLabel(instant.data.readAt, t.copy.dates)) : null} />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: acknowledged }}
        accessibilityLabel={t.copy.review.vaultScreen.queueAckLabel}
        onPress={() => onChange(!acknowledged)}
        className="mt-1 flex-row items-center gap-3"
        style={{ minHeight: 44 }}
      >
        <Ionicons name={acknowledged ? "checkbox" : "square-outline"} size={24} color={acknowledged ? K.accentText : K.text} />
        <Text className="font-sans flex-1 text-[14px] leading-5 text-foreground">{t.copy.review.vaultScreen.queueAckLabel}</Text>
      </Pressable>
    </View>
  );
}

export default function SignScreen() {
  const { state, update } = useKobby();
  const t = useT();
  const SIGN_COPY = t.copy.sign;
  const usdText = (value: number) => formatLocal(value, "USD", t.locale, { decimals: 2 });
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  // Track's "Add December's $84" opens this screen with ?add=1: the same reviews, another title.
  const params = useLocalSearchParams<{ add?: string; ack?: string; usd?: string }>();
  // The wallet's dollars, read before Sign picks where to start; "Put it to work" passes ?usd=.
  const { usdc: walletUsdc, settled: fundsSettled } = useWalletUsdc();
  const arrivedUsd = parseUsdParam(params.usd);
  // The preview has no wallet: "Connect your wallet" is a real sign-in that comes back here.
  const previewSession = isPreviewSession(useSession().session);
  const pathname = usePathname();
  const hereHref = `${pathname}${params.add === "1" ? "?add=1" : ""}${arrivedUsd !== null ? `${params.add === "1" ? "&" : "?"}usd=${arrivedUsd}` : ""}`;
  // A saver whose only deposit is the "$1 to try" is still making the first step.
  const adding = params.add === "1" || (state.firstDepositDay !== null && !trialOnly(state.receipts));
  const months = monthsLeft(state.goalBy, new Date());
  const phrase = goalPhrase(state.goal, state.goalName, t.copy.goalPhrase);
  const plan = planLead({ currency: state.currency, months }, state.profile);
  // The tick is asked whenever the profile holds the higher-yield vault, before anything is prepared.
  // The warning before Higher yield (Figma 3b) asks the same tick; its yes arrives as ?ack=1 and can still be unticked here.
  const [acknowledged, setAcknowledged] = useState(params.ack === "1");
  const hasSteady = plan.split.parts.some((p) => p.id === "steady");
  const hasHigher = plan.split.parts.some((p) => p.id === "higher");
  // Read for every plan: the "$1 to try" goes to the steady vault, and shows only while its switch is on.
  const steadyStatus = trpc.kobby.vaultInstant.useQuery({ part: "steady" }, { staleTime: 60_000, retry: 1 });
  const higherStatus = trpc.kobby.vaultInstant.useQuery({ part: "higher" }, { staleTime: 60_000, retry: 1, enabled: hasHigher });
  const deposits = depositsState(steadyStatus);
  const higherDeposits = depositsState(higherStatus);
  const banner = signDepositsBanner({ steady: hasSteady ? deposits : null, higher: hasHigher ? higherDeposits : null }, t);
  // "$1 to try": steady vault only, one deposit. The default for a saver with no receipts.
  const offer = trialOffer({ steadyDeposits: deposits, receipts: state.receipts, firstDepositDay: state.firstDepositDay });
  const [choice, setChoice] = useState<"trial" | "full" | null>(null);
  // The savings total while Plunko is new (kobby.tradeStatus) and what both vaults already hold: the
  // amount is held to the room left. Unread, the field falls back to the total; the server reads
  // both itself and refuses anything over, so this only spares the saver a refusal.
  const tradeStatus = trpc.kobby.tradeStatus.useQuery(undefined, { staleTime: 60_000, retry: 1 });
  const vaultCap = vaultTotalCap(tradeStatus.data?.vaultTotalMaxUsd);
  const steadyHeld = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "steady" }, { enabled: Boolean(owner), staleTime: 30_000, retry: 1 });
  const higherHeld = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "higher" }, { enabled: Boolean(owner), staleTime: 30_000, retry: 1 });
  const room = owner ? vaultRoomUsd(vaultCap, [steadyHeld.data, higherHeld.data]) : null;
  const limit = room === null ? vaultCap : Math.min(vaultCap, room);
  // The same default Check reviewed: a first step toward the goal, never above the cap.
  const goal = { currency: state.currency, target: state.target, months };
  const [totalText, setTotalText] = useState(() => amountInputText(firstStepUsd(goal), t.locale));
  // Set once, when the switch and the wallet have been read: a wallet with $1 or more starts on
  // "My first step" at what it holds (signStart). It then stays through the landing, so the moment card is not lost.
  if (choice === null && fundsSettled && deposits !== "checking") {
    const start = signStart({ walletUsdc, arrivedUsd, goal, depositedUsd: putInUsd(state.receipts), trialVisible: offer.visible, trialSelected: offer.selected, saved: state.signStartChoice, capUsd: vaultCap });
    setChoice(start.choice);
    setTotalText(amountInputText(start.amount, t.locale));
  }
  const trial = choice === "trial";
  // Counted once per visit, once Sign knows where it starts.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || choice === null) return;
    opened.current = true;
    track("sign_open", walletUsdc !== null && walletUsdc >= 1 ? "funded" : "unfunded");
  }, [choice, walletUsdc]);
  const [index, setIndex] = useState(0);
  const total = trial ? TRIAL_USD : parseAmount(totalText);
  const totalOk = Number.isFinite(total) && total > 0 && total <= limit;
  const amounts = !totalOk ? [] : trial ? [{ id: "steady" as const, usd: TRIAL_USD }] : splitAmounts(plan.split, total);
  // Only parts a wallet can sign today are steps; a coming-soon part is kept as USDC, not a step.
  const { steps, held } = signSteps(amounts);
  const current = steps[Math.min(index, Math.max(0, steps.length - 1))];
  const last = index >= steps.length - 1;
  const sol = trial ? solNeededFor(["steady"]) : solNeeded(plan.split);
  // Plunko's relay pays the fee for the sign-in wallet, and for a wallet app while the relay is on
  // for wallet apps (founder, 11 Dec 2026): neither is told to hold SOL for a deposit.
  const relayConfig = trpc.kobby.relayConfig.useQuery(undefined, { enabled: wallet.source === "wallet-app", staleTime: 60_000, retry: 1 });
  const relayPaid = signRelayPaid({ source: wallet.source, relay: relayConfig.data, stepKinds: steps.map((step) => signKind(step.id)) });
  const fee = signFeeLine({ relayPaid, sol }, t);
  // The promise is a message: it needs an amount and a month to say, and a wallet that can sign.
  const canPromise = state.target !== null && state.goalBy !== null;
  const promiseSigned = state.moments.includes(MOMENTS.firstSignature);
  // Nothing below the tick is shown, so nothing can be prepared, until a higher-yield profile's tick is made.
  const queueLocked = hasHigher && !acknowledged;
  const preview = approvalPreview({
    promise: !canPromise || wallet.mode !== "wallet" ? "unavailable" : promiseSigned ? "signed" : "sign",
    phrase,
    steps,
    wallet: owner,
    relayPaid,
  }, t);

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback={PLAN_ROUTES.plan as Href} />
        {/* No fish on Sign: the header is the goal alone. The wallet card and the signer line say who signs, so no control strip repeats it. */}
        <DreamHeader mark={false} />
        <View>
          <PathStep stage="Sign" />
          <Text className="mt-1 font-display text-[22px] leading-[28px] text-foreground">
            {adding ? SIGN_COPY.nextStepToward(phrase) : SIGN_COPY.firstStepToward(phrase)}
          </Text>
        </View>

        {/* One short banner for every vault in the profile whose deposits are not on. */}
        {banner ? (
          <DepositsBanner
            banner={banner}
            onRetry={() => {
              void steadyStatus.refetch();
              if (hasHigher) void higherStatus.refetch();
            }}
          />
        ) : null}

        {/* First: the decision. "$1 to try" or the first step, and how much. */}
        <Card>
          {offer.visible ? (
            <FirstStepChoice
              trial={trial}
              fullSub={firstStepLine(goal, Number.isFinite(parseAmount(totalText)) && parseAmount(totalText) > 0 ? parseAmount(totalText) : firstStepUsd(goal, vaultCap), t, vaultCap)}
              onChoose={(next) => {
                setChoice(next);
                setIndex(0);
                // Kept with the plan, so a force-stop brings back the same start (13 Dec 2026).
                const typed = parseAmount(totalText);
                update({ signStartChoice: next === "trial" ? { choice: "trial", usd: TRIAL_USD } : Number.isFinite(typed) && typed > 0 ? { choice: "full", usd: typed } : null });
              }}
            />
          ) : null}
          {trial ? (
            <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">
              {usdText(TRIAL_USD)} {SIGN_COPY.trialLine}
            </Text>
          ) : (
            <AmountField
              label={SIGN_COPY.howMuch}
              value={totalText}
              onChange={(text) => {
                setTotalText(text);
                setIndex(0);
                const typed = parseAmount(text);
                if (Number.isFinite(typed) && typed > 0) update({ signStartChoice: { choice: "full", usd: typed } });
              }}
              unit="USD"
              hint={
                totalOk
                  ? firstStepLine(goal, total, t, vaultCap)
                  : room !== null && room < 0.01
                    ? t.copy.review.vault.totalFull(formatLocal(vaultCap, "USD", t.locale, { decimals: 2 }))
                    : room !== null && room < vaultCap
                    ? SIGN_COPY.roomHint(formatLocal(room, "USD", t.locale, { decimals: 2 }))
                    : SIGN_COPY.amountHint(formatLocal(0, "USD", t.locale), formatLocal(vaultCap, "USD", t.locale))
              }
            />
          )}
          {totalOk && held.length > 0 ? (
            <Text className="font-sans mt-3 text-[13px] leading-5 text-foreground">{signSummary(amounts, t)}</Text>
          ) : null}
        </Card>

        {/* Then the wallet. With none yet, the way to look without one sits right next to Connect. */}
        <WalletStatusRow onConnect={() => (previewSession ? router.push(upgradeHref(hereHref) as Href) : void wallet.connect())} idleCopy={WALLET_IDLE_AT_SIGN} />
        {!owner ? <Button label={SIGN_COPY.previewWithoutWallet} variant="secondary" onPress={() => router.push(PLAN_ROUTES.track as Href)} /> : null}

        {/* What will be signed, in plain words with a count, before anything is prepared. */}
        <ApprovalPreviewCard preview={preview} />

        {/* Then the queue tick, whenever the profile holds the higher-yield vault. */}
        {hasHigher ? (
          <QueueTick
            acknowledged={acknowledged}
            onChange={(next) => {
              setAcknowledged(next);
              setIndex(0);
            }}
          />
        ) : null}

        {/* As soon as the wallet is connected: what it holds, and what is missing for this step. */}
        {owner && totalOk ? <WalletBalances owner={owner} needUsd={total} needSol={solToHold({ relayPaid, sol })} /> : null}

        {/* After the decision: who pays the network fee. A wallet app needs a little SOL; the sign-in wallet needs none. */}
        <View className="rounded-2xl border border-border p-4">
          <View className="flex-row items-start gap-2">
            <Ionicons name="flash-outline" size={16} color={K.accentText} style={{ marginTop: 2 }} />
            <Text className="font-sans flex-1 text-[13px] leading-5 text-foreground">{fee.line}</Text>
          </View>
          <View className="mt-2">
            <AdvancedDisclosure title={fee.detailTitle}>
              <Text className="font-sans text-xs leading-5 text-muted">{fee.detail}</Text>
            </AdvancedDisclosure>
          </View>
        </View>

        {/* Before any deposit: the USDC this asks for is the real one (Gecko dataset seeker-lookalikes). */}
        <RealUsdcCheck />

        {/* The first thing a wallet is asked: the free promise. It is a message, so it works with an empty wallet. */}
        <View>
          <Text accessibilityRole="header" className="font-display text-[20px] leading-[26px] text-foreground">
            {SIGN_COPY.promiseLead}
          </Text>
          <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{canPromise ? SIGN_COPY.promiseSub : SIGN_COPY.promiseNeedsGoal}</Text>
        </View>
        {state.target !== null && state.goalBy !== null ? (
          <GoalCommitment
            goal={goalTitle(state)}
            amount={state.target}
            currency={state.currency}
            byMonth={state.goalBy}
            parts={plan.split.parts.map((p) => ({ label: t.copy.planCard.partTitle[p.id], pct: p.pct }))}
            fish={false}
            compact
          />
        ) : (
          <Button label={SIGN_COPY.editGoal} variant="ghost" onPress={() => router.push("/goal/edit")} />
        )}

        <Text accessibilityRole="header" className="font-display text-[20px] leading-[26px] text-foreground">
          {adding ? SIGN_COPY.nextDeposit : SIGN_COPY.moneyLead}
        </Text>
        {current && queueLocked ? (
          <Text className="font-sans text-[13px] leading-5 text-muted" accessibilityLiveRegion="polite">
            {SIGN_COPY.tickFirst}
          </Text>
        ) : current ? (
          // A different wallet address starts the part over: a prepared review carries its owner.
          <Card key={`${current.id}-${total}-${wallet.address ?? "none"}`}>
            <Text className="text-[13px] font-semibold text-muted">
              {SIGN_COPY.stepOf(index + 1, steps.length, t.copy.plan.partLabel[current.id])}
            </Text>
            <Text className="mt-1 font-display text-[34px] leading-[40px]" style={{ color: K.accentText }}>
              {usdText(current.usd)}
            </Text>
            <Text className="font-sans mb-3 text-xs text-muted">{t.copy.planCard.partTitle[current.id]}</Text>
            {signKind(current.id) === "swap-jitosol" ? (
              wallet.connected ? (
                <PartSwap pair={{ from: "USDC", to: "JitoSOL" }} usd={current.usd} />
              ) : (
                <Text className="font-sans text-[13px] leading-5 text-muted">{SIGN_COPY.connectSwap}</Text>
              )
            ) : signKind(current.id) === "vault-deposit" ? (
              <VaultDeposit part={vaultPartOf(current.id) ?? "steady"} usd={current.usd} trial={trial} acknowledged={acknowledged} walletUsdc={walletUsdc} />
            ) : (
              <KeepPart usd={current.usd} />
            )}
          </Card>
        ) : null}

        {held.map((a) => (
          <ComingSoonPart key={a.id} id={a.id} usd={a.usd} />
        ))}

        <SignerLine feeBps={PLUNKO_FEE_BPS} />

        {current && !last ? (
          <Button label={SIGN_COPY.next(t.copy.plan.partLabel[steps[index + 1].id])} variant="secondary" onPress={() => setIndex((i) => i + 1)} />
        ) : (
          <Button label={SIGN_COPY.seeProgress} variant="secondary" onPress={() => router.push(PLAN_ROUTES.track as Href)} />
        )}
        {/* The refusal rule stays in plain sight; the rest sits behind the badge. */}
        <Text className="font-sans text-center text-[13px] leading-5 text-foreground">{t.copy.planCard.signStop}</Text>
        <TrustBadge />
      </ScrollView>
    </ScreenContainer>
  );
}
