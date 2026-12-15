import { useQuery } from "@tanstack/react-query";
import { Text, TextInput, View } from "react-native";

import { K } from "@/components/kobby/ui";
import { getApiBaseUrl } from "@/constants/api";
import { FONT } from "@/lib/font-names";
import { useT } from "@/lib/i18n/use-copy";
import { readDevicePrices, type DevicePrices } from "@/lib/wallet/device-reads";

/** CoinGecko's price, read through Plunko's /api/sign-price (direct when Plunko is down); also what the guard uses. */
export function useDevicePrices() {
  return useQuery<DevicePrices>({
    queryKey: ["device-prices"],
    queryFn: () => readDevicePrices(globalThis.fetch as never, Date.now(), getApiBaseUrl()),
    staleTime: 60_000,
    retry: 1,
  });
}

/** "12.5" -> 12.5; anything that isn't a plain positive decimal -> NaN. */
export function parseAmount(text: string): number {
  const cleaned = text.replace(",", ".").trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
}

export function AmountField({
  label,
  value,
  onChange,
  unit,
  hint,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  unit: string;
  hint?: string | null;
}) {
  const S = useT().copy.review.screen;
  return (
    <View className="gap-2">
      <Text className="text-[11px] font-semibold uppercase text-muted">{label}</Text>
      <View className="flex-row items-center gap-2">
        <TextInput
          value={value}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          inputMode="decimal"
          placeholder="0"
          placeholderTextColor={K.secondary}
          accessibilityLabel={S.amountIn(label, unit)}
          style={{
            flex: 1,
            minHeight: 48,
            borderWidth: 1,
            borderColor: K.border,
            borderRadius: 8,
            paddingHorizontal: 14,
            color: K.text,
            backgroundColor: K.surface,
            fontFamily: FONT.textSemibold,
            fontSize: 18,
          }}
        />
        <Text className="text-sm font-semibold text-foreground">{unit}</Text>
      </View>
      {hint ? <Text className="font-sans text-xs leading-5 text-muted">{hint}</Text> : null}
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-start justify-between gap-3 border-b border-border py-2.5 last:border-b-0">
      <Text className="font-sans text-[13px] text-muted">{label}</Text>
      <Text className="flex-1 text-right text-[13px] font-semibold text-foreground">{value}</Text>
    </View>
  );
}
