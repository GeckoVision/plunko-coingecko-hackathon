import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { Text, View } from "react-native";

import { Row } from "@/components/kobby/buy-ui";
import { ErrorNote } from "@/components/kobby/plan-ui";
import { AdvancedDisclosure, DataCredits, SignerLine } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K, TonePill } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import type { TradeRequest } from "@/lib/wallet/trade-guard";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import type { LandedCheck } from "@/lib/wallet/trade-landed";
import type { SentTransaction } from "@/lib/wallet/trade-send";
import { useLandedChecks, useTradeReview } from "@/lib/wallet/use-trade-review";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { explorerUrl, fundingLines, lostRentLine, reviewCostRows, sendReadiness, type AccountCost } from "@/shared/buy";
import { formatTime } from "@/shared/i18n/format";
import { MAX_TRANSACTION_BYTES, type TradePreparation } from "@/shared/trade";
import { walletMessage } from "@/shared/wallet-messages";

/** CoinGecko's attribution wherever a CoinGecko price is on screen: "Data provided by CoinGecko", linked, with the read time. */
export function CoinGeckoLine({ updatedAt }: { updatedAt?: string | null }) {
  const S = useT().copy.review.screen;
  const read = updatedAt ? new Date(updatedAt) : null;
  const when = read && Number.isFinite(read.getTime()) ? S.priceRead(formatTime(read)) : null;
  return (
    <View style={{ paddingTop: 4 }}>
      <DataCredits sources={["coingecko"]} detail={when} />
    </View>
  );
}

type TxState = "pending" | "confirmed" | "failed";

function useStatuses(signatures: string[]): TxState[] {
  const queries = trpc.useQueries((t) => signatures.map((signature) => t.kobby.claimStatus({ signature }, { refetchInterval: 3_000, retry: 2 })));
  return queries.map((query) => query.data?.state ?? "pending");
}

function Receipt({ sent, total, request, prepared }: { sent: SentTransaction[]; total: number; request: TradeRequest; prepared: TradePreparation }) {
  // After landing, this phone re-reads each transaction and compares it with what it checked.
  const landed = useLandedChecks(request, prepared, sent);
  return <ReceiptCard sent={sent} total={total} landed={landed} />;
}

/** The receipt for any guarded send: on-chain status, the landed check's verdict, Solscan links. */
export function ReceiptCard({ sent, total, landed }: { sent: SentTransaction[]; total: number; landed: (LandedCheck | null)[] }) {
  const signatures = sent.map((entry) => entry.signature);
  const states = useStatuses(signatures);
  const S = useT().copy.review.screen;
  return (
    <Card>
      <Eyebrow>{S.receipt}</Eyebrow>
      {signatures.map((signature, index) => {
        const state = states[index] ?? "pending";
        const check = landed[index];
        const differs = check !== null && check !== undefined && !check.ok;
        return (
          <View key={signature} className="border-b border-border py-2.5 last:border-b-0">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-semibold text-foreground">{S.transactionOf(index + 1, total)}</Text>
              <TonePill tone={differs ? "watch" : state === "confirmed" ? "good" : state === "failed" ? "watch" : "info"} compact>
                {differs ? S.differs : state === "confirmed" ? S.confirmed : state === "failed" ? S.rejected : S.confirming}
              </TonePill>
            </View>
            {differs
              ? check.problems.map((problem) => (
                  <Text key={problem} className="font-sans mt-1 text-[12px] leading-5" style={{ color: K.watch }}>
                    {problem}
                  </Text>
                ))
              : null}
            {check?.ok ? (
              <Text className="font-sans mt-1 text-[12px] leading-5 text-muted" accessibilityLiveRegion="polite">
                {S.reReadOk}
              </Text>
            ) : null}
            <Button
              label={S.viewSolscan}
              variant="ghost"
              icon="open-outline"
              onPress={() => {
                void Linking.openURL(explorerUrl(signature));
              }}
              style={{ marginTop: 8, minHeight: 44, paddingVertical: 6 }}
            />
            <AdvancedDisclosure title={S.details}>
              <Text className="font-sans text-[12px] leading-5 text-muted" selectable>
                {S.signature(signature)}
              </Text>
              {check?.computeBudget.map((line) => (
                <Text key={line} className="font-sans text-[12px] leading-5 text-muted">
                  {line}
                </Text>
              ))}
            </AdvancedDisclosure>
          </View>
        );
      })}
      <Text className="font-sans mt-3 text-[12px] leading-5 text-muted">{S.neverHeldKeys}</Text>
    </Card>
  );
}

