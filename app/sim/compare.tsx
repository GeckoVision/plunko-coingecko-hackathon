import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Chip, DemoPill, KobbyBubble } from "@/components/kobby/learn-ui";
import { money, signedMoney } from "@/components/kobby/sim-ui";
import { AdvancedDisclosure, HistoryAttribution } from "@/components/kobby/trust";
import { BackButton, Button, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import {
  DAMM_FEE_MODES,
  FEATURE_TABLE,
  SCENARIOS,
  SCENARIO_BY_ID,
  SIM_AMOUNTS,
  SIM_DAYS,
  SIM_DISCLAIMER,
  compareAll,
  rangeFact,
  type ScenarioId,
  type SimAmount,
} from "@/shared/strategies";

export default function CompareScreen() {
  const params = useLocalSearchParams<{ scenario?: string }>();
  const initial = SCENARIOS.find((s) => s.id === params.scenario)?.id ?? "calm";
  const [scenario, setScenario] = useState<ScenarioId>(initial);
  const [amount, setAmount] = useState<SimAmount>(100);

  const rows = useMemo(() => compareAll(scenario, amount), [scenario, amount]);
  const info = SCENARIO_BY_ID[scenario];

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 18 }}>
        <View className="flex-row items-center justify-between">
          <BackButton />
          <DemoPill />
        </View>

        <View style={{ gap: 4 }}>
          <Eyebrow>Side by side</Eyebrow>
          <Text className="font-display text-[34px] leading-[40px] text-foreground">How each shape did in this run</Text>
        </View>

        <View style={{ gap: 10 }}>
          <View className="flex-row flex-wrap gap-2">
            {SCENARIOS.map((s) => (
              <Chip key={s.id} label={s.label} selected={scenario === s.id} onPress={() => setScenario(s.id)} />
            ))}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {SIM_AMOUNTS.map((a) => (
              <Chip key={a} label={`$${a}`} selected={amount === a} onPress={() => setAmount(a)} />
            ))}
          </View>
        </View>

        <KobbyBubble
          text={`${info.headline}. ${info.market} Here is what each shape did in that real month, in menu order. The next month can differ. Tap any row to run it yourself.`}
        />
        <HistoryAttribution windowId={scenario} />

        <View style={{ gap: 10 }}>
          {rows.map(({ strategy, result, whatHappened }) => (
            <Pressable
              key={strategy.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${strategy.name} simulation`}
              onPress={() => router.push(`/sim/${strategy.id}`)}
              style={{
                backgroundColor: K.surface,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: K.border,
                padding: 16,
                gap: 10,
              }}
            >
              <View className="flex-row items-center justify-between">
                <View style={{ flex: 1 }}>
                  <Text className="font-sans text-[11px] uppercase text-muted">{strategy.family}</Text>
                  <Text className="text-lg font-semibold text-foreground">{strategy.name}</Text>
                </View>
              </View>
              <View className="flex-row justify-between">
                <Cell label="Ends with" value={money(result.finalValue)} />
                <Cell label="Tips" value={money(result.fees)} />
                <Cell label="vs holding" value={signedMoney(result.vsHold)} />
                <Cell label="In range" value={`${result.inRangeDays}/${SIM_DAYS}`} />
              </View>
              <Text className="font-sans text-sm leading-5 text-muted">{whatHappened}</Text>
              <Text className="font-sans text-xs text-muted">{rangeFact(result)}</Text>
              <Text className="font-sans text-xs text-muted">
                Effort: {strategy.effort}. Risk: {strategy.risk}.
              </Text>
            </Pressable>
          ))}
        </View>

        <AdvancedDisclosure title="Advanced: DLMM vs DAMM v2">
          {FEATURE_TABLE.map((r) => (
            <View key={r.feature} style={{ gap: 2, borderTopWidth: 1, borderTopColor: K.border, paddingTop: 10 }}>
              <Text className="text-sm font-semibold text-foreground">{r.feature}</Text>
              <Text className="font-sans text-sm text-muted">DLMM: {r.dlmm}</Text>
              <Text className="font-sans text-sm text-muted">DAMM v2: {r.damm}</Text>
            </View>
          ))}
          <Text className="font-sans text-xs leading-5 text-muted">
            DAMM v2 pools also let you pick how tips are collected: {DAMM_FEE_MODES.join(", ")}.
          </Text>
        </AdvancedDisclosure>

        <View style={{ gap: 10 }}>
          <Button label="Simulation menu" onPress={() => router.replace("/advanced/simulate")} />
          <Button label="Back to Ask Plunko" variant="ghost" onPress={() => router.replace("/ask")} />
        </View>
        <Text className="font-sans text-center text-xs text-muted">{SIM_DISCLAIMER}</Text>
      </ScrollView>
    </ScreenContainer>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text className="font-sans text-[11px] uppercase text-muted">{label}</Text>
      <Text className="text-sm font-semibold text-foreground">{value}</Text>
    </View>
  );
}
