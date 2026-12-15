import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Chip, DemoPill, KobbyBubble, LiquidityJarView } from "@/components/kobby/learn-ui";
import { HistoryAttribution } from "@/components/kobby/trust";
import { BackButton, Button, Card, Disclosure, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useKobby } from "@/lib/state/kobby-store";
import {
  JAR_AMOUNTS,
  JAR_DAYS,
  JAR_DISCLAIMER,
  JAR_WINDOW,
  jarVerdict,
  jarWindowLine,
  simulateJar,
  type JarAmount,
  type Weather,
} from "@/shared/jar";
import { WEATHER } from "@/shared/weather";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;

export default function JarScreen() {
  const { markJarTried } = useKobby();
  const [weather, setWeather] = useState<Weather>("sunny");
  const [amount, setAmount] = useState<JarAmount>(100);
  const [day, setDay] = useState(1);
  const [playing, setPlaying] = useState(false);

  // One timeout per day. The side effects run in the timer callback, not inside a setDay
  // updater: updaters must stay pure (StrictMode calls them twice).
  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => {
      const next = Math.min(JAR_DAYS, day + 1);
      setDay(next);
      if (next >= JAR_DAYS) {
        setPlaying(false);
        markJarTried();
      }
    }, 250);
    return () => clearTimeout(id);
  }, [playing, day, markJarTried]);

  const sim = simulateJar(weather, amount, day);
  const reset = () => {
    setPlaying(false);
    setDay(1);
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}>
        <View className="flex-row items-center justify-between">
          <BackButton />
          <DemoPill />
        </View>
        <Text className="font-display text-[32px] leading-[38px] text-foreground">Liquidity Jar</Text>
        <KobbyBubble text="Pick the weather and an amount. Then replay 30 real days of SOL prices with pretend money." />

        <View className="gap-2">
          <Text className="text-[11px] font-semibold uppercase text-muted">Weather</Text>
          <View className="flex-row flex-wrap gap-2">
            {(Object.keys(WEATHER) as Weather[]).map((w) => (
              <Chip key={w} label={WEATHER[w].label} selected={weather === w} onPress={() => { setWeather(w); reset(); }} />
            ))}
          </View>
          <Text className="mt-2 text-[11px] font-semibold uppercase text-muted">Amount</Text>
          <View className="flex-row flex-wrap gap-2">
            {JAR_AMOUNTS.map((a) => (
              <Chip key={a} label={`$${a}`} selected={amount === a} onPress={() => { setAmount(a); reset(); }} />
            ))}
          </View>
        </View>

        <View className="gap-1">
          <Text className="font-sans text-sm leading-5 text-foreground">{jarWindowLine(weather)}</Text>
          <HistoryAttribution windowId={JAR_WINDOW[weather]} />
        </View>

        <Card className="items-center gap-3">
          <LiquidityJarView fill={sim.fill} fees={sim.fees} />
          <Text accessibilityLiveRegion="polite" className="text-sm text-muted">Day {sim.day} of {JAR_DAYS}</Text>
          <View className="w-full flex-row justify-between">
            <View>
              <Text className="font-sans text-[11px] uppercase text-muted">Jar</Text>
              <Text className="text-xl font-semibold text-foreground">{money(sim.jarValue)}</Text>
            </View>
            <View className="items-end">
              <Text className="font-sans text-[11px] uppercase text-muted">Just holding</Text>
              <Text className="text-xl font-semibold text-foreground">{money(sim.holdValue)}</Text>
            </View>
          </View>
          <View className="w-full gap-1 rounded-2xl p-3" style={{ backgroundColor: K.bg }}>
            <Text className="font-sans text-xs text-muted">Put in: {money(sim.principal)}</Text>
            <Text className="font-sans text-xs text-muted">Tips collected: {money(sim.fees)}</Text>
            <Text className="font-sans text-xs text-muted">Price change: {money(sim.priceChange)}</Text>
          </View>
          {sim.day === JAR_DAYS ? <Text className="font-sans text-sm leading-6 text-foreground">{jarVerdict(sim)}</Text> : null}
        </Card>

        <Button label={playing ? "Pause" : sim.day >= JAR_DAYS ? "Play again" : "Play 30 days"} onPress={() => { if (sim.day >= JAR_DAYS) setDay(1); setPlaying((p) => !p); }} />
        <Button label="Reset" variant="ghost" onPress={reset} />
        <Disclosure>{JAR_DISCLAIMER}</Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