type Simulation = { ok: boolean; error?: string | null } | null | undefined;

/** One plain line for the server's test runs; the per-transaction detail sits in TechnicalDetails. */
export function TestRunLine({ simulations }: { simulations: Simulation[] }) {
  const S = useT().copy.review.screen;
  const failed = simulations.findIndex((simulation) => simulation?.ok !== true);
  const ok = simulations.length > 0 && failed < 0;
  const many = simulations.length > 1;
  let line: string;
  if (ok) line = many ? S.testRunAll(simulations.length) : S.testRunOne;
  else line = many ? S.testRunFailedAt(failed + 1) : S.testRunFailed;
  return (
    <View className="mt-2 flex-row items-center gap-2">
      <Ionicons name={ok ? "checkmark-circle-outline" : "alert-circle-outline"} size={15} color={ok ? K.good : K.watch} />
      <Text className="font-sans flex-1 text-[12px] leading-5" style={{ color: ok ? K.secondary : K.watch }} accessibilityLiveRegion={ok ? "none" : "polite"}>
        {line}
      </Text>
    </View>
  );
}

/**
 * The plumbing behind "Details": each server simulation's result and the compiled size, plus the
 * check's own words when the screen showed only the plain line for a refusal it couldn't translate.
 */
export function TechnicalDetails({ simulations, sizes, guardDetails = null }: { simulations: Simulation[]; sizes: number[]; guardDetails?: string | null }) {
  const S = useT().copy.review.screen;
  return (
    <View className="mt-3">
      <AdvancedDisclosure title={S.details}>
        {guardDetails ? (
          <Text className="font-sans text-[12px] leading-5 text-muted" selectable>
            {guardDetails}
          </Text>
        ) : null}
        {simulations.map((simulation, index) => (
          <Text key={index} className="font-sans text-[12px] leading-5 text-muted" selectable>
            {S.simulationLine(index + 1, simulation?.ok ? S.simulationPassed : (simulation?.error ?? S.simulationFailed))}
            {sizes[index] ? S.bytesOf(sizes[index], MAX_TRANSACTION_BYTES) : ""}
          </Text>
        ))}
      </AdvancedDisclosure>
    </View>
  );
}

/** The network fee and the one-time account cost as their own rows, never folded into one sentence. */
export function ReviewCosts({
  checking,
  networkFee,
  accountCost,
  relayPaid = false,
}: {
  checking: boolean;
  networkFee: bigint | null;
  accountCost: AccountCost | null;
  relayPaid?: boolean;
}) {
  const t = useT();
  return (
    <Card>
      <Eyebrow>{t.copy.review.screen.costs}</Eyebrow>
      {reviewCostRows({ networkFee: checking ? undefined : networkFee, accountCost: checking ? undefined : accountCost, relayPaid }, t).map((row) => (
        <Row key={row.label} label={row.label} value={row.value} />
      ))}
    </Card>
  );
}

/**
 * Review and sign for swap, open and close. The claim screen's rule: the button sends only
 * when the app is native, the connected wallet is the owner, every simulation passed, the
 * guard passed on the message this phone compiled, and the wallet holds enough. The guard runs
 * when this renders and again inside the wallet path, right before the wallet opens.
 */
