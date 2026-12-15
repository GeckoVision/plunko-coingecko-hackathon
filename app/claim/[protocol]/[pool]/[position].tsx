import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { ScreenContainer } from "@/components/screen-container";
import {
  BackButton,
  Button,
  Card,
  Disclosure,
  EmptyState,
  Eyebrow,
  K,
  SectionTitle,
  TonePill,
  useSourceSheet,
} from "@/components/kobby/ui";
import { SignerLine } from "@/components/kobby/trust";
import { guardClaim, type ClaimGuardResult } from "@/lib/wallet/claim-guard";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import { resolveOwner } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { trpc } from "@/lib/trpc";
import {
  formatAmount,
  formatUsd,
  truncateAddress,
  type Protocol,
} from "@/shared/kobby";
import type { ClaimDestination, ClaimPreparation, ClaimSimulation, FeeAmount } from "@/shared/portfolio";

function isProtocol(value: string | undefined): value is Protocol {
  return value === "DLMM" || value === "DAMM v2";
}

function formatSol(lamports: number | null): string {
  if (lamports === null || !Number.isFinite(lamports)) return "Can't tell";
  return `${(lamports / 1_000_000_000).toLocaleString("en-US", {
    maximumFractionDigits: 6,
  })} SOL`;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "The wallet did not complete the request.";
}

function SimulationRow({ simulation, index }: { simulation: ClaimSimulation | null; index: number }) {
  if (!simulation) {
    return (
      <View className="mt-2 flex-row items-center gap-2">
        <Ionicons name="help-circle-outline" size={15} color={K.secondary} />
        <Text className="font-sans text-[12px] text-muted">
          Transaction {index + 1}: Plunko could not simulate this one.
        </Text>
      </View>
    );
  }
  return (
    <View className="mt-2 flex-row items-center gap-2">
      <Ionicons
        name={simulation.ok ? "checkmark-circle-outline" : "alert-circle-outline"}
        size={15}
        color={simulation.ok ? K.good : K.watch}
      />
      <Text
        className="font-sans flex-1 text-[12px] leading-4"
        style={{ color: simulation.ok ? K.secondary : K.watch }}
      >
        Transaction {index + 1}:{" "}
        {simulation.ok
          ? `simulation passed${simulation.unitsConsumed ? ` · ${simulation.unitsConsumed.toLocaleString()} compute units` : ""}`
          : simulation.error ?? "simulation did not pass"}
      </Text>
    </View>
  );
}

type ReceiveRow = {
  fee: FeeAmount;
  destination: ClaimDestination | null;
  amount: number | null;
  valueUsd: number | null;
  simulated: boolean;
};

/**
 * Prefer what the simulation says lands in each destination account; fall back to the
 * Meteora estimate, labelled as such, when the simulation result can't be read.
 */
function receiveRows(claim: ClaimPreparation): ReceiveRow[] {
  return claim.fees.map((fee) => {
    const destination = claim.destinations.find((candidate) => candidate.mint === fee.mint) ?? null;
    const simulatedAmount = destination?.simulatedAmount ?? null;
    if (simulatedAmount === null) {
      return { fee, destination, amount: fee.amount, valueUsd: fee.valueUsd, simulated: false };
    }
    const price =
      fee.valueUsd !== null && fee.amount !== null && fee.amount > 0 ? fee.valueUsd / fee.amount : null;
    return {
      fee,
      destination,
      amount: simulatedAmount,
      valueUsd: price !== null ? simulatedAmount * price : null,
      simulated: true,
    };
  });
}

type ClaimTxState = "pending" | "confirmed" | "failed";

function useClaimStatuses(signatures: string[]): { state: ClaimTxState; error: string | null }[] {
  const queries = trpc.useQueries((t) =>
    signatures.map((signature) =>
      t.kobby.claimStatus({ signature }, { refetchInterval: 3_000, retry: 2 }),
    ),
  );
  return queries.map((query) => ({
    state: query.data?.state ?? "pending",
    error: query.data?.error ?? null,
  }));
}

