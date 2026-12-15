import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { CoinGeckoAttribution } from "@/components/kobby/trust";
import { Button, K } from "@/components/kobby/ui";
import { trpc } from "@/lib/trpc";
import { readWalletFunds, rpcFunds } from "@/lib/wallet/device-reads";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { useT } from "@/lib/i18n/use-copy";
import { formatAmount } from "@/shared/i18n/format";
import { MONEY_ROUTES, moneySummary, perDayLine, todayPerDayLine } from "@/shared/money";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";
import type { CountryId } from "@/shared/country";

type ActionId = "add" | "receive" | "pay" | "send" | "pot";
type Action = { id: ActionId; label: string; icon: keyof typeof Ionicons.glyphMap; href: string };

const ACTIONS: readonly Omit<Action, "label">[] = [
  { id: "add", icon: "add", href: MONEY_ROUTES.add },
  { id: "receive", icon: "qr-code-outline", href: MONEY_ROUTES.receive },
  { id: "pay", icon: "scan-outline", href: MONEY_ROUTES.pay },
  { id: "send", icon: "arrow-up", href: MONEY_ROUTES.send },
  { id: "pot", icon: "people-outline", href: MONEY_ROUTES.pot },
];

function ActionButton({ action }: { action: Action }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      onPress={() => router.push(action.href as Href)}
      style={{ flex: 1, alignItems: "center", gap: 6, minHeight: 64 }}
    >
      <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: K.accent }}>
        <Ionicons name={action.icon} size={22} color={K.onAccent} />
      </View>
      <Text className="font-sans text-[13px] font-semibold text-foreground">{action.label}</Text>
    </Pressable>
  );
}

/**
 * The top of the Goal tab: what this wallet holds (USDC plus Plunko's vaults), the same in reais at
 * CoinGecko's USDC price, what the last-90-days rate adds in a day (today's rate only as a muted
 * second line), and the four things people look for:
 * Add, Receive, Send, Pot. The same query keys as Track, so the screens share one read.
 */
/** The reais line is for Brazil only (or before a country is picked); other savers see dollars alone. */
export function showsReaisLine(country: CountryId | null): boolean {
  return country === null || country === "BR";
}

export function MoneyHeader({ country }: { country: CountryId | null }) {
  const t = useT();
  const HEADER = t.copy.home.header;
  const wallet = useWallet();
  const owner = wallet.connected ? wallet.address : null;
  const funds = useQuery({ queryKey: ["track-funds", owner], queryFn: () => readWalletFunds(rpcFunds, owner as string), enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const steady = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "steady" }, { enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const higher = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "higher" }, { enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const price = trpc.kobby.usdcPrice.useQuery(undefined, { staleTime: 60_000, retry: 1 });

  const summary = moneySummary({
    usdc: funds.data ? Number(funds.data.usdcAtomic) / 1e6 : null,
    steady: steady.data?.ok ? steady.data.valueUsd : steady.data ? null : 0,
    higher: higher.data?.ok ? higher.data.valueUsd : higher.data ? null : 0,
    rates: rates.data,
    brlPerUsdc: price.data?.ok ? price.data.brl : null,
  });
  const reading = Boolean(owner) && (funds.isPending || steady.isPending || higher.isPending);
  const perDay = perDayLine(summary.perDayUsd, t);
  const todayPerDay = todayPerDayLine(summary.todayPerDayUsd, t);

  return (
    <View className="gap-4 rounded-xl border p-5" style={{ borderColor: K.border, backgroundColor: K.surface }}>
      {owner ? (
        <View accessibilityLiveRegion="polite">
          <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
            {HEADER.inWallet}
          </Text>
          <Text className="mt-1 font-display text-[36px] leading-[42px] text-foreground">{reading ? "…" : formatAmount(summary.totalUsd, "USD", t.locale)}</Text>
          {summary.totalBrl !== null && !reading && showsReaisLine(country) ? (
            <>
              <Text className="font-sans text-[13px] text-muted">{HEADER.atUsdcPrice(formatAmount(summary.totalBrl, "BRL", t.locale))}</Text>
              <CoinGeckoAttribution />
            </>
          ) : null}
          {perDay && !reading ? <Text className="font-sans mt-1 text-[13px]" style={{ color: K.good }}>{perDay}</Text> : null}
          {perDay && todayPerDay && !reading ? <Text className="font-sans text-[12px] text-muted">{todayPerDay}</Text> : null}
          {!summary.complete && !reading ? <Text className="font-sans mt-1 text-xs" style={{ color: K.watch }}>{HEADER.partUnread}</Text> : null}
        </View>
      ) : (
        <View className="gap-2">
          <Text className="font-sans text-[15px] leading-6 text-foreground">{HEADER.connectBody}</Text>
          <Button label={HEADER.connect} icon="wallet-outline" variant="secondary" loading={wallet.connecting} onPress={() => void wallet.connect()} />
        </View>
      )}
      <View className="flex-row">
        {ACTIONS.map((action) => (
          <ActionButton key={action.id} action={{ ...action, label: HEADER.actions[action.id] }} />
        ))}
      </View>
    </View>
  );
}
