// Local reminders (Dec 2026): a monthly "time for this month's deposit" on the goal's day, and a
// note when the saver reaches 25, 50, 75 and 100% of the goal. Everything is scheduled on the
// phone with expo-notifications; no push server, nothing sent anywhere. Pure, no React, no I/O:
// lib/notifications/reminder-controller.ts runs it against the real (or a fake) notification API.

export const REMINDER_PREFS_KEY = "kobby:reminders:v1";
export const MONTHLY_REMINDER_ID = "plunko-monthly-deposit";
export const MILESTONES = [25, 50, 75, 100] as const;
export type Milestone = (typeof MILESTONES)[number];
/** The monthly reminder's time, on the phone's clock. */
export const REMINDER_HOUR = 10;
export const REMINDER_MINUTE = 0;

export type ReminderPrefs = {
  /** The saver said yes and the phone allowed notifications. */
  enabled: boolean;
  /** The opt-in prompt was answered (yes or not now): it is not shown again. */
  asked: boolean;
  /** Milestones already announced for `goalKey`. */
  sent: Milestone[];
  /** The goal the milestones belong to; a new goal starts them over. */
  goalKey: string | null;
};

export const DEFAULT_PREFS: ReminderPrefs = Object.freeze({ enabled: false, asked: false, sent: [], goalKey: null }) as ReminderPrefs;

export function parseReminderPrefs(raw: string | null | undefined): ReminderPrefs {
  if (!raw) return { ...DEFAULT_PREFS, sent: [] };
  try {
    const value = JSON.parse(raw) as Partial<ReminderPrefs>;
    const sent = Array.isArray(value.sent) ? value.sent.filter((m): m is Milestone => (MILESTONES as readonly number[]).includes(m as number)) : [];
    return { enabled: value.enabled === true, asked: value.asked === true, sent: [...new Set(sent)].sort((a, b) => a - b), goalKey: typeof value.goalKey === "string" ? value.goalKey : null };
  } catch {
    return { ...DEFAULT_PREFS, sent: [] };
  }
}

/**
 * The day of the month the reminder fires: the day of the first deposit, else the day the goal
 * was signed, else today. Capped at 28 so it fires in every month, February included.
 */
export function reminderDay(days: readonly (string | null | undefined)[], today: Date): number {
  for (const day of days) {
    const match = typeof day === "string" ? /^\d{4}-\d{2}-(\d{2})/.exec(day) : null;
    if (match) return Math.min(28, Math.max(1, Number(match[1])));
  }
  return Math.min(28, today.getDate());
}

/**
 * The highest milestone the saver has reached that was not announced yet, or null. Only one
 * notification per change, so a first reading at 80% says 75%, not three notes at once. Lower
 * milestones passed on the way are marked as sent with it.
 */
export function milestoneDue(input: { savedUsd: number | null; targetUsd: number | null; sent: readonly Milestone[] }): { milestone: Milestone; sent: Milestone[] } | null {
  const { savedUsd, targetUsd } = input;
  if (savedUsd === null || targetUsd === null || !(targetUsd > 0) || !Number.isFinite(savedUsd)) return null;
  const pct = (savedUsd / targetUsd) * 100 + 1e-9;
  const reached = MILESTONES.filter((m) => pct >= m);
  const top = reached[reached.length - 1];
  if (top === undefined || input.sent.includes(top)) return null;
  return { milestone: top, sent: [...new Set([...input.sent, ...reached])].sort((a, b) => a - b) };
}

export function milestoneId(milestone: Milestone): string {
  return `plunko-milestone-${milestone}`;
}