function SignatureRow({
  signature,
  index,
  total,
  state,
}: {
  signature: string;
  index: number;
  total: number;
  state: ClaimTxState;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <View className="border-b border-border py-2.5 last:border-b-0">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-semibold text-foreground">
          Transaction {index + 1} of {total}
        </Text>
        <TonePill tone={state === "confirmed" ? "good" : state === "failed" ? "watch" : "info"} compact>
          {state === "confirmed" ? "Confirmed" : state === "failed" ? "Rejected" : "Confirming…"}
        </TonePill>
      </View>
      <Text className="font-sans mt-1 text-[12px] leading-4 text-muted" selectable>
        {signature}
      </Text>
      <View className="mt-2 flex-row gap-2">
        <Button
          label={copied ? "Copied" : "Copy signature"}
          variant="secondary"
          icon="copy-outline"
          onPress={() => {
            void Clipboard.setStringAsync(signature);
            setCopied(true);
          }}
          style={{ flex: 1, minHeight: 40, paddingVertical: 6 }}
        />
        <Button
          label="View on Solscan"
          variant="ghost"
          icon="open-outline"
          onPress={() => {
            void Linking.openURL(`https://solscan.io/tx/${signature}`);
          }}
          style={{ flex: 1, minHeight: 40, paddingVertical: 6 }}
        />
      </View>
    </View>
  );
}

function SignatureList({ signatures, total }: { signatures: string[]; total: number }) {
  const statuses = useClaimStatuses(signatures);
  return (
    <>
      {signatures.map((signature, index) => (
        <SignatureRow
          key={signature}
          signature={signature}
          index={index}
          total={total}
          state={statuses[index]?.state ?? "pending"}
        />
      ))}
    </>
  );
}

function SuccessReceipt({
  signatures,
  claim,
  onDone,
}: {
  signatures: string[];
  claim: ClaimPreparation;
  onDone: () => void;
}) {
  const statuses = useClaimStatuses(signatures);
  const failed = statuses.filter((status) => status.state === "failed");
  const allConfirmed = statuses.length > 0 && statuses.every((status) => status.state === "confirmed");
  const state: ClaimTxState = failed.length > 0 ? "failed" : allConfirmed ? "confirmed" : "pending";
  const total = signatures.length;
  const title =
    state === "confirmed"
      ? "Fees claimed."
      : state === "failed"
        ? failed.length === total
          ? "The claim failed."
          : "Part of the claim failed."
        : "Claim sent.";
  const subtitle =
    state === "confirmed"
      ? `Solana confirmed ${total === 1 ? "the transaction" : `all ${total} transactions`}. The fees are in ${truncateAddress(claim.owner, 5)}.`
      : state === "failed"
        ? `The network rejected ${failed.length} of ${total} transaction${total === 1 ? "" : "s"}${failed[0]?.error ? `: ${failed[0].error}` : "."} Check each one below; go back and prepare the claim again for what is left.`
        : `The wallet approved ${total} transaction${total === 1 ? "" : "s"}. Plunko is waiting for Solana to confirm.`;

  return (
    <ScreenContainer edges={["top", "left", "right", "bottom"]}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 30 }}>
        <View className="items-center">
          <View className="h-20 w-20 items-center justify-center rounded-full bg-accentSoft">
            <Ionicons name="checkmark" size={42} color={K.accent} />
          </View>
          <Text className="mt-5 text-center font-display text-[32px] leading-10 text-foreground">
            {title}
          </Text>
          <View className="mt-3">
            <TonePill
              tone={state === "confirmed" ? "good" : state === "failed" ? "watch" : "info"}
              compact
            >
              {state === "confirmed" ? "Confirmed on Solana" : state === "failed" ? "Rejected" : "Confirming…"}
            </TonePill>
          </View>
          <Text className="font-sans mt-2 max-w-[300px] text-center text-sm leading-6 text-muted">
            {subtitle}
          </Text>
        </View>

        <Card className="mt-6">
          <Eyebrow>What the claim covered</Eyebrow>
          {claim.fees.map((fee, index) => (
            <View
              key={`${fee.mint}-${index}`}
              className="flex-row items-center justify-between border-b border-border py-2.5 last:border-b-0"
            >
              <Text className="text-sm font-semibold text-foreground">{fee.symbol}</Text>
              <View className="items-end">
                <Text className="text-sm font-semibold text-foreground">
                  {formatAmount(fee.amount, 6)}
                </Text>
                <Text className="font-sans text-[12px] text-muted">{formatUsd(fee.valueUsd)}</Text>
              </View>
            </View>
          ))}
          <Text className="font-sans mt-3 text-xs leading-5 text-muted">
            These are the amounts shown before signing. The balance can take a moment to update on
            chain. Plunko will re-read the position when you go back.
          </Text>
        </Card>

        <Card className="mt-3">
          <Eyebrow>Receipt</Eyebrow>
          <SignatureList signatures={signatures} total={total} />
        </Card>

        <Button label="Back to my position" onPress={onDone} style={{ marginTop: 18 }} />
        <Text className="font-sans mt-4 text-center text-[12px] leading-4 text-muted">
          Plunko never held your keys. The signature happened inside your wallet.
        </Text>
      </ScrollView>
    </ScreenContainer>
  );
}

