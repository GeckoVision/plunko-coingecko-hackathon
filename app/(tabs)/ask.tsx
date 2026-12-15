import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { ProgressRing } from "@/components/kobby/learn-ui";
import { Term } from "@/components/kobby/term";
import { Button, Card, Disclosure, Eyebrow, K, Mascot, Wordmark } from "@/components/kobby/ui";
import { askQuestions, type AskQuestion } from "@/shared/ask";
import { goalPhrase } from "@/shared/goals";
import { ScreenContainer } from "@/components/screen-container";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { SAVER_TRACKS, lessonStatusLine, lessonsFor, nextLessonId, trackBlurb, tracksFor, type Lesson, type Track } from "@/shared/lessons";

const ADVANCED_LINKS: { href: "/advanced" | "/advanced/check"; key: "check" | "advanced"; icon: keyof typeof Ionicons.glyphMap }[] = [
  { href: "/advanced/check", key: "check", icon: "search-outline" },
  { href: "/advanced", key: "advanced", icon: "flask-outline" },
];

const TILE = 56;
const GAP = 12;

/** One stop on the path: a tile, and under it the line to the next stop (blue once this one is done). */
function LessonStop({ lesson, done, isCurrent, isLast }: { lesson: Lesson; done: boolean; isCurrent: boolean; isLast: boolean }) {
  const tr = useT();
  const A = tr.copy.ask;
  return (
    <View style={{ minHeight: TILE }}>
      {isLast ? null : (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={{ position: "absolute", left: TILE / 2 - 1.5, top: TILE, width: 3, height: GAP, backgroundColor: done ? K.accent : K.border }}
        />
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={A.stopA11y(lesson.number, lesson.title, done ? A.stopDone : isCurrent ? A.stopNext : A.stopLater)}
        onPress={() => router.push({ pathname: "/lesson/[id]", params: { id: lesson.id } })}
        style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: TILE }}
      >
        <View
          style={{
            width: TILE,
            height: TILE,
            borderRadius: TILE / 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: done ? K.accent : isCurrent ? K.surface : K.bg,
            borderWidth: 3,
            borderColor: done || isCurrent ? K.accent : K.border,
          }}
        >
          {done ? (
            <Ionicons name="checkmark" size={26} color={K.onAccent} />
          ) : (
            <Text className="font-display text-[20px] text-foreground">{lesson.number}</Text>
          )}
        </View>
        <View className="flex-1">
          <Text className="text-[16px] font-semibold text-foreground">{lesson.title}</Text>
          <Text className="font-sans text-xs text-muted">{lessonStatusLine(lesson.id, done, isCurrent, tr)}</Text>
        </View>
        {isCurrent ? <Mascot size={44} /> : null}
      </Pressable>
    </View>
  );
}

