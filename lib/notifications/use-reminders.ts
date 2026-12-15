import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { useStoredCommitment } from "@/lib/data/use-stored-commitment";
import { goalPhrase } from "@/shared/goals";
import { formatPercent } from "@/shared/i18n/format";
import { getApiBaseUrl } from "@/constants/api";
import { fxCardCurrency } from "@/shared/fx";
import { PRICE_NEWS_CONFIG_KEY, type PriceNewsConfig } from "@/shared/price-news";
import { REMINDER_PREFS_KEY, parseReminderPrefs, reminderDay, type ReminderPrefs } from "@/shared/reminders";
import { goalReachedKey } from "@/shared/take-out";

import { notificationsApi } from "./notifications-api";
import { syncPriceNewsTask } from "./price-news-task";
import { reschedule, seeProgress, turnOff, turnOn, type ReminderWords } from "./reminder-controller";

/**
 * The reminders for this phone: the saved choice (AsyncStorage, never synced to a server), the day
 * they fire, and the actions. Each screen that uses it reads the choice again on focus.
 */
export function useReminders() {
  const t = useT();
  const R = t.copy.reminders;
  const { state } = useKobby();
  const commitment = useStoredCommitment();
  const [prefs, setPrefs] = useState<ReminderPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  // What the last "yes" ended in, so the screen can say it: on, or refused in the phone's settings.
  const [outcome, setOutcome] = useState<"on" | "denied" | null>(null);
  const goal = goalPhrase(state.goal, state.goalName, t.copy.goalPhrase);
  const day = reminderDay([state.firstDepositDay, commitment?.at ?? null], new Date());
  const words: ReminderWords = {
    channel: R.channel,
    monthly: { title: R.monthlyTitle, body: R.monthlyBody(goal) },
    milestone: (m) => (m === 100 ? { title: R.doneTitle, body: R.doneBody(goal) } : { title: R.milestoneTitle(formatPercent(m, t.locale, 0)), body: R.milestoneBody(goal) }),
  };
  const latest = useRef(words);
  // Declared before the effects that read it, so they see this render's words.
  useEffect(() => {
    latest.current = words;
  });

  const read = useCallback(() => {
    let live = true;
    AsyncStorage.getItem(REMINDER_PREFS_KEY)
      .then((raw) => {
        if (live) setPrefs(parseReminderPrefs(raw));
      })
      .catch(() => {
        if (live) setPrefs(parseReminderPrefs(null));
      });
    return () => {
      live = false;
    };
  }, []);
  useFocusEffect(read);

  const save = useCallback(async (next: ReminderPrefs) => {
    setPrefs(next);
    await AsyncStorage.setItem(REMINDER_PREFS_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  // A new day or new words (another goal, another language): the one monthly reminder follows.
  const scheduleKey = `${day}|${words.monthly.title}|${words.monthly.body}`;
  useEffect(() => {
    if (prefs?.enabled) void reschedule(notificationsApi, prefs, day, latest.current).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleKey, prefs?.enabled]);

  // Price news rides on the same yes: the background check has no screen and no store, so the
  // open app leaves it what it needs (on or off, the saver's currency, the language, the server).
  const priceVs = fxCardCurrency(state.country);
  useEffect(() => {
    if (!prefs) return;
    let config: PriceNewsConfig;
    try {
      config = { enabled: prefs.enabled, vs: priceVs, locale: t.locale, apiBase: getApiBaseUrl() };
    } catch {
      return;
    }
    void AsyncStorage.setItem(PRICE_NEWS_CONFIG_KEY, JSON.stringify(config))
      .then(() => syncPriceNewsTask(prefs.enabled))
      .catch(() => undefined);
  }, [prefs, prefs?.enabled, priceVs, t.locale]);

  const run = useCallback(
    async (action: (current: ReminderPrefs) => Promise<ReminderPrefs>) => {
      if (!prefs) return;
      setBusy(true);
      try {
        await save(await action(prefs));
      } catch {
        // A refused schedule leaves the choice as it was; the toggle shows the real state.
      } finally {
        setBusy(false);
      }
    },
    [prefs, save],
  );

  return {
    available: notificationsApi.available,
    prefs,
    busy,
    day,
    outcome,
    turnOn: () =>
      run(async (current) => {
        const next = await turnOn(notificationsApi, current, day, latest.current);
        setOutcome(next.enabled ? "on" : "denied");
        return next;
      }),
    turnOff: () => run((current) => turnOff(notificationsApi, current)),
    /** Called by the goal home when it reads progress. */
    seeProgress: (savedUsd: number | null) =>
      run((current) => seeProgress(notificationsApi, current, { goalKey: goalReachedKey(state), savedUsd, targetUsd: state.currency === "USD" ? state.target : null }, latest.current)),
  };
}
