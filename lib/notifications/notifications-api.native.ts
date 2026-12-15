// Android (and iOS): expo-notifications, local scheduling only. No push token is ever requested and
// nothing leaves the phone. The channel is created before the permission prompt, which Android 13+
// shows only for an app that has a channel (POST_NOTIFICATIONS comes from expo-notifications' own
// manifest).
import { Platform } from "react-native";

import type { NotificationsApi, PermissionState } from "./reminder-controller";

type NotificationsModule = typeof import("expo-notifications");

/**
 * expo-notifications is a native module, first shipped in the APK after 1.0.7. An over-the-air
 * update can still reach an older APK that lacks it; loading it there throws, so it is loaded
 * inside a try and the reminders simply hide (available: false) instead of crashing the app.
 */
function loadNotifications(): NotificationsModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const module = require("expo-notifications") as NotificationsModule;
    // While the app is open, a reminder still shows as a banner (quietly: no sound, no badge).
    module.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
    });
    return module;
  } catch {
    return null;
  }
}

const loaded = loadNotifications();
// Typed as present below; every method is reached only when `available` is true.
const Notifications = loaded as NotificationsModule;

const CHANNEL_ID = "reminders";

function stateOf(status: { granted: boolean; canAskAgain: boolean }): PermissionState {
  if (status.granted) return "granted";
  return status.canAskAgain ? "undetermined" : "denied";
}

export const notificationsApi: NotificationsApi = {
  available: loaded !== null,
  async ensureChannel(name) {
    if (Platform.OS !== "android") return;
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name, importance: Notifications.AndroidImportance.DEFAULT });
  },
  async getPermission() {
    return stateOf(await Notifications.getPermissionsAsync());
  },
  async requestPermission() {
    return stateOf(await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: false } }));
  },
  async scheduleMonthly(id, content, when) {
    // One monthly reminder at a time: the old one goes before the new one is set.
    await Notifications.cancelScheduledNotificationAsync(id);
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content,
      trigger: { type: Notifications.SchedulableTriggerInputTypes.MONTHLY, day: when.day, hour: when.hour, minute: when.minute, channelId: CHANNEL_ID },
    });
  },
  async showNow(id, content) {
    await Notifications.scheduleNotificationAsync({ identifier: id, content, trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null });
  },
  async cancel(id) {
    await Notifications.cancelScheduledNotificationAsync(id);
  },
};
