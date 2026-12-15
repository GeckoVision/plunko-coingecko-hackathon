// The reminders, run against an injected notification API: lib/notifications/notifications-api
// (.native.ts on Android, a no-op on web) in the app, a fake in tests. Local only: every call
// schedules or cancels on the phone; nothing is sent to a server.
import {
  MONTHLY_REMINDER_ID,
  REMINDER_HOUR,
  REMINDER_MINUTE,
  milestoneDue,
  milestoneId,
  type Milestone,
  type ReminderPrefs,
} from "../../shared/reminders";

export type PermissionState = "granted" | "denied" | "undetermined";
export type ReminderContent = { title: string; body: string };

export interface NotificationsApi {
  /** False on web and anywhere notifications cannot be scheduled. */
  available: boolean;
  /** Android 13+ shows the permission prompt only for an app that has a channel. */
  ensureChannel(name: string): Promise<void>;
  getPermission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  scheduleMonthly(id: string, content: ReminderContent, when: { day: number; hour: number; minute: number }): Promise<void>;
  showNow(id: string, content: ReminderContent): Promise<void>;
  cancel(id: string): Promise<void>;
}

export type ReminderWords = {
  channel: string;
  monthly: ReminderContent;
  milestone: (milestone: Milestone) => ReminderContent;
};

/**
 * The saver said yes: ask the phone, then schedule the monthly reminder. Returns the new prefs;
 * `enabled` is false when the phone said no (the screen then explains where to turn it on).
 */
export async function turnOn(api: NotificationsApi, prefs: ReminderPrefs, day: number, words: ReminderWords): Promise<ReminderPrefs> {
  if (!api.available) return { ...prefs, asked: true, enabled: false };
  await api.ensureChannel(words.channel);
  let permission = await api.getPermission();
  if (permission !== "granted") permission = await api.requestPermission();
  if (permission !== "granted") return { ...prefs, asked: true, enabled: false };
  await api.scheduleMonthly(MONTHLY_REMINDER_ID, words.monthly, { day, hour: REMINDER_HOUR, minute: REMINDER_MINUTE });
  return { ...prefs, asked: true, enabled: true };
}

/** "Not now", or the toggle turned off: nothing stays scheduled. */
export async function turnOff(api: NotificationsApi, prefs: ReminderPrefs): Promise<ReminderPrefs> {
  if (api.available) await api.cancel(MONTHLY_REMINDER_ID);
  return { ...prefs, asked: true, enabled: false };
}

/** Re-schedule the monthly reminder when the day or the words change (a new goal, a new language). */
export async function reschedule(api: NotificationsApi, prefs: ReminderPrefs, day: number, words: ReminderWords): Promise<void> {
  if (!api.available || !prefs.enabled) return;
  if ((await api.getPermission()) !== "granted") return;
  await api.scheduleMonthly(MONTHLY_REMINDER_ID, words.monthly, { day, hour: REMINDER_HOUR, minute: REMINDER_MINUTE });
}

/**
 * The app saw progress: announce the highest new milestone, once per goal. Returns the prefs to
 * keep (unchanged when nothing is due or reminders are off).
 */
export async function seeProgress(
  api: NotificationsApi,
  prefs: ReminderPrefs,
  input: { goalKey: string | null; savedUsd: number | null; targetUsd: number | null },
  words: ReminderWords,
): Promise<ReminderPrefs> {
  if (!api.available || !prefs.enabled || !input.goalKey) return prefs;
  const sent = prefs.goalKey === input.goalKey ? prefs.sent : [];
  const due = milestoneDue({ savedUsd: input.savedUsd, targetUsd: input.targetUsd, sent });
  if (!due) return prefs.goalKey === input.goalKey ? prefs : { ...prefs, sent, goalKey: input.goalKey };
  if ((await api.getPermission()) !== "granted") return prefs;
  await api.showNow(milestoneId(due.milestone), words.milestone(due.milestone));
  return { ...prefs, sent: due.sent, goalKey: input.goalKey };
}
