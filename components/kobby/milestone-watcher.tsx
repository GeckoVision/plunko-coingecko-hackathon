import { useEffect } from "react";

import { useReminders } from "@/lib/notifications/use-reminders";

/**
 * Renders nothing. When the goal home reads new progress, it lets the reminders announce a
 * milestone (25, 50, 75, 100%) once, on this phone. Off unless the saver turned reminders on.
 */
export function MilestoneWatcher({ savedUsd }: { savedUsd: number | null }) {
  const reminders = useReminders();
  const enabled = reminders.prefs?.enabled === true;
  useEffect(() => {
    if (enabled && savedUsd !== null) void reminders.seeProgress(savedUsd);
    // Only a new reading or a change of the switch: seeProgress itself is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedUsd, enabled]);
  return null;
}