export function TradeReview({
  request,
  prepared,
  onReprepare,
}: {
  request: TradeRequest;
  prepared: TradePreparation;
  onReprepare: () => void;
}) {
  const wallet = useWallet();
  const t = useT();
  const S = t.copy.review.screen;
  const review = useTradeReview(request, prepared);
  const simulations = prepared.groups.map((group) => group.simulation);
  const simulationsOk = simulations.length > 0 && simulations.every((simulation) => simulation?.ok === true);
  const readiness = sendReadiness({
    mode: wallet.mode,
    connected: wallet.address,
    owner: prepared.owner,
    simulationsOk,
    guardOk: review.guard?.ok === true,
    fundingOk: review.funding?.ok === true,
    sending: review.sending,
  }, t);
  const total = prepared.groups.length;
  const guardLine = review.guard && !review.guard.ok ? walletMessage(review.guard.reason, t, "guard") : null;
  const sendShown = review.sendError ? walletMessage(review.sendError, t, "send") : null;
  const lostRent = review.lostRentFacts ? lostRentLine(review.lostRentFacts.binArrayInits, review.lostRentFacts.solPriceUsd, t) : null;
  const partial = review.signatures.length > 0 && review.signatures.length < total;

  if (review.signatures.length === total && total > 0) {
    return <Receipt sent={review.sent} total={total} request={request} prepared={prepared} />;
  }

  return (
    <View className="gap-3">
      <Card>
        <Eyebrow>{S.beforeWallet}</Eyebrow>
        <TestRunLine simulations={simulations} />
        <View className="mt-2 flex-row items-center gap-2">
          <Ionicons
            name={review.checking ? "time-outline" : review.guard?.ok ? "shield-checkmark-outline" : "close-circle-outline"}
            size={15}
            color={review.guard?.ok ? K.good : K.watch}
          />
          <Text className="font-sans flex-1 text-[12px] leading-5 text-muted" accessibilityLiveRegion="polite">
            {review.checking ? S.checking : review.guard?.ok ? S.tradeCheckPassed : (guardLine?.line ?? S.checkNotRun)}
          </Text>
        </View>
        {review.funding ? (
          review.funding.ok ? (
            <Text className="font-sans mt-2 text-[12px] leading-5 text-muted">{S.holdsEnough}</Text>
          ) : (
            fundingLines(review.funding, t).map((line) => (
              <Text key={line} className="font-sans mt-2 text-[12px] leading-5" style={{ color: K.watch }} accessibilityLiveRegion="polite">
                {line}
              </Text>
            ))
          )
        ) : review.checking ? null : (
          <Text className="font-sans mt-2 text-[12px] leading-5 text-muted">{S.cantReadBalances}</Text>
        )}
        {lostRent ? <Text className="font-sans mt-2 text-[12px] leading-5 text-muted">{lostRent}</Text> : null}
        {review.prices ? <CoinGeckoLine updatedAt={review.prices.updatedAt} /> : null}
        <TechnicalDetails simulations={simulations} sizes={review.sizes} guardDetails={guardLine?.details ?? null} />
      </Card>

      <ReviewCosts checking={review.checking} networkFee={review.networkFee} accountCost={review.accountCost} />

      {/* The fee printed is the compiled policy the guard enforces, never a server field. */}
      <SignerLine feeBps={PLUNKO_FEE_BPS} />

      {review.signatures.length > 0 ? <Receipt sent={review.sent} total={total} request={request} prepared={prepared} /> : null}
      {sendShown ? <ErrorNote line={sendShown.line} detail={sendShown.details} /> : null}

      {partial ? (
        <Button label={S.prepareRestAgain} variant="secondary" onPress={onReprepare} />
      ) : wallet.mode === "wallet" && !wallet.connected ? (
        <Button label={S.connect} icon="wallet-outline" loading={wallet.connecting} onPress={() => void wallet.connect()} />
      ) : (
        <Button
          label={total > 1 ? S.signMany(total) : S.sign}
          icon="finger-print-outline"
          loading={review.sending}
          disabled={!readiness.canSend}
          onPress={() => {
            void review.send();
          }}
        />
      )}
      {readiness.reason && !partial ? <Text className="font-sans text-xs leading-5 text-muted">{readiness.reason}</Text> : null}
      <Button label={S.prepareAgain} variant="ghost" onPress={onReprepare} />
    </View>
  );
}
