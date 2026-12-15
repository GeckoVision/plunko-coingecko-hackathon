// "Who does what?": the partner on each regulated piece, in plain words (shared/who-does-what.ts).
// The card sits on the Me tab and the Add money screen; the login screen links to /who, which
// draws the same rows with the glossary words.
import { router, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { whoFeeLine, whoRows } from "@/shared/who-does-what";

export const WHO_ROUTE = "/who" as Href;

/** One row: who, then what it does; Plunko's row also says its fee. */
export function WhoRowView({ who, does, fee }: { who: string; does: string; fee?: string }) {
  return (
    <View accessible accessibilityLabel={`${who}. ${does}${fee ? ` ${fee}` : ""}`} className="gap-0.5">
      <Text className="font-sans text-[14px] font-semibold leading-5 text-foreground">{who}</Text>
      <Text className="font-sans text-[13px] leading-5 text-muted">{does}</Text>
      {fee ? <Text className="font-sans text-[13px] leading-5 text-foreground">{fee}</Text> : null}
    </View>
  );
}

/** The whole card: every row, the closing line, and a way to the full screen. */
export function WhoDoesWhatCard() {
  const t = useT();
  const WHO_COPY = t.copy.who;
  return (
    <Card className="gap-3">
      <Eyebrow>{WHO_COPY.title}</Eyebrow>
      {whoRows(t).map((row) => (
        <WhoRowView key={row.who} who={row.who} does={row.does} fee={row.term === null ? whoFeeLine(t) : undefined} />
      ))}
      <Text className="font-sans text-[13px] font-semibold leading-5 text-foreground">{WHO_COPY.closing}</Text>
      <Button label={WHO_COPY.open} variant="ghost" icon="people-outline" onPress={() => router.push(WHO_ROUTE)} />
    </Card>
  );
}

/** The plain text link, for the login screen under its trust line. */
export function WhoDoesWhatLink() {
  const WHO_COPY = useT().copy.who;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={WHO_COPY.link}
      onPress={() => router.push(WHO_ROUTE)}
      hitSlop={{ top: 8, bottom: 8 }}
      style={{ alignSelf: "center", minHeight: 32, justifyContent: "center" }}
    >
      <Text className="font-sans text-[13px] leading-5 underline" style={{ color: K.accentText }}>
        {WHO_COPY.link}
      </Text>
    </Pressable>
  );
}
