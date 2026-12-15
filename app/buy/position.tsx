import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AmountField, parseAmount, Row, useDevicePrices } from "@/components/kobby/buy-ui";
import { Chip } from "@/components/kobby/learn-ui";
import { CoinGeckoLine, TradeReview } from "@/components/kobby/trade-review";
import { BackButton, Button, Card, Disclosure, Eyebrow } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { trpc } from "@/lib/trpc";
import { readLiveActiveBin, rpcAccountData } from "@/lib/wallet/device-reads";
import type { TradeRequest } from "@/lib/wallet/trade-guard";
import { resolveOwner } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { BUY_ACTIONS, BUY_ROUTES, DEFAULT_BIN_STEP, DEFAULT_WIDTH, formatLamports, lessonForShape, rangePrices, RENT_LINE } from "@/shared/buy";
import { formatUsd } from "@/shared/kobby";
import { getLesson } from "@/shared/lessons";
import {
  DEFAULT_TRADE_MAX_USD,
  LIQUIDITY_SHAPES,
  LIQUIDITY_SIDES,
  overCap,
  rangeForSide,
  TRADE_POOLS,
  type LiquidityShape,
  type LiquiditySide,
} from "@/shared/trade";

const ACTION = BUY_ACTIONS[1];
const POOL = TRADE_POOLS.find((pool) => pool.binStep === DEFAULT_BIN_STEP) ?? TRADE_POOLS[0];

const SHAPE_WORDS: Record<LiquidityShape, string> = {
  Spot: "Spot: the same amount in every step of the range.",
  Curve: "Curve: more near the current price, less at the edges.",
  BidAsk: "Bid-Ask: more at the edges, less near the current price.",
};

const SIDE_LABEL: Record<LiquiditySide, string> = { both: "SOL and USDC", usdcOnly: "USDC only", solOnly: "SOL only" };
const SIDE_WORDS: Record<LiquiditySide, string> = {
  both: "Both coins, over a range around the current price.",
  usdcOnly: "USDC only, in a range below the current price. It buys SOL step by step if the price falls.",
  solOnly: "SOL only, in a range above the current price. It sells SOL step by step if the price rises.",
};

const priceText = (value: number) => `$${value.toFixed(2)}`;

