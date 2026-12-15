// "This week" on the Goal tab and the Baskets tab: USDC over 7 days (CoinGecko, with its
// logo credit) and up to 3 market events Gecko merges from Elfa and CoinGecko news ("News by
// Gecko, from …", naming only the sources behind the events shown). Summary first: the price
// line and the newest event; the rest sits behind Details. A part that failed is absent,
// and with neither part the card is hidden. The title and "See all news" open the News screen.
import { router } from "expo-router";
import { Linking, Pressable, Text, View } from "react-native";

import { AdvancedDisclosure, CoinGeckoAttribution, DataCredits } from "@/components/kobby/trust";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import type { Tr } from "@/shared/i18n/catalog";
import { NEWS_SOURCE_IDS } from "@/shared/attribution";
import { stampLabel } from "@/shared/goals";
import { NEWS_ROUTE, weekCoinLine, weekEventMeta } from "@/shared/this-week";

type EventView = { id: string; coin: string; title: string; at: string; link: string | null; sources: string[] };

function EventRow({ event, t }: { event: EventView; t: Tr }) {
  const WEEK = t.copy.home.thisWeek;
  const body = (
    <>
      <Text className="font-sans text-[13px] leading-5 text-foreground">{event.title}</Text>
      <Text className="font-sans text-[12px] leading-5 text-muted">
        {weekEventMeta(event, t)}
        {event.link ? " · " : ""}
        {event.link ? <Text className="text-primary underline">{WEEK.openSource}</Text> : null}
      </Text>
    </>
  );
  if (!event.link) return <View className="py-1">{body}</View>;
  const link = event.link;
  return (
    <Pressable accessibilityRole="link" accessibilityHint={WEEK.opensHint} onPress={() => void Linking.openURL(link)} style={{ minHeight: 44, paddingVertical: 4 }}>
      {body}
    </Pressable>
  );
}

export function ThisWeek() {
  const t = useT();
  const WEEK = t.copy.home.thisWeek;
  const week = trpc.kobby.weekNews.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  const data = week.data;
  if (!data?.ok) return null;
  const [first, ...rest] = data.events;
  return (
    <View className="gap-2 rounded-xl border border-border bg-surface p-4">
      <Pressable accessibilityRole="link" accessibilityHint={t.copy.news.seeAllHint} onPress={() => router.push(NEWS_ROUTE)} style={{ minHeight: 44, justifyContent: "center" }}>
        <Text accessibilityRole="header" className="text-[16px] font-semibold text-foreground">
          {WEEK.title}
        </Text>
      </Pressable>
      {data.coins.length > 0 ? (
        <View>
          {data.coins.map((coin) => (
            <Text key={coin.symbol} className="font-sans text-[13px] leading-5 text-foreground">
              {weekCoinLine(coin, t)}
            </Text>
          ))}
          <CoinGeckoAttribution detail={data.pricesReadAt ? WEEK.priceRead(stampLabel(data.pricesReadAt, t.copy.dates)) : null} />
        </View>
      ) : null}
      {first ? (
        <View className="border-t border-border pt-2">
          {/* The headlines are third-party and English only: named as English, never machine-translated. */}
          {t.locale !== "en" ? <Text className="font-sans text-[12px] leading-5 text-muted">{t.copy.news.original}</Text> : null}
          <EventRow event={first} t={t} />
          {rest.length > 0 ? (
            <AdvancedDisclosure title={WEEK.more}>
              {rest.map((event) => (
                <EventRow key={event.id} event={event} t={t} />
              ))}
            </AdvancedDisclosure>
          ) : null}
          <DataCredits sources={["gecko", ...data.newsSources.map((source) => NEWS_SOURCE_IDS[source])]} detail={data.eventsReadAt ? WEEK.read(stampLabel(data.eventsReadAt, t.copy.dates)) : null} />
        </View>
      ) : null}
      <Pressable accessibilityRole="link" accessibilityHint={t.copy.news.seeAllHint} onPress={() => router.push(NEWS_ROUTE)} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}>
        <Text className="font-sans text-[13px] font-semibold text-primary underline">{t.copy.news.seeAll}</Text>
      </Pressable>
    </View>
  );
}
