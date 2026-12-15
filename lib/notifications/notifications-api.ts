// Web: no reminders. The web app has no background scheduler, so the prompt and the toggle hide
// (available: false) and every call is a no-op. Android uses notifications-api.native.ts.
import type { NotificationsApi } from "./reminder-controller";

export const notificationsApi: NotificationsApi = {
  available: false,
  ensureChannel: async () => undefined,
  getPermission: async () => "denied",
  requestPermission: async () => "denied",
  scheduleMonthly: async () => undefined,
  showNow: async () => undefined,
  cancel: async () => undefined,
};
