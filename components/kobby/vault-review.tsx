import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef } from "react";
import { Platform, Text, View } from "react-native";

import { Row } from "@/components/kobby/buy-ui";
import { ErrorNote } from "@/components/kobby/plan-ui";
import { RelayPreviewBlock } from "@/components/kobby/relay-preview";
import { ReceiptCard, ReviewCosts, TechnicalDetails, TestRunLine } from "@/components/kobby/trade-review";
import { SignerLine } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { track } from "@/lib/data/events";
import { useT } from "@/lib/i18n/use-copy";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import { relayPreviewShown, relayWalletNoteShown } from "@/lib/wallet/relay-preview";
import type { SentTransaction } from "@/lib/wallet/trade-send";
import { useVaultLandedChecks, useVaultReview } from "@/lib/wallet/use-trade-review";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { fundingLines, sendReadiness, vaultReviewRows, withdrawFeeLine } from "@/shared/buy";
import { signatureDetail, signatureOutcome } from "@/shared/events";
import { vaultByAddress, type VaultPreparation, type VaultRequest } from "@/shared/vault";
import { walletMessage } from "@/shared/wallet-messages";

function VaultReceipt({
  request,
  prepared,
  sent,
  onLanded,
  onVerified,
}: {
  request: VaultRequest;
  prepared: VaultPreparation;
  sent: SentTransaction[];
  onLanded?: () => void;
  /** Runs once, only when every transaction landed AND matched what Plunko checked before signing. */
  onVerified?: () => void;
}) {
  const landed = useVaultLandedChecks(request, prepared, sent);
  const done = landed.length > 0 && landed.every((check) => check !== null);
  const told = useRef(false);
  useEffect(() => {
    if (done && !told.current) {
      told.current = true;
      onLanded?.();
      if (landed.every((check) => check?.ok === true)) onVerified?.();
    }
  }, [done, landed, onLanded, onVerified]);
  return <ReceiptCard sent={sent} total={prepared.groups.length} landed={landed} />;
}

/**
 * Review and sign one vault deposit or withdraw, the trade review's rule: the button sends only
 * when the app is native or inside a wallet, the connected wallet is the owner, the server's
 * simulation passed, this phone's vault check passed on its own compile, and the wallet holds
 * enough. The check runs again inside the wallet path, right before the wallet opens.
 */
export function VaultReview({
  request,
  prepared,
  sharesExpected = null,
  onReprepare,
  onLanded,
  onVerified,
}: {
  request: VaultRequest;
  prepared: VaultPreparation;
  sharesExpected?: bigint | null;
  onReprepare: () => void;
  onLanded?: () => void;
  /** Runs once, only when every transaction landed AND matched; it gets their signatures, in order. */
  onVerified?: (signatures: string[]) => void;
}) {
  const wallet = useWallet();
  const t = useT();
  const S = t.copy.review.screen;
  const review = useVaultReview(request, prepared);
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
  const vaultName = vaultByAddress(request.vault)?.name ?? S.chosenVault;
  const guardLine = review.guard && !review.guard.ok ? walletMessage(review.guard.reason, t, "guard") : null;
  const sendShown = review.sendError ? walletMessage(review.sendError, t, "send") : null;
  // A send that did not happen is counted as its kind and "cancelled" or "refused", nothing more.
  const sendError = review.sendError;
  const action = request.action;
  useEffect(() => {
    if (sendError) track("signature_result", signatureDetail(action, signatureOutcome(sendError)));
  }, [sendError, action]);

  if (review.signatures.length === total && total > 0) {
    return (
      <VaultReceipt
        request={request}
        prepared={prepared}
        sent={review.sent}
        onLanded={onLanded}
        onVerified={() => {
          track("signature_result", signatureDetail(request.action, "ok"));
          onVerified?.(review.sent.map((entry) => entry.signature));
        }}
      />
    );
  }

  return (
    <View className="gap-3">
      <Card>
        <Eyebrow>{request.action === "deposit" ? S.yourDeposit : S.yourWithdrawal}</Eyebrow>
        {vaultReviewRows(request, prepared, sharesExpected, t).map((row) => (
          <Row key={row.label} label={row.label} value={row.value} />
        ))}
      </Card>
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
            {review.checking ? S.checking : review.guard?.ok ? S.vaultCheckPassed(vaultName) : (guardLine?.line ?? S.checkNotRun)}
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
        <TechnicalDetails simulations={simulations} sizes={review.sizes} guardDetails={guardLine?.details ?? null} />
      </Card>

      {/* The fee relay: what this phone's simulation of the relay's bytes moves, and why a wallet
          app's own sheet may not preview it (lib/wallet/relay-preview.ts). Nothing when unreadable. */}
      {prepared.relayPaid === true && relayPreviewShown(wallet.source, Platform.OS) ? (
        <RelayPreviewBlock preview={review.preview} walletNote={relayWalletNoteShown(wallet.source)} />
      ) : null}

      <ReviewCosts checking={review.checking} networkFee={review.networkFee} accountCost={review.accountCost} relayPaid={prepared.relayPaid === true} />

      {/* A deposit prints the compiled $0. A withdrawal prints its earnings fee with the amount the
          phone's vault check held the transfer instruction to (lib/wallet/vault-phone.ts). */}
      <SignerLine feeBps={PLUNKO_FEE_BPS} feeLine={withdrawFeeLine(prepared, t)} />

      {sendShown ? <ErrorNote line={sendShown.line} detail={sendShown.details} /> : null}

      {wallet.mode === "wallet" && !wallet.connected ? (
        <Button label={S.connect} icon="wallet-outline" loading={wallet.connecting} onPress={() => void wallet.connect()} />
      ) : (
        <Button
          label={S.sign}
          icon="finger-print-outline"
          loading={review.sending}
          disabled={!readiness.canSend}
          onPress={() => {
            void review.send();
          }}
        />
      )}
      {readiness.reason ? <Text className="font-sans text-xs leading-5 text-muted">{readiness.reason}</Text> : null}
      <Button label={S.prepareAgain} variant="ghost" onPress={onReprepare} />
    </View>
  );
}
