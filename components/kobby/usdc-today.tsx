// "USDC today: $0.9998" on the Baskets tab and each basket page: is my dollar still a dollar.
// CoinGecko's price, read on the server (kobby.usdcPrice), credited with CoinGecko's logo in the
// same block. A saver in Brazil also sees USDC in reais (CoinGecko) next to the official rate
// (PTAX, kobby.ptaxRate), each credited to its own source. A failed read hides the line.
import { useMemo } from "react";
import { Text, View } from "react-native";

import { CoinGeckoAttribution, DataCredits } from "@/components/kobby/trust";
import { readRegionHints } from "@/lib/device-region";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { Term } from "@/components/kobby/term";
import { ptaxLine, showUsdcInReais, usdcInReaisLine, usdcPegLine, usdcReadLine, usdcTodayLine } from "@/shared/usdc-today";

export function UsdcToday() {
  const { state } = useKobby();
  const t = useT();
  const reais = useMemo(() => showUsdcInReais(state.currency, readRegionHints()), [state.currency]);
  const price = trpc.kobby.usdcPrice.useQuery(undefined, { staleTime: 60_000, retry: 1 });
  const ptax = trpc.kobby.ptaxRate.useQuery(undefined, { staleTime: 60 * 60_000, retry: 1, enabled: reais });
  const usdc = price.data?.ok ? price.data : null;
  const official = reais && ptax.data?.ok ? ptax.data : null;
  if (!usdc) return null;
  return (
    <View className="gap-2 rounded-xl border border-border bg-surface p-4">
      <View accessibilityRole="summary">
        <Term id="usdc" className="font-sans text-[13px] leading-5 text-muted">{t.copy.home.usdcToday.plainLabel}</Term>
        <Text className="text-[16px] font-semibold text-foreground">{usdcTodayLine(usdc.usd, t)}</Text>
        <Text className="font-sans text-[13px] leading-5 text-foreground">{usdcPegLine(usdc.usd, t)}</Text>
        {reais && usdc.brl !== null ? (
          <Text className="font-sans mt-1 text-[13px] leading-5 text-foreground">{usdcInReaisLine(usdc.brl, t)}.</Text>
        ) : null}
      </View>
      <CoinGeckoAttribution detail={usdcReadLine(usdc.readAt, usdc.stale, t)} />
      {official ? (
        <View className="border-t border-border pt-2">
          <Text className="font-sans text-[13px] leading-5 text-foreground">{ptaxLine(official.brl, official.day, t)}.</Text>
          <DataCredits sources={["bcb"]} />
        </View>
      ) : null}
    </View>
  );
}
