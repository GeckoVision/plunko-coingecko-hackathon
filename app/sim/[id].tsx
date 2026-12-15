import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { Chip, DemoPill, KobbyBubble } from "@/components/kobby/learn-ui";
import { BinChart, PricePath, money, signedMoney } from "@/components/kobby/sim-ui";
import { HistoryAttribution } from "@/components/kobby/trust";
import { BackButton, Button, Card, EmptyState, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useKobby } from "@/lib/state/kobby-store";
import { nextLessonId } from "@/shared/lessons";
import {
  DECISION_DAY,
  SCENARIOS,
  SCENARIO_BY_ID,
  SIM_AMOUNTS,
  SIM_DAYS,
  SIM_DISCLAIMER,
  STRATEGIES,
  decisionInfo,
  decisionsFor,
  momentFor,
  rangeFact,
  simulate,
  type DecisionId,
  type ScenarioId,
  type SimAmount,
} from "@/shared/strategies";

export default function SimulationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state } = useKobby();
  const strategy = STRATEGIES.find((s) => s.id === id);

  const [scenario, setScenario] = useState<ScenarioId>("calm");
  const [amount, setAmount] = useState<SimAmount>(100);
  const [day, setDay] = useState(1);
  const [decision, setDecision] = useState<DecisionId | null>(null);
  const [playing, setPlaying] = useState(false);

  const gated = decision === null;
  const maxDay = gated ? DECISION_DAY : SIM_DAYS;

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setDay((d) => {
        if (d >= maxDay) {
          setPlaying(false);
          return maxDay;
        }
        return d + 1;
      });
    }, 280);
    return () => clearInterval(t);
  }, [playing, maxDay]);

  const result = useMemo(
    () => (strategy ? simulate(strategy.id, scenario, amount, decision ?? "stay") : null),
    [strategy, scenario, amount, decision],
  );
  const options = useMemo(
    () =>
      strategy
        ? decisionsFor(strategy.id).map((d) => ({ id: d, info: decisionInfo(strategy.id, d), result: simulate(strategy.id, scenario, amount, d) }))
        : [],
    [strategy, scenario, amount],
  );

  if (!strategy || !result) {
    return (
      <ScreenContainer>
        <View style={{ padding: 20 }}>
          <BackButton />
          <EmptyState title="We could not find that simulation" body="Head back to the menu and pick another one." />
        </View>
      </ScreenContainer>
    );
  }

  const today = result.days[day - 1];
  const moment = momentFor(scenario, strategy.id, day, result);
  const atDecision = gated && day >= DECISION_DAY;
  const finished = day === SIM_DAYS;
  const lesson = nextLessonId(state.completedLessons);

  const reset = (next?: { scenario?: ScenarioId; amount?: SimAmount }) => {
    setPlaying(false);
    setDay(1);
    setDecision(null);
    if (next?.scenario) setScenario(next.scenario);
    if (next?.amount) setAmount(next.amount);
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 18 }}>
        <View className="flex-row items-center justify-between">
          <BackButton />
          <DemoPill />
        </View>

        <View style={{ gap: 4 }}>
          <Eyebrow>{strategy.family}</Eyebrow>
          <Text className="font-display text-[34px] leading-[40px] text-foreground">{strategy.name}</Text>
          <Text className="font-sans text-base leading-6 text-muted">{strategy.idea}</Text>
        </View>

        <Card style={{ gap: 12 }}>
          <Eyebrow>How your money is spread</Eyebrow>
          <BinChart strategy={strategy.id} price={today.price} />
          <Text className="font-sans text-sm leading-5 text-muted">{strategy.shapeNote}</Text>
        </Card>

        <View style={{ gap: 10 }}>
          <Eyebrow>Pick the market</Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            {SCENARIOS.map((s) => (
              <Chip key={s.id} label={s.label} selected={scenario === s.id} onPress={() => reset({ scenario: s.id })} />
            ))}
          </View>
          <View className="flex-row flex-wrap gap-2">
            {SIM_AMOUNTS.map((a) => (
              <Chip key={a} label={`$${a}`} selected={amount === a} onPress={() => reset({ amount: a })} />
            ))}
          </View>
        </View>

        <KobbyBubble text={moment.title + ". " + moment.body} mood={finished ? "celebrating" : "idle"} />
        <HistoryAttribution windowId={scenario} />

        <Card style={{ gap: 14 }}>
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-semibold text-foreground">
              Day {day} of {SIM_DAYS}
            </Text>
            <Text className="font-sans text-xs text-muted">{rangeFact(result, day)}</Text>
          </View>
          <PricePath days={result.days} upTo={day} decisionDay={DECISION_DAY} />
          <Text className="font-sans text-xs text-muted">
            Blue days are in range and earning. Gray days are out of range. The outlined bar is day {DECISION_DAY}, when you choose.
          </Text>
          <View className="flex-row justify-between">
            <Stat label="Your position" value={money(today.value)} />
            <Stat label="Tips so far" value={money(today.fees)} />
            <Stat label="Just holding" value={money(today.hold)} align="right" />
          </View>
          <View className="flex-row gap-3">
            <View style={{ flex: 1 }}>
              <Button
                label={playing ? "Pause" : day >= maxDay ? "Replay" : "Play"}
                icon={playing ? "pause" : "play"}
                variant="secondary"
                onPress={() => {
                  if (day >= maxDay) setDay(1);
                  setPlaying((p) => !p);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Next day"
                variant="ghost"
                disabled={day >= maxDay}
                onPress={() => {
                  setPlaying(false);
                  setDay((d) => Math.min(maxDay, d + 1));
                }}
              />
            </View>
          </View>
        </Card>

        {atDecision || !gated ? (
          <View style={{ gap: 10 }}>
            <Eyebrow>Day {DECISION_DAY}: what will you do?</Eyebrow>
            {options.map(({ id: d, info, result: r }) => {
              const picked = decision === d;
              return (
                <Pressable
                  key={d}
                  accessibilityRole="button"
                  accessibilityState={{ selected: picked }}
                  onPress={() => {
                    setDecision(d);
                    setPlaying(true);
                  }}
                  style={{
                    borderRadius: 12,
                    padding: 16,
                    gap: 8,
                    backgroundColor: picked ? K.accentSoft : K.surface,
                    borderWidth: picked ? 2 : 1,
                    borderColor: picked ? K.accent : K.border,
                  }}
                >
                  <Text className="text-base font-semibold text-foreground">{info.title}</Text>
                  <Text className="font-sans text-sm leading-5 text-muted">{info.what}</Text>
                  <View className="flex-row flex-wrap gap-x-4 gap-y-1">
                    <Text className="font-sans text-xs text-foreground">Ends near {money(r.finalValue)}</Text>
                    <Text className="font-sans text-xs text-foreground">Tips {money(r.fees)}</Text>
                    <Text className="font-sans text-xs text-foreground">vs holding {signedMoney(r.vsHold)}</Text>
                  </View>
                  <Text className="font-sans text-xs text-muted">
                    Effort: {d === "stay" ? strategy.effort : d === "recenter" ? "One more move, then watch" : "None after this"}. Risk:{" "}
                    {d === "withdraw" ? "Lower, you stop earning and stop swinging" : strategy.risk}.
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {finished ? (
          <Card style={{ gap: 10 }}>
            <Eyebrow>What happened</Eyebrow>
            <Text className="font-sans text-sm leading-6 text-foreground">
              Of ${amount}: {money(result.priceEffect + amount)} is the coins after price moves, plus {money(result.fees)} in tips. You were in range{" "}
              {result.inRangeDays} of {SIM_DAYS} days.
            </Text>
            <Button label="Try another market" variant="secondary" onPress={() => reset({ scenario: SCENARIOS[(SCENARIOS.findIndex((s) => s.id === scenario) + 1) % SCENARIOS.length].id })} />
          </Card>
        ) : null}

        <Card style={{ gap: 6 }}>
          <Eyebrow>Effort and what can go wrong</Eyebrow>
          <Text className="font-sans text-sm leading-6 text-foreground">
            Effort it takes: {strategy.effort.toLowerCase()}. Risk: {strategy.risk.toLowerCase()}.{" "}
            {strategy.halfWidth === null
              ? "What can go wrong: when the price falls, the pool loses value along with the coin."
              : "What can go wrong: the price leaves the range, tips stop, and you hold only one coin."}
          </Text>
          <Text className="font-sans text-xs text-muted">{SCENARIO_BY_ID[scenario].market}</Text>
        </Card>

        <View style={{ gap: 10 }}>
          <Button label="Compare all five" icon="git-compare-outline" onPress={() => router.push({ pathname: "/sim/compare", params: { scenario } })} />
          <Button label="Simulation menu" variant="ghost" onPress={() => router.replace("/advanced/simulate")} />
          <Button
            label={lesson ? "Back to the course" : "Back to Ask Plunko"}
            variant="ghost"
            onPress={() => (lesson ? router.push(`/lesson/${lesson}`) : router.replace("/ask"))}
          />
        </View>
        <Text className="font-sans text-center text-xs text-muted">{SIM_DISCLAIMER}</Text>
      </ScrollView>
    </ScreenContainer>
  );
}

function Stat({ label, value, align = "left" }: { label: string; value: string; align?: "left" | "right" }) {
  return (
    <View style={{ alignItems: align === "right" ? "flex-end" : "flex-start" }}>
      <Text className="font-sans text-[11px] uppercase text-muted">{label}</Text>
      <Text className="text-lg font-semibold text-foreground">{value}</Text>
    </View>
  );
}
