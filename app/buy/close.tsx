import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Row } from "@/components/kobby/buy-ui";
import { TradeReview } from "@/components/kobby/trade-review";
import { BackButton, Button, Card, Disclosure, EmptyState, Eyebrow } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { usePortfolio } from "@/lib/data/use-portfolio";
import { trpc } from "@/lib/trpc";
import type { TradeRequest } from "@/lib/wallet/trade-guard";
import { resolveOwner } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { BUY_ACTIONS, BUY_ROUTES, closablePositions, closeHref, formatLamports } from "@/shared/buy";
import { formatUsd, truncateAddress } from "@/shared/kobby";

const ACTION = BUY_ACTIONS[2];

function Picker({ owner }: { owner: string }) {
  const portfolio = usePortfolio(owner, true);
  const positions = closablePositions(portfolio.data?.positions ?? []);
  if (portfolio.status === "loading") return <Text className="font-sans text-sm text-muted">Reading your positions…</Text>;
  if (positions.length === 0) {
    return <EmptyState title="Nothing to close here" body="Plunko closes positions in the SOL/USDC pools it lists. None were found in this wallet." />;
  }
  return (
    <>
      {positions.map((position) => (
        <Card key={position.positionAddress}>
          <Text className="font-display text-[20px] text-foreground">{position.poolName}</Text>
          <Text className="font-sans mt-1 text-xs text-muted">Position {truncateAddress(position.positionAddress, 5)}</Text>
          <Row label="Value now" value={formatUsd(position.valueUsd)} />
          <Button label="Close this position" variant="secondary" onPress={() => router.push(closeHref(position.poolAddress, position.positionAddress))} style={{ marginTop: 12 }} />
        </Card>
      ))}
    </>
  );
}

export default function ClosePositionScreen() {
  const params = useLocalSearchParams<{ pool?: string; position?: string }>();
  const wallet = useWallet();
  const owner = resolveOwner(undefined, wallet.address);
  const pool = typeof params.pool === "string" ? params.pool : "";
  const position = typeof params.position === "string" ? params.position : "";
  const prepare = trpc.kobby.positionClosePrepare.useMutation();
  const { mutate } = prepare;
  const [request, setRequest] = useState<TradeRequest | null>(null);
  const started = useRef(false);

  const ask = () => {
    if (!pool || !position) return;
    setRequest({ action: "close", owner, pool, position });
    mutate({ owner, pool, position });
  };

  useEffect(() => {
    if (started.current || !pool || !position) return;
    started.current = true;
    setRequest({ action: "close", owner, pool, position });
    mutate({ owner, pool, position });
  }, [mutate, owner, pool, position]);

  const prepared = prepare.data;

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback={BUY_ROUTES.index} />
        <View>
          <Eyebrow>Close</Eyebrow>
          <Text className="mt-1 font-display text-[32px] leading-[38px] text-foreground">{ACTION.title}</Text>
        </View>

        {!pool || !position ? (
          <Picker owner={owner} />
        ) : (
          <>
            <Card>
              <Row label="Position" value={truncateAddress(position, 5)} />
              <Row label="Pool" value={truncateAddress(pool, 5)} />
              {prepared?.ok
                ? prepared.rent.map((line) => <Row key={line.label} label={line.label} value={formatLamports(BigInt(line.lamports))} />)
                : null}
              <Text className="font-sans mt-3 text-xs leading-5 text-muted">
                Closing takes out everything the position holds, claims its fees and returns the rent to your wallet. There is no limit on closing.
              </Text>
            </Card>
            {prepare.isPending ? <Text className="font-sans text-sm text-muted">Preparing the close…</Text> : null}
            {prepare.error ? <Text className="font-sans text-sm leading-6 text-error">Plunko couldn&apos;t prepare the close: {prepare.error.message}</Text> : null}
            {prepared && !prepared.ok ? <Text className="font-sans text-sm leading-6 text-error">{prepared.reason}</Text> : null}
            {prepared?.ok && request ? <TradeReview request={request} prepared={prepared} onReprepare={ask} /> : null}
          </>
        )}

        <Disclosure>{ACTION.howLose} You decide, and your own wallet signs.</Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