/** One question row: a button that opens its answer inline, with the action and the words it uses. */
function QuestionRow({ item, open, onToggle }: { item: AskQuestion; open: boolean; onToggle: () => void }) {
  return (
    <View className="rounded-xl border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={item.q}
        onPress={onToggle}
        className="flex-row items-center justify-between gap-3 px-4"
        style={{ minHeight: 52 }}
      >
        <Text className="flex-1 text-[16px] font-semibold text-foreground">{item.q}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={K.secondary} />
      </Pressable>
      {open ? (
        <View className="gap-3 px-4 pb-4">
          <Text className="font-sans text-[15px] leading-6 text-foreground">{item.a}</Text>
          {item.termIds && item.termIds.length > 0 ? (
            <View className="flex-row flex-wrap gap-x-4 gap-y-2">
              {item.termIds.map((id) => (
                <Term key={id} id={id} />
              ))}
            </View>
          ) : null}
          <Button label={item.action.label} variant="secondary" onPress={() => router.push(item.action.href as Href)} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Ask Plunko (founder, 11 Dec 2026): tap-to-ask questions first (AI chat later), then the lessons, saving for a goal first, and the words you'll see.
 * It was the Learn tab; /learn redirects here. The questions live in shared/ask.ts.
 */
export default function AskScreen() {
  const { state } = useKobby();
  const tr = useT();
  const A = tr.copy.ask;
  const LESSONS = lessonsFor(tr);
  const TRACKS = tracksFor(tr);
  const questions = askQuestions(tr);
  const [shelf, setShelf] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  // One answer open at a time.
  const [openId, setOpenId] = useState<string | null>(null);
  const current = nextLessonId(state.completedLessons);
  const phrase = state.goal ? goalPhrase(state.goal, state.goalName) : null;

  // One path per track. The saver's tracks come first; the pool and price tracks are for people
  // already in crypto, so they wait under "Advanced" (control story, 10 Dec 2026).
  const trackPath = (track: Track) => {
    const lessons = LESSONS.filter((l) => l.track === track.id);
    return (
      <View key={track.id} accessibilityRole="summary">
        <Text className="font-display text-[22px] text-foreground">{track.title}</Text>
        <Text className="font-sans mb-3 text-sm text-muted">{trackBlurb(track, phrase, tr)}</Text>
        <View style={{ gap: GAP }}>
          {lessons.map((lesson, i) => (
            <LessonStop
              key={lesson.id}
              lesson={lesson}
              done={state.completedLessons.includes(lesson.id)}
              isCurrent={lesson.id === current}
              isLast={i === lessons.length - 1}
            />
          ))}
        </View>
      </View>
    );
  };

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}>
        <View className="flex-row items-center justify-between">
          <Wordmark />
          <ProgressRing done={state.completedLessons.length} total={LESSONS.length} />
        </View>

        <View>
          <Text accessibilityRole="header" className="font-display text-[34px] leading-[40px] text-foreground">
            {A.title}
          </Text>
          <Text className="font-sans mt-1 text-sm leading-5 text-muted">{A.lead}</Text>
        </View>

        <View className="gap-2">
          {questions.map((item) => (
            <QuestionRow
              key={item.id}
              item={item}
              open={openId === item.id}
              onToggle={() => setOpenId((id) => (id === item.id ? null : item.id))}
            />
          ))}
        </View>

        <View>
          <Text accessibilityRole="header" className="font-display text-[26px] leading-[32px] text-foreground">
            {A.learnTitle}
          </Text>
          <Text className="font-sans mt-1 text-sm leading-5 text-muted">{A.learnLead}</Text>
        </View>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel={A.glossaryLink}
          onPress={() => router.push("/words")}
          className="flex-row items-center gap-2"
          style={{ minHeight: 44, marginTop: -8 }}
        >
          <Ionicons name="book-outline" size={18} color={K.accentText} />
          <Text className="text-[15px] font-semibold text-primary">{A.glossaryLink}</Text>
          <Ionicons name="chevron-forward" size={16} color={K.secondary} />
        </Pressable>

        {TRACKS.filter((t) => SAVER_TRACKS.includes(t.id)).map(trackPath)}

        <Card>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: advanced }}
            onPress={() => setAdvanced((v) => !v)}
            className="flex-row items-center justify-between"
            style={{ minHeight: 44 }}
          >
            <View className="flex-1">
              <Text className="text-[16px] font-semibold text-foreground">{A.advancedTitle}</Text>
              <Text className="font-sans text-xs text-muted">{A.advancedLead}</Text>
            </View>
            <Ionicons name={advanced ? "chevron-up" : "chevron-down"} size={18} color={K.secondary} />
          </Pressable>
          {advanced ? <View className="mt-4 gap-5">{TRACKS.filter((t) => !SAVER_TRACKS.includes(t.id)).map(trackPath)}</View> : null}
        </Card>

        <View className="gap-2">
          <Eyebrow>{A.moreToExplore}</Eyebrow>
          {ADVANCED_LINKS.map((link) => (
            <Pressable
              key={link.href}
              accessibilityRole="button"
              accessibilityLabel={`${A.links[link.key].title}. ${A.links[link.key].body}`}
              onPress={() => router.push(link.href)}
              className="flex-row items-center gap-3 rounded-xl border border-border p-3"
              style={{ minHeight: 56 }}
            >
              <Ionicons name={link.icon} size={22} color={K.accentText} />
              <View className="flex-1">
                <Text className="text-[15px] font-semibold text-foreground">{A.links[link.key].title}</Text>
                <Text className="font-sans text-xs text-muted">{A.links[link.key].body}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={K.secondary} />
            </Pressable>
          ))}
        </View>

        <Card>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: shelf }}
            onPress={() => setShelf((v) => !v)}
            className="flex-row items-center justify-between"
            style={{ minHeight: 44 }}
          >
            <Text className="text-[16px] font-semibold text-foreground">{A.shelfTitle}</Text>
            <Ionicons name={shelf ? "chevron-up" : "chevron-down"} size={18} color={K.secondary} />
          </Pressable>
          {shelf ? (
            <View className="mt-3 gap-2">
              <Text className="font-sans text-sm leading-6 text-muted">{A.shelfLead}</Text>
              {LESSONS.map((l) => (
                <Text key={l.id} className="text-xs text-muted">
                  {l.number}. {l.title} · {l.lpArmy}
                </Text>
              ))}
            </View>
          ) : null}
        </Card>

        <Disclosure>{A.disclosure}</Disclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
