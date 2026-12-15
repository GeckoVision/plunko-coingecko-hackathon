import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";

import { KobbyBubble } from "@/components/kobby/learn-ui";
import { SeekerSaveSheet } from "@/components/kobby/seeker-save-sheet";
import {
  BackButton,
  Button,
  Card,
  EmptyState,
  K,
} from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { useKobby } from "@/lib/state/kobby-store";
import { buyRouteForLesson } from "@/shared/buy";
import { useCopy, useT } from "@/lib/i18n/use-copy";
import {
  getLesson,
  lessonsFor,
  nextLessonId,
  type Choice,
  type Lesson,
} from "@/shared/lessons";

function buzz() {
  if (Platform.OS !== "web")
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
}

function Interaction({
  lesson,
  onDone,
}: {
  lesson: Lesson;
  onDone: () => void;
}) {
  const it = lesson.interaction;
  const L = useCopy().learn.screen;
  const [taps, setTaps] = useState(0);
  const [picked, setPicked] = useState<Choice | null>(null);
  const [on, setOn] = useState(true);
  const [touched, setTouched] = useState(false);

  if (it.type === "tap") {
    const total = taps * it.perTap;
    return (
      <Card className="gap-3">
        <Text className="font-sans text-[13px] text-muted">
          {L.tapToSwap}
        </Text>
        <Text
          accessibilityLiveRegion="polite"
          className="font-display text-[36px] text-foreground"
        >
          {total}¢{" "}
          <Text className="font-sans text-sm font-normal text-muted">
            {it.unit}
          </Text>
        </Text>
        <Button
          label={`${it.button} (${taps}/${it.max})`}
          disabled={taps >= it.max}
          onPress={() => {
            const n = taps + 1;
            setTaps(n);
            if (n >= it.max) onDone();
          }}
        />
        {taps >= it.max ? (
          <Text className="font-sans text-sm text-muted">{it.resultLine}</Text>
        ) : null}
      </Card>
    );
  }

  if (it.type === "toggle") {
    return (
      <Card className="gap-3">
        <Text className="text-[15px] font-semibold text-foreground">
          {it.prompt}
        </Text>
        <View className="flex-row gap-2">
          {[true, false].map((v) => (
            <Pressable
              key={String(v)}
              accessibilityRole="button"
              accessibilityState={{ selected: on === v }}
              onPress={() => {
                setOn(v);
                if (!touched) {
                  setTouched(true);
                  onDone();
                }
              }}
              style={{
                flex: 1,
                minHeight: 52,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 2,
                borderColor: on === v ? K.accent : K.border,
                backgroundColor: on === v ? K.accentSoft : K.surface,
                padding: 8,
              }}
            >
              <Text className="text-center text-[14px] font-semibold text-foreground">
                {v ? it.onLabel : it.offLabel}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text
          accessibilityLiveRegion="polite"
          className="text-sm leading-6 text-muted"
        >
          {on ? it.onText : it.offText}
        </Text>
      </Card>
    );
  }

  const table =
    it.type === "replay" ? (
      <Card className="gap-2">
        <Text className="font-sans text-[12px] uppercase tracking-wider text-muted">
          {L.replayEyebrow}
        </Text>
        <View
          accessibilityRole="header"
          className="flex-row border-b pb-2"
          style={{ borderColor: K.border }}
        >
          {it.header.map((h, i) => (
            <Text
              key={h}
              className="font-sans text-[12px] font-semibold text-muted"
              style={{
                flex: i === 0 ? 1.4 : 1,
                textAlign: i === 0 ? "left" : "right",
              }}
            >
              {h}
            </Text>
          ))}
        </View>
        {it.rows.map((r) => (
          <View
            key={r.label}
            accessible
            accessibilityLabel={[
              r.label,
              ...r.cells.map((c, i) => `${it.header[i + 1]}: ${c}`),
            ].join(", ")}
            className="flex-row items-center py-1"
          >
            <Text
              className="font-sans text-[14px] text-foreground"
              style={{ flex: 1.4 }}
            >
              {r.label}
            </Text>
            {r.cells.map((c, i) => (
              <Text
                key={i}
                className="font-sans text-[14px] text-foreground"
                style={{
                  flex: 1,
                  textAlign: "right",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {c}
              </Text>
            ))}
          </View>
        ))}
        <Text className="pt-1 font-sans text-[12px] leading-5 text-muted">
          {it.note}
        </Text>
      </Card>
    ) : null;

  return (
    <View className="gap-4">
      {table}
      <Card className="gap-3">
        <Text className="text-[16px] font-semibold leading-6 text-foreground">
          {it.prompt}
        </Text>
        {it.choices.map((c) => {
          const selected = picked?.id === c.id;
          return (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                setPicked(c);
                if (c.correct) onDone();
              }}
              style={{
                minHeight: 52,
                borderRadius: 16,
                borderWidth: 2,
                justifyContent: "center",
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderColor: selected
                  ? c.correct
                    ? K.accent
                    : K.watch
                  : K.border,
                backgroundColor: selected
                  ? c.correct
                    ? K.accentSoft
                    : K.watchSoft
                  : K.surface,
              }}
            >
              <Text className="font-sans text-[15px] text-foreground">
                {c.label}
              </Text>
            </Pressable>
          );
        })}
        {picked ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-sm leading-6 text-muted"
          >
            {picked.feedback}
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tr = useT();
  const L = tr.copy.learn;
  const LESSONS = lessonsFor(tr);
  const lesson = getLesson(String(id), tr);
  const { state, completeLesson } = useKobby();
  const [done, setDone] = useState(false);
  const [finished, setFinished] = useState(false);
  const [showSave, setShowSave] = useState(false);

  if (!lesson) {
    return (
      <ScreenContainer>
        <View className="p-5">
          <EmptyState
            title={L.screen.notFoundTitle}
            body={L.screen.notFoundBody}
          />
          <Button
            label={L.screen.backToAsk}
            onPress={() => router.replace("/ask")}
            style={{ marginTop: 16 }}
          />
        </View>
      </ScreenContainer>
    );
  }

  const index = LESSONS.findIndex((l) => l.id === lesson.id);
  const progress = (index + (finished ? 1 : 0)) / LESSONS.length;

  const next = () => {
    const { firstEver } = completeLesson(lesson.id);
    buzz();
    setFinished(true);
    if (firstEver && !state.seekerPromptSeen) setShowSave(true);
  };

  const after = nextLessonId([...state.completedLessons, lesson.id]);
  const forReal = buyRouteForLesson(lesson.id);
  const link = lesson.link;

  return (
    <ScreenContainer>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 18 }}
      >
        <View className="flex-row items-center gap-3">
          <BackButton />
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{
              min: 0,
              max: LESSONS.length,
              now: index + (finished ? 1 : 0),
            }}
            style={{
              flex: 1,
              height: 10,
              borderRadius: 99,
              backgroundColor: K.border,
            }}
          >
            <View
              style={{
                width: `${progress * 100}%`,
                height: 10,
                borderRadius: 99,
                backgroundColor: K.accent,
              }}
            />
          </View>
        </View>

        <Text className="font-display text-[30px] leading-[36px] text-foreground">
          {lesson.title}
        </Text>
        <KobbyBubble
          text={finished ? (L.doneLine[lesson.id] ?? L.doneDefault) : lesson.bubble}
          mood={finished ? "celebrating" : "idle"}
        />

        {!finished && lesson.read ? (
          <View className="gap-3">
            {lesson.read.split("\n\n").map((paragraph) => (
              <Text key={paragraph} className="font-sans text-[16px] leading-7 text-foreground">
                {paragraph}
              </Text>
            ))}
          </View>
        ) : null}

        {!finished ? (
          <Interaction lesson={lesson} onDone={() => setDone(true)} />
        ) : null}

        {done ? (
          <Text className="font-sans text-[15px] leading-6 text-foreground">
            {lesson.feedback}
          </Text>
        ) : null}
        {/* A teaching example has no fetch time, so it gets a plain label, not a "time unknown" source line. The other languages write that label in the lesson's own source. */}
        <Text className="font-sans text-xs text-muted">{lesson.source.replace(/^Plunko teaching example/, L.screen.practice)}</Text>

        {!finished ? (
          <Button label={L.screen.gotIt} disabled={!done} onPress={next} />
        ) : (
          <View className="gap-3">
            {state.goal && L.doneLine[lesson.id] ? (
              <Button label={L.seePlan} variant="secondary" onPress={() => router.push("/plan")} />
            ) : null}
            {link ? (
              <Button label={link.label} variant="secondary" onPress={() => router.push(link.href)} />
            ) : null}
            {forReal ? (
              <Button label={L.screen.forReal} variant="secondary" onPress={() => router.push(forReal)} />
            ) : null}
            {after ? (
              <Button
                label={L.screen.next}
                onPress={() =>
                  router.replace({
                    pathname: "/lesson/[id]",
                    params: { id: after },
                  })
                }
              />
            ) : (
              <Button
                label={L.screen.jar}
                onPress={() => router.replace("/jar")}
              />
            )}
            <Button
              label={L.screen.backToPath}
              variant="ghost"
              onPress={() => router.replace("/ask")}
            />
          </View>
        )}
      </ScrollView>
      <SeekerSaveSheet visible={showSave} onClose={() => setShowSave(false)} />
    </ScreenContainer>
  );
}
