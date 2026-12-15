import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AmountField, parseAmount, Row, useDevicePrices } from "@/components/kobby/buy-ui";
import { Chip } from "@/components/kobby/learn-ui";
import { CoinGeckoLine, TradeReview } from "@/components/kobby/trade-review";
import { BackButton, Button, Card, Disclosure, Eyebrow } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { trpc } from "@/lib/trpc";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import type { TradeRequest } from "@/lib/wallet/trade-guard";
import { resolveOwner } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { BUY_ACTIONS, BUY_ROUTES, quoteLines, SWAP_CHOICES, swapAmountCheck, toAtomicAmount, type SwapChoice } from "@/shared/buy";
import { formatUsd } from "@/shared/kobby";
import { DEFAULT_TRADE_MAX_USD, TRADE_TOKENS } from "@/shared/trade";
import { TRUST_COPY, zeroFeeRow } from "@/shared/trust-copy";

const ACTION = BUY_ACTIONS[0];

export default function SwapScreen() {
  const wallet = useWallet();
  const prices = useDevicePrices();
  const [choice, setChoice] = useState<SwapChoice>(SWAP_CHOICES[0]);
  const [amountText, setAmountText] = useState("");
  // The request is fixed at the moment the user asks for a quote; the review checks against it.
  const [request, setRequest] = useState<TradeRequest | null>(null);
  const prepare = trpc.kobby.swapPrepare.useMutation();
  const owner = resolveOwner(undefined, wallet.address);

  const amountUi = parseAmount(amountText);
  const solPrice = prices.data?.usd[TRADE_TOKENS.SOL.mint] ?? null;
  const check = swapAmountCheck({ from: choice.from, amountUi, solPriceUsd: solPrice });
  const showCheck = amountText.trim().length > 0;

  const ask = () => {
    if (!check.ok) return;
    const inAmount = toAtomicAmount(amountUi, TRADE_TOKENS[choice.from].decimals).toString();
    setRequest({ action: "swap", owner, inputMint: TRADE_TOKENS[choice.from].mint, outputMint: TRADE_TOKENS[choice.to].mint, inAmount });
    prepare.mutate({ owner, from: choice.from as "USDC" | "SOL", to: choice.to, amountUi });
  };

  const prepared = prepare.data;
  const lines = prepared?.ok && prepared.quote ? quoteLines(prepared.quote) : null;

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback={BUY_ROUTES.index} />
        <View>
          <Eyebrow>Swap</Eyebrow>
          <Text className="mt-1 font-display text-[32px] leading-[38px] text-foreground">{ACTION.title}</Text>
        </View>

        <Card>
          <Text className="text-[11px] font-semibold uppercase text-muted">What to swap</Text>
          <View className="mt-2 flex-row flex-wrap gap-2">
            {SWAP_CHOICES.map((candidate) => (
              <Chip
                key={candidate.label}
                label={candidate.label}
                selected={candidate.label === choice.label}
                onPress={() => {
                  setChoice(candidate);
                  setRequest(null);
                  prepare.reset();
                }}
              />
            ))}
          </View>
          <View className="mt-4">
            <AmountField
              label="Amount"
              value={amountText}
              onChange={(text) => {
                setAmountText(text);
                setRequest(null);
                prepare.reset();
              }}
              unit={choice.from}
              hint={
                showCheck
                  ? (check.reason ?? `About ${formatUsd(check.valueUsd)}. Plunko moves at most $${DEFAULT_TRADE_MAX_USD} per transaction.`)
                  : `At most $${DEFAULT_TRADE_MAX_USD} per transaction.`
              }
            />
          </View>
          {solPrice !== null ? (
            <>
              <Text className="font-sans mt-3 text-xs leading-5 text-muted">1 SOL is about {formatUsd(solPrice)} right now.</Text>
              <CoinGeckoLine updatedAt={prices.data?.updatedAt} />
            </>
          ) : prices.isError ? (
            <Text className="font-sans mt-3 text-xs leading-5 text-muted">Plunko couldn&apos;t read a market price on this phone. SOL amounts can&apos;t be checked until it can.</Text>
          ) : null}
          <Button
            label="Get a quote"
            onPress={ask}
            loading={prepare.isPending}
            disabled={!check.ok || prepare.isPending}
            style={{ marginTop: 14 }}
          />
        </Card>

        {prepare.error ? <Text className="font-sans text-sm leading-6 text-error">Plunko couldn&apos;t prepare the swap: {prepare.error.message}</Text> : null}
        {prepared && !prepared.ok ? <Text className="font-sans text-sm leading-6 text-error">{prepared.reason}</Text> : null}

        {prepared?.ok && lines ? (
          <Card>
            <Eyebrow>Jupiter&apos;s quote</Eyebrow>
            <Row label="You expect to get" value={lines.expectedOut} />
            <Row label="The least you accept" value={lines.minimumOut} />
            <Row label="Route" value={lines.venues} />
            <Row label="Price impact" value={lines.priceImpact} />
            {zeroFeeRow(PLUNKO_FEE_BPS) ? <Row label={TRUST_COPY.feeLabel} value={TRUST_COPY.zeroFeeValue} /> : null}
            <Text className="font-sans mt-3 text-xs leading-5 text-muted">
              If the price moves so far that you would get less than the least shown, the swap fails and only the network fee is spent.
            </Text>
          </Card>
        ) : null}

        {prepared?.ok && request ? <TradeReview request={request} prepared={prepared} onReprepare={ask} /> : null}

        <Disclosure>{ACTION.howLose} You decide, and your own wallet signs.</Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
