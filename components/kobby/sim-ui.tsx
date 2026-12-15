import { Ionicons } from "@expo/vector-icons";
import { memo } from "react";
import { Text, View } from "react-native";

import { K } from "@/components/kobby/ui";
import {
  BIN_COUNT,
  SIM_DAYS,
  STRATEGY_BY_ID,
  binIndexFor,
  binWeights,
  type SimDay,
  type StrategyId,
} from "@/shared/strategies";

const BAR_AREA = 84;

/** Bars show how much of your money sits at each price step. The marker shows where the price is today. */
export const BinChart = memo(function BinChart({ strategy, price }: { strategy: StrategyId; price: number }) {
  const info = STRATEGY_BY_ID[strategy];
  const weights = binWeights(strategy);
  const max = Math.max(...weights);
  const active = binIndexFor(strategy, price);
  const full = info.halfWidth === null;
  const pctLow = full ? 0 : Math.round((1 - 1 / (1 + info.halfWidth!)) * 100);
  const label = full ? "Covers every price, zero to infinity" : `Price steps from -${pctLow}% to +${Math.round(info.halfWidth! * 100)}%`;
  const bars = full ? 21 : BIN_COUNT;

  return (
    <View accessible accessibilityLabel={`${info.name} shape. ${info.shapeNote}`} style={{ gap: 8 }}>
      <View style={{ height: BAR_AREA + 14, flexDirection: "row", alignItems: "flex-end", gap: 3 }}>
        {Array.from({ length: bars }, (_, i) => {
          const w = full ? 1 / bars : weights[i];
          const h = full ? BAR_AREA * 0.45 : Math.max(6, (w / max) * BAR_AREA);
          const here = !full && i === active;
          return (
            <View key={i} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height: BAR_AREA + 14 }}>
              {here ? <Ionicons name="caret-down" size={12} color={K.watch} /> : <View style={{ height: 12 }} />}
              <View
                style={{
                  width: "100%",
                  height: h,
                  borderRadius: 4,
                  backgroundColor: here ? K.watch : full ? K.accentBright : K.accent,
                  opacity: here ? 1 : full ? 0.9 : 0.78,
                }}
              />
            </View>
          );
        })}
      </View>
      <Text className="font-sans text-xs text-muted">{label}</Text>
    </View>
  );
});

/** The coin's price over 30 days. Blue days are in range, gray days are out of range. */
export const PricePath = memo(function PricePath({ days, upTo, decisionDay }: { days: SimDay[]; upTo: number; decisionDay: number }) {
  const prices = days.map((d) => d.price);
  const lo = Math.min(...prices, 0.95);
  const hi = Math.max(...prices, 1.05);
  const H = 96;
  return (
    <View
      accessible
      accessibilityLabel={`Price over ${SIM_DAYS} days, showing day ${upTo}`}
      style={{ height: H + 4, flexDirection: "row", alignItems: "flex-end", gap: 2 }}
    >
      {days.map((d) => {
        const shown = d.day <= upTo;
        const h = Math.max(6, ((d.price - lo) / (hi - lo)) * H);
        const isDecision = d.day === decisionDay;
        return (
          <View
            key={d.day}
            style={{
              flex: 1,
              height: h,
              borderRadius: 3,
              backgroundColor: !shown ? K.border : d.inRange ? K.accent : K.dim,
              opacity: shown ? 1 : 0.55,
              borderWidth: isDecision ? 1 : 0,
              borderColor: K.watch,
            }}
          />
        );
      })}
    </View>
  );
});

export const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;
export const signedMoney = (n: number) => `${n >= 0 ? "+" : "-"}$${Math.abs(n).toFixed(2)}`;
