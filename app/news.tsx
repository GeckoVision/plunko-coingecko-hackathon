import { Pressable, ScrollView, Text, View } from "react-native";

import { PriceChart } from "@/components/kobby/price-chart";
import { CoinGeckoAttribution, DataCredits } from "@/components/kobby/trust";
import { BackButton, Button } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useT } from "@/lib/i18n/use-copy";
import { openPublisher } from "@/lib/open-publisher";
import { trpc } from "@/lib/trpc";
import { NEWS_SOURCE_IDS } from "@/shared/attribution";
import type { Tr } from "@/shared/i18n/catalog";
import { dayLabel, stampLabel } from "@/shared/goals";
import type { BriefSource, BriefTopic } from "@/shared/market-brief";
import { weekCoinLine, weekEventMeta } from "@/shared/this-week";

type ItemView = { id: string; title: string; at: string; link: string | null; coin?: string; sources?: string[]; source?: string };

/**
 * News: the full place behind the "This week" card. Prices this week (CoinGecko), then World
 * economy (the weekly brief Plunko writes from a Gecko data run: why things moved), then crypto
 * news Gecko merges from Elfa and CoinGecko. A section the server could not read is absent;
 * headlines and source titles show as published, each opening its publisher.
 */
export default function NewsScreen() {
  const t = useT();
  const NEWS = t.copy.news;
  const WEEK = t.copy.home.thisWeek;
  const news = trpc.kobby.news.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const sections = news.data?.ok ? news.data.sections : [];
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {NEWS.title}
          </Text>
        </View>
        <Text className="font-sans text-sm leading-5 text-muted">{NEWS.lead}</Text>
        {news.isLoading ? <Text className="font-sans text-sm leading-5 text-muted">{NEWS.loading}</Text> : null}
        {!news.isLoading && sections.length === 0 ? (
          <View className="gap-3">
            <Text className="font-sans text-sm leading-5 text-foreground">{NEWS.empty}</Text>
            <Button label={NEWS.retry} variant="secondary" onPress={() => void news.refetch()} />
          </View>
        ) : null}
        {sections.map((section) => {
          if (section.kind === "prices") {
            return (
              <View key="prices" className="gap-2 rounded-xl border border-border bg-surface p-4">
                <Text accessibilityRole="header" className="text-[16px] font-semibold text-foreground">
                  {NEWS.pricesTitle}
                </Text>
                {section.coins.map((coin) => (
                  <View key={coin.symbol} className="gap-1 py-1">
                    <Text className="font-sans text-[14px] leading-5 text-foreground">{weekCoinLine(coin, t)}</Text>
                    {coin.sparkline ? <PriceChart values={coin.sparkline} height={44} showGrid={false} label={NEWS.sparkLabel(coin.symbol)} /> : null}
                  </View>
                ))}
                <CoinGeckoAttribution detail={WEEK.priceRead(stampLabel(section.readAt, t.copy.dates))} />
              </View>
            );
          }
          if (section.kind === "world") {
            // Not CoinGecko data, so no CoinGecko logo here: the credit names Plunko and Gecko in words.
            return (
              <View key="world" className="gap-2 rounded-xl border border-border bg-surface p-4">
                <Text accessibilityRole="header" className="text-[16px] font-semibold text-foreground">
                  {NEWS.worldTitle}
                </Text>
                <Text className="font-sans text-[14px] leading-5 text-foreground">{NEWS.worldLead}</Text>
                <Text className="font-sans text-[12px] leading-5 text-muted">{NEWS.worldCredit(stampLabel(section.readAt, t.copy.dates))}</Text>
                <Text className="font-sans text-[12px] leading-5 text-muted">{NEWS.worldOriginal}</Text>
                {section.topics.map((topic: BriefTopic) => (
                  <BriefCard key={topic.id} topic={topic} t={t} />
                ))}
              </View>
            );
          }
          const credits = section.sources.map((source) => NEWS_SOURCE_IDS[source]);
          return (
            <View key={section.kind} className="gap-1 rounded-xl border border-border bg-surface p-4">
              <Text accessibilityRole="header" className="text-[16px] font-semibold text-foreground">
                {NEWS.cryptoTitle}
              </Text>
              <Text className="font-sans text-[12px] leading-5 text-muted">{NEWS.original}</Text>
              {section.items.map((item: ItemView) => (
                <NewsItem key={item.id} item={item} t={t} />
              ))}
              <DataCredits sources={["gecko", ...credits]} detail={WEEK.read(stampLabel(section.readAt, t.copy.dates))} />
            </View>
          );
        })}
      </ScrollView>
    </ScreenContainer>
  );
}

function NewsItem({ item, t }: { item: ItemView; t: Tr }) {
  const NEWS = t.copy.news;
  const meta = item.coin ? weekEventMeta({ coin: item.coin, at: item.at, sources: item.sources }, t) : weekEventMeta({ coin: item.source ?? "", at: item.at }, t);
  const body = (
    <View className="gap-0.5 border-t border-border py-2">
      <Text className="font-sans text-[14px] leading-5 text-foreground">{item.title}</Text>
      <Text className="font-sans text-[12px] leading-5 text-muted">
        {meta}
        {item.link ? " · " : ""}
        {item.link ? <Text className="text-primary underline">{NEWS.openSource}</Text> : null}
      </Text>
    </View>
  );
  if (!item.link) return body;
  const link = item.link;
  return (
    <Pressable accessibilityRole="link" accessibilityHint={NEWS.opensHint} onPress={() => openPublisher(link)} style={({ pressed }) => ({ minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
      {body}
    </Pressable>
  );
}

/** One brief topic: its title and summary in the reader's language, then the sources it was written from. */
function BriefCard({ topic, t }: { topic: BriefTopic; t: Tr }) {
  return (
    <View className="gap-1 border-t border-border pt-3">
      <Text accessibilityRole="header" className="font-sans text-[15px] font-semibold leading-5 text-foreground">
        {topic.title[t.locale]}
      </Text>
      <Text className="font-sans text-[14px] leading-5 text-foreground">{topic.summary[t.locale]}</Text>
      {topic.sources.map((source) => (
        <BriefSourceLine key={source.url} source={source} t={t} />
      ))}
    </View>
  );
}

/** A source as published (title untranslated), then "Publisher · date · Open the source"; no date when the page has none. */
function BriefSourceLine({ source, t }: { source: BriefSource; t: Tr }) {
  const NEWS = t.copy.news;
  const meta = source.date ? `${source.publisher} · ${dayLabel(source.date, false, t.copy.dates)}` : source.publisher;
  return (
    <Pressable accessibilityRole="link" accessibilityHint={NEWS.opensHint} onPress={() => openPublisher(source.url)} style={({ pressed }) => ({ minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
      <View className="gap-0.5 py-1">
        <Text className="font-sans text-[13px] leading-5 text-foreground">{source.title}</Text>
        <Text className="font-sans text-[12px] leading-5 text-muted">
          {meta}
          {" · "}
          <Text className="text-primary underline">{NEWS.openSource}</Text>
        </Text>
      </View>
    </Pressable>
  );
}