export default function ClaimScreen() {
  const params = useLocalSearchParams<{
    protocol?: string;
    pool?: string;
    position?: string;
    owner?: string;
  }>();
  const wallet = useWallet();
  const utils = trpc.useUtils();
  const { show, sheet } = useSourceSheet();
  const protocol = isProtocol(params.protocol) ? params.protocol : null;
  const pool = typeof params.pool === "string" ? params.pool : "";
  const position = typeof params.position === "string" ? params.position : "";
  // A named owner wins; else the connected wallet; the saved wallet only for read-only browsing.
  const owner = resolveOwner(params.owner, wallet.address);
  const started = useRef(false);
  const [signatures, setSignatures] = useState<string[] | null>(null);
  const [sentSoFar, setSentSoFar] = useState<string[]>([]);
  const [needsReprepare, setNeedsReprepare] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // The guard result is tied to the exact claim it checked; a new preparation has none.
  const [guardFor, setGuardFor] = useState<{ claim: ClaimPreparation; result: ClaimGuardResult } | null>(null);

  const portfolio = trpc.kobby.portfolio.useQuery(
    { wallet: owner },
    { staleTime: 20_000, retry: 1 },
  );
  const positionView = portfolio.data?.positions.find(
    (candidate) => candidate.positionAddress === position,
  );

  const prepare = trpc.kobby.claimPrepare.useMutation();
  const { mutate } = prepare;

  useEffect(() => {
    if (started.current || !protocol || !pool || !position) return;
    started.current = true;
    mutate({ protocol, owner, pool, position });
  }, [mutate, owner, pool, position, protocol]);

  const claim = prepare.data;
  const groups = claim?.groups ?? [];

  const guard = claim && guardFor?.claim === claim ? guardFor.result : null;

  useEffect(() => {
    if (!claim?.canClaim || !protocol) return;
    let live = true;
    void guardClaim({
      protocol,
      owner,
      pool,
      position,
      groups: claim.groups.map((group) => group.instructions),
    }).then((result) => {
      if (live) setGuardFor({ claim, result });
    });
    return () => {
      live = false;
    };
  }, [claim, owner, pool, position, protocol]);
  const simulations = groups.map((group) => group.simulation);
  const allSimulatedOk =
    groups.length > 0 && simulations.every((simulation) => simulation?.ok === true);
  const simulationError = simulations.find((simulation) => simulation && !simulation.ok)?.error;
  const totalFeeLamports =
    simulations.length > 0 &&
    simulations.every((simulation) => simulation?.feeLamports !== null && simulation !== null)
      ? simulations.reduce((sum, simulation) => sum + (simulation?.feeLamports ?? 0), 0)
      : null;
  const solPrice = portfolio.data?.solPriceUsd ?? null;
  const networkFeeUsd =
    totalFeeLamports !== null && solPrice !== null
      ? (totalFeeLamports / 1_000_000_000) * solPrice
      : null;
  const rows = claim ? receiveRows(claim) : [];
  const feesUsd = claim
    ? rows.reduce<number | null>(
        (sum, row) => (sum === null || row.valueUsd === null ? null : sum + row.valueUsd),
        0,
      )
    : null;
  const allSimulatedAmounts =
    rows.filter((row) => (row.fee.amount ?? 0) > 0).every((row) => row.simulated) &&
    rows.some((row) => row.simulated);
  const networkCostWarning =
    networkFeeUsd !== null && feesUsd !== null && networkFeeUsd > feesUsd;

  const walletMatches = wallet.address === owner;
  const canSend =
    Boolean(claim?.canClaim) &&
    allSimulatedOk &&
    guard?.ok === true &&
    !needsReprepare &&
    wallet.mode === "wallet" &&
    walletMatches &&
    !sending;

  const reprepare = () => {
    if (!protocol) return;
    setSentSoFar([]);
    setNeedsReprepare(false);
    setLocalError(null);
    prepare.mutate({ protocol, owner, pool, position });
  };

  const handlePrimary = async () => {
    if (!claim || !protocol) return;
    if (!wallet.connected) {
      await wallet.connect();
      return;
    }
    if (!walletMatches || !wallet.address || needsReprepare) return;
    setLocalError(null);
    // Check again at the moment of signing, against the connected wallet, so nothing
    // stale or swapped in since the review screen rendered reaches the wallet.
    const check = await guardClaim({
      protocol,
      owner: wallet.address,
      pool,
      position,
      groups: claim.groups.map((group) => group.instructions),
    });
    if (!check.ok) {
      setGuardFor({ claim, result: check });
      return;
    }
    setSending(true);
    const sent: string[] = [];
    const signer = wallet.address;
    try {
      // The wallet's one signing path: it compiles each transaction on this phone and runs the
      // claim guard on the DECOMPILED message, the bytes the wallet will sign, before it opens.
      await wallet.signAndSendWithTables(
        claim.groups.map((group) => ({ instructions: group.instructions, addressLookupTableAddresses: [] })),
        {
          check: (compiled) => guardClaim({ protocol, owner: signer, pool, position, groups: compiled.groups }),
          onSent: (transaction) => {
            sent.push(transaction.signature);
            setSentSoFar([...sent]);
          },
        },
      );
      setSignatures(sent);
    } catch (error) {
      setLocalError(errorText(error));
      // Some groups went through: the prepared claim no longer matches the chain.
      if (sent.length > 0) setNeedsReprepare(true);
    } finally {
      setSending(false);
      if (sent.length > 0) await utils.kobby.portfolio.invalidate({ wallet: owner });
    }
  };

  if (signatures && claim) {
    return (
      <SuccessReceipt
        signatures={signatures}
        claim={claim}
        onDone={() => router.back()}
      />
    );
  }

  if (!protocol || !pool || !position) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title="This claim link is incomplete"
              body="Open the position from your Pools tab and use the claim button there."
              icon="link-outline"
            />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  const header = (
    <View>
      <View className="flex-row items-center justify-between">
        <BackButton />
        <TonePill tone="good" compact>
          {protocol}
        </TonePill>
      </View>
      <Eyebrow>Claim review</Eyebrow>
      <Text className="mt-1 text-[11px] font-semibold uppercase text-primary">
        {positionView?.poolName ?? "Your Meteora position"}
      </Text>
      <Text className="mt-2 font-display text-[34px] leading-[40px] text-foreground">
        Take the fees{`\n`}out of the pool.
      </Text>
      <Text className="font-sans mt-2 text-sm leading-6 text-muted">
        This only moves the fees you already earned. Your deposited liquidity stays where it is.
      </Text>
    </View>
  );

  if (prepare.isPending || (prepare.isIdle && !claim)) {
    return (
      <ScreenContainer edges={["top", "left", "right", "bottom"]}>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-10 items-center">
            <View className="h-16 w-16 items-center justify-center rounded-full bg-accentSoft">
              <Ionicons name="hourglass-outline" size={28} color={K.accent} />
            </View>
            <Text className="mt-4 font-display text-2xl text-foreground">Getting the exact fees</Text>
            <Text className="font-sans mt-2 max-w-[290px] text-center text-sm leading-6 text-muted">
              Plunko is building the unsigned claim and asking Solana to simulate it. Nothing is being
              signed.
            </Text>
          </View>
          <Card className="mt-8">
            <View className="h-3 w-24 rounded-full bg-background" />
            <View className="mt-4 h-12 rounded-2xl bg-background" />
            <View className="mt-3 h-12 rounded-2xl bg-background" />
          </Card>
        </View>
      </ScreenContainer>
    );
  }

  if (prepare.isError) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title="We couldn't prepare this claim"
              body={prepare.error.message || "The server didn't return a claim. Nothing was signed."}
              icon="cloud-offline-outline"
            />
            <Button
              label="Try again"
              onPress={() => prepare.mutate({ protocol, owner, pool, position })}
              loading={prepare.isPending}
              style={{ marginTop: 16 }}
            />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  if (!claim) return null;

  if (!claim.canClaim) {
    return (
      <ScreenContainer>
        <View className="flex-1 px-5 pt-4">
          <BackButton />
          <View className="mt-8">
            <EmptyState
              title="There is nothing Plunko can claim here"
              body={claim.reason ?? "Plunko couldn't build a claim for this position. Nothing was signed."}
              icon="shield-outline"
            />
            <View className="mt-4">
              <Disclosure>
                This is a real answer, not a failed loading screen. Plunko stops instead of guessing
                when the position has no claimable fees or the wallet doesn&apos;t match.
              </Disclosure>
            </View>
            <Button label="Back to position" onPress={() => router.back()} style={{ marginTop: 16 }} />
          </View>
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer edges={["top", "left", "right", "bottom"]}>
      <View className="flex-1">
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
        >
          {header}

          <Card className="mt-5 bg-surface2">
            <Eyebrow>You will receive</Eyebrow>
            <Text className="mt-1 font-display text-[38px] leading-[44px] text-foreground">
              {formatUsd(feesUsd)}
            </Text>
            <Text className="font-sans mt-1 text-xs text-muted">
              {allSimulatedAmounts
                ? "Simulated by Solana, before the network fee"
                : "Partly an estimate from Meteora, before the network fee"}
            </Text>
            <View className="mt-3">
              {rows.map((row, index) => (
                <View
                  key={`${row.fee.mint}-${index}`}
                  className="flex-row items-center justify-between border-t border-border py-2.5"
                >
                  <View>
                    <Text className="text-sm font-semibold text-foreground">{row.fee.symbol}</Text>
                    <Text className="font-sans text-[12px] text-muted">
                      {row.simulated ? "simulated" : "estimate"}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-sm font-semibold text-foreground">
                      {formatAmount(row.amount, 6)}
                    </Text>
                    <Text className="font-sans text-[12px] text-muted">{formatUsd(row.valueUsd)}</Text>
                  </View>
                </View>
              ))}
            </View>
            <Text className="font-sans mt-2 text-[12px] leading-4 text-muted">
              Your wallet signs a fresh copy of these instructions, so amounts can move slightly
              before it lands.
            </Text>
          </Card>

          <View className="mt-3">
            <Card>
              <View className="flex-row items-center justify-between">
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-foreground">Goes to your wallet</Text>
                  <Text className="font-sans mt-1 text-xs text-muted">{truncateAddress(owner, 6)}</Text>
                </View>
                <Ionicons name="wallet-outline" size={22} color={K.accent} />
              </View>
              {claim.destinations.length > 0 ? (
                <View className="mt-3 border-t border-border pt-2">
                  {claim.destinations.map((destination) => (
                    <View
                      key={`${destination.mint}-${destination.tokenAccount ?? "new"}`}
                      className="flex-row items-center justify-between py-1.5"
                    >
                      <Text className="text-xs font-semibold text-foreground">
                        {destination.symbol} token account
                      </Text>
                      <Text className="font-sans ml-3 flex-1 text-right text-[12px] text-muted" selectable>
                        {destination.tokenAccount
                          ? destination.exists === false
                            ? `${truncateAddress(destination.tokenAccount, 5)} · new: your wallet creates it (small refundable rent)`
                            : truncateAddress(destination.tokenAccount, 5)
                          : "Couldn't read account"}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
              <View className="mt-3 h-px bg-border" />
              <View className="mt-3 flex-row items-center justify-between">
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-foreground">Network fee</Text>
                  <Text className="font-sans mt-1 text-xs leading-5 text-muted">
                    {totalFeeLamports === null
                      ? "Simulation didn't return a fee."
                      : `${formatSol(totalFeeLamports)}${networkFeeUsd !== null ? ` · about ${formatUsd(networkFeeUsd)}` : ""}`}
                  </Text>
                </View>
                <TonePill tone={totalFeeLamports === null ? "unknown" : "info"} compact>
                  {totalFeeLamports === null ? "Can't tell" : "Simulated"}
                </TonePill>
              </View>
              <View className="mt-3 h-px bg-border" />
              <Text className="font-sans mt-2 text-[12px] leading-4 text-muted">
                If your wallet needs a new token account, it may also set aside a small refundable
                deposit. Your wallet shows that before you approve.
              </Text>
              <View className="mt-3">
                <Text className="text-sm font-semibold text-foreground">
                  {groups.length} wallet approval{groups.length === 1 ? "" : "s"}
                </Text>
                {groups.map((group, index) => (
                  <SimulationRow
                    key={`group-${index}`}
                    simulation={group.simulation}
                    index={index}
                  />
                ))}
              </View>
              {guard ? (
                <View className="mt-3 border-t border-border pt-2">
                  <Text className="text-xs font-semibold text-foreground">Programs this claim calls</Text>
                  {guard.programs.map((program) => (
                    <View key={program.programId} className="flex-row items-center justify-between py-1">
                      <Text className="font-sans text-xs text-foreground">{program.name}</Text>
                      <Text className="font-sans ml-3 text-[12px] text-muted" selectable>
                        {truncateAddress(program.programId, 5)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {claim.claimWarnings.length > 0 ? (
                <View className="mt-3 rounded-xl border border-accentLine bg-accentSoft p-3">
                  {claim.claimWarnings.map((warning) => (
                    <Text key={warning} className="text-[12px] leading-5 text-warning">
                      {warning}
                    </Text>
                  ))}
                </View>
              ) : null}
            </Card>
          </View>

          {guard && !guard.ok ? (
            <View className="mt-3 rounded-2xl border border-accentLine bg-accentSoft p-4">
              <Text className="text-xs font-semibold text-warning">
                Plunko won&apos;t ask your wallet to sign this.
              </Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-warning">{guard.reason}</Text>
            </View>
          ) : null}

          {sentSoFar.length > 0 && needsReprepare ? (
            <View className="mt-3 rounded-2xl border border-accentLine bg-accentSoft p-4">
              <Text className="text-xs font-semibold text-warning">
                {sentSoFar.length} of {groups.length} transactions went to the network.
              </Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-warning">
                The rest were not sent. The prepared claim no longer matches the chain, so prepare it
                again before you retry.
              </Text>
              <View className="mt-2">
                <SignatureList signatures={sentSoFar} total={groups.length} />
              </View>
            </View>
          ) : null}

          {!allSimulatedOk ? (
            <View className="mt-3 rounded-2xl border border-accentLine bg-accentSoft p-4">
              <Text className="text-xs font-semibold text-warning">
                Plunko won&apos;t ask your wallet to sign this.
              </Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-warning">
                {simulationError ??
                  "At least one transaction could not be simulated. Try again later or check the position in your wallet."}
              </Text>
            </View>
          ) : null}

          {networkCostWarning ? (
            <View className="mt-3 rounded-2xl border border-accentLine bg-accentSoft p-4">
              <Text className="text-xs font-semibold text-warning">
                This claim may cost more than it pays.
              </Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-warning">
                The simulated network fee is above the fees waiting. You can wait for fees to build up
                instead of claiming now.
              </Text>
            </View>
          ) : null}

          {wallet.mode === "preview" ? (
            <View className="mt-3 rounded-2xl border border-border bg-surface2 p-4">
              <Text className="text-xs font-semibold text-foreground">Read-only on web</Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-muted">
                You can inspect everything here, but claiming needs the Seeker wallet app on Android.
                Plunko will not pretend to sign in the browser.
              </Text>
            </View>
          ) : null}

          {localError ? (
            <View className="mt-3 rounded-2xl border border-accentLine bg-accentSoft p-4">
              <Text className="text-xs font-semibold text-warning">The wallet didn&apos;t finish</Text>
              <Text className="font-sans mt-1 text-xs leading-5 text-warning">{localError}</Text>
            </View>
          ) : null}

          <View className="mt-5">
            <SectionTitle
              kicker="What happens next"
              title={groups.length > 1 ? `${groups.length} approvals, one at a time` : "One tap, one approval"}
            />
            <View className="gap-2">
              {[
                "Your wallet opens and shows the transaction.",
                "You approve it. Plunko never sees your keys.",
                "The fees move to your wallet; your liquidity stays put.",
              ].map((line, index) => (
                <View key={line} className="flex-row items-start gap-3 rounded-2xl bg-surface p-3.5">
                  <View className="h-6 w-6 items-center justify-center rounded-full bg-accentSoft">
                    <Text className="text-[12px] font-bold text-primary">{index + 1}</Text>
                  </View>
                  <Text className="font-sans flex-1 text-sm leading-5 text-muted">{line}</Text>
                </View>
              ))}
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="See where the claim numbers come from"
            onPress={() =>
              show([
                {
                  label: claim.source ?? "Meteora claim preparation",
                  fetchedAt: claim.preparedAt,
                  status: "server simulation",
                },
              ])
            }
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, marginTop: 14 })}
          >
            <Text className="text-center text-[12px] font-semibold text-primary">
              Sources and preparation time
            </Text>
          </Pressable>
          <Text className="font-sans mt-2 text-center text-[12px] leading-4 text-muted">
            Prepared {new Date(claim.preparedAt).toLocaleTimeString("en-US")} · simulated before
            signing. Values can change before your wallet submits.
          </Text>
        </ScrollView>

        <View className="border-t border-border bg-background px-5 pb-2 pt-3">
          <View className="mb-3">
            <SignerLine feeBps={PLUNKO_FEE_BPS} />
          </View>
          {wallet.mode === "wallet" && !wallet.connected ? (
            <Button
              label="Connect Seeker wallet"
              icon="wallet-outline"
              loading={wallet.connecting}
              onPress={() => void wallet.connect()}
            />
          ) : wallet.mode === "wallet" && !walletMatches ? (
            <>
              <Button label="Wrong wallet connected" disabled onPress={() => {}} />
              <Text className="font-sans mt-2 text-center text-[12px] leading-4 text-muted">
                Connect {truncateAddress(owner, 5)} to claim this position.
              </Text>
            </>
          ) : needsReprepare ? (
            <>
              <Button
                label="Prepare the claim again"
                icon="refresh-outline"
                loading={prepare.isPending}
                onPress={reprepare}
              />
              <Text className="font-sans mt-2 text-center text-[12px] leading-4 text-muted">
                Plunko rebuilds the claim for what is still waiting before asking you to sign again.
              </Text>
            </>
          ) : (
            <>
              <Button
                label={
                  wallet.mode === "preview"
                    ? "Read-only on web"
                    : `Claim ${formatUsd(feesUsd)}`
                }
                icon={wallet.mode === "preview" ? "eye-outline" : "download-outline"}
                disabled={!canSend}
                loading={sending}
                onPress={() => {
                  void handlePrimary();
                }}
              />
              <Text className="font-sans mt-2 text-center text-[12px] leading-4 text-muted">
                {wallet.mode === "preview"
                  ? "To sign, open Plunko inside your wallet app's browser (Phantom or Solflare), or use the Android app."
                  : !allSimulatedOk
                    ? "Fix the simulation issue first."
                    : guard === null
                      ? "Plunko is checking the transaction before your wallet sees it."
                      : !guard.ok
                        ? "Plunko blocked this transaction."
                        : groups.length > 1
                          ? `Your wallet will ask you to approve ${groups.length} transactions, one at a time.`
                          : "Your wallet will ask you to approve the transaction."}
              </Text>
            </>
          )}
        </View>
      </View>
      {sheet}
    </ScreenContainer>
  );
}