export default function OpenPositionScreen() {
  const wallet = useWallet();
  const prices = useDevicePrices();
  const owner = resolveOwner(undefined, wallet.address);
  const [shape, setShape] = useState<LiquidityShape>("BidAsk");
  const [side, setSide] = useState<LiquiditySide>("usdcOnly");
  const [amountText, setAmountText] = useState("");
  const [request, setRequest] = useState<TradeRequest | null>(null);
  const prepare = trpc.kobby.positionOpenPrepare.useMutation();
  // The pool's current step, read on this phone, so the range shows as prices before preparing.
  const live = useQuery({ queryKey: ["live-bin", POOL.address], queryFn: () => readLiveActiveBin(rpcAccountData, POOL.address), staleTime: 15_000, retry: 1 });

  const amountUsd = parseAmount(amountText);
  const amountOk = Number.isFinite(amountUsd) && amountUsd > 0 && !overCap(amountUsd, DEFAULT_TRADE_MAX_USD);
  const preview = live.data !== undefined ? rangePrices(rangeForSide(live.data, side, DEFAULT_WIDTH), POOL.binStep) : null;
  const lesson = getLesson(lessonForShape(shape));

  const reset = () => {
    setRequest(null);
    prepare.reset();
  };

  const ask = () => {
    if (!amountOk) return;
    setRequest({ action: "open", owner, pool: POOL.address, shape, side, width: DEFAULT_WIDTH, amountUsd });
    prepare.mutate({ owner, pool: POOL.address, shape, side, amountUsd, width: DEFAULT_WIDTH });
  };

  const prepared = prepare.data;

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback={BUY_ROUTES.index} />
        <View>
          <Eyebrow>Pool position</Eyebrow>
          <Text className="mt-1 font-display text-[32px] leading-[38px] text-foreground">{ACTION.title}</Text>
        </View>

        <Card>
          <Row label="Pool" value={`${POOL.pair} · bin step ${POOL.binStep}`} />
          <Row label="Width" value={`${DEFAULT_WIDTH} price steps of ${POOL.binStep / 100}% each`} />

          <Text className="mt-4 text-[11px] font-semibold uppercase text-muted">Shape</Text>
          <View className="mt-2 flex-row flex-wrap gap-2">
            {LIQUIDITY_SHAPES.map((candidate) => (
              <Chip
                key={candidate}
                label={candidate === "BidAsk" ? "Bid-Ask" : candidate}
                selected={candidate === shape}
                onPress={() => {
                  setShape(candidate);
                  reset();
                }}
              />
            ))}
          </View>
          <Text className="font-sans mt-2 text-xs leading-5 text-muted">{SHAPE_WORDS[shape]}</Text>

          <Text className="mt-4 text-[11px] font-semibold uppercase text-muted">What goes in</Text>
          <View className="mt-2 flex-row flex-wrap gap-2">
            {LIQUIDITY_SIDES.map((candidate) => (
              <Chip
                key={candidate}
                label={SIDE_LABEL[candidate]}
                selected={candidate === side}
                onPress={() => {
                  setSide(candidate);
                  reset();
                }}
              />
            ))}
          </View>
          <Text className="font-sans mt-2 text-xs leading-5 text-muted">{SIDE_WORDS[side]}</Text>

          {preview ? (
            <Text className="font-sans mt-3 text-[13px] leading-5 text-foreground">
              Range now: {priceText(preview.min)} to {priceText(preview.max)} per SOL.
            </Text>
          ) : live.isError ? (
            <Text className="font-sans mt-3 text-xs leading-5 text-muted">Plunko couldn&apos;t read the pool&apos;s current price on this phone.</Text>
          ) : null}

          <View className="mt-4">
            <AmountField
              label="Amount"
              value={amountText}
              onChange={(text) => {
                setAmountText(text);
                reset();
              }}
              unit="USD"
              hint={`Valued at the market price. At most $${DEFAULT_TRADE_MAX_USD} per transaction.`}
            />
          </View>
          {prices.data ? <CoinGeckoLine updatedAt={prices.data.updatedAt} /> : null}

          <Text className="font-sans mt-3 text-xs leading-5 text-muted">{RENT_LINE}</Text>
          {lesson ? (
            <Button
              label={`Practise first: ${lesson.title}`}
              variant="ghost"
              onPress={() => router.push({ pathname: "/lesson/[id]", params: { id: lesson.id } })}
              style={{ marginTop: 12 }}
            />
          ) : null}
          <Button label="Prepare the position" onPress={ask} loading={prepare.isPending} disabled={!amountOk || prepare.isPending} style={{ marginTop: 12 }} />
        </Card>

        {prepare.error ? <Text className="font-sans text-sm leading-6 text-error">Plunko couldn&apos;t prepare the position: {prepare.error.message}</Text> : null}
        {prepared && !prepared.ok ? <Text className="font-sans text-sm leading-6 text-error">{prepared.reason}</Text> : null}

        {prepared?.ok ? (
          <Card>
            <Eyebrow>What would be opened</Eyebrow>
            {prepared.range ? <Row label="Range" value={`${priceText(prepared.range.minPrice)} to ${priceText(prepared.range.maxPrice)} per SOL`} /> : null}
            <Row label="SOL in" value={prepared.amountX ? formatLamports(BigInt(prepared.amountX)) : "Can't tell"} />
            <Row label="USDC in" value={prepared.amountY ? `${Number(prepared.amountY) / 1e6} USDC` : "Can't tell"} />
            <Row label="Value" value={formatUsd(prepared.valueUsd)} />
            {prepared.rent.map((line) => (
              <Row key={line.label} label={line.label} value={`${formatLamports(BigInt(line.lamports))}${line.refundable ? ", returned when you close" : ""}`} />
            ))}
          </Card>
        ) : null}

        {prepared?.ok && request ? <TradeReview request={request} prepared={prepared} onReprepare={ask} /> : null}

        <Disclosure>{ACTION.howLose} You decide, and your own wallet signs.</Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
