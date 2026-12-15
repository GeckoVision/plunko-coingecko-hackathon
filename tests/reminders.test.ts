// Local reminders (expo-notifications, scheduled on the phone only), run against a fake API.
import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MONTHLY_REMINDER_ID, milestoneDue, parseReminderPrefs, reminderDay, DEFAULT_PREFS, type ReminderPrefs } from "../shared/reminders";
import { reschedule, seeProgress, turnOff, turnOn, type NotificationsApi, type PermissionState, type ReminderWords } from "../lib/notifications/reminder-controller";
import { copyFor } from "../shared/i18n/catalog";

const read = (file: string) => readFileSync(file, "utf8");
const words: ReminderWords = {
  channel: "Reminders",
  monthly: { title: "Time for this month's deposit", body: "One more step toward a phone." },
  milestone: (m) => ({ title: `You reached ${m}%`, body: "Keep going." }),
};

function fakeApi(permission: { now: PermissionState; afterAsk: PermissionState }, available = true) {
  const calls: string[] = [];
  const scheduled = new Map<string, unknown>();
  const shown: string[] = [];
  let state = permission.now;
  const api: NotificationsApi = {
    available,
    ensureChannel: async (name) => void calls.push(`channel:${name}`),
    getPermission: async () => {
      calls.push("get");
      return state;
    },
    requestPermission: async () => {
      calls.push("request");
      state = permission.afterAsk;
      return state;
    },
    scheduleMonthly: async (id, content, when) => {
      calls.push(`monthly:${when.day}@${when.hour}:${when.minute}`);
      scheduled.set(id, content);
    },
    showNow: async (id) => void shown.push(id),
    cancel: async (id) => {
      calls.push(`cancel:${id}`);
      scheduled.delete(id);
    },
  };
  return { api, calls, scheduled, shown };
}

const fresh = (): ReminderPrefs => ({ ...DEFAULT_PREFS, sent: [] });

describe("turning reminders on and off", () => {
  it("creates the channel before asking (Android 13+), asks once, then schedules one monthly reminder at 10:00", async () => {
    const { api, calls, scheduled } = fakeApi({ now: "undetermined", afterAsk: "granted" });
    const prefs = await turnOn(api, fresh(), 12, words);
    expect(prefs).toMatchObject({ enabled: true, asked: true });
    expect(calls).toEqual(["channel:Reminders", "get", "request", "monthly:12@10:0"]);
    expect([...scheduled.keys()]).toEqual([MONTHLY_REMINDER_ID]);
  });

  it("a refusal schedules nothing and is remembered as answered", async () => {
    const { api, scheduled } = fakeApi({ now: "undetermined", afterAsk: "denied" });
    expect(await turnOn(api, fresh(), 12, words)).toMatchObject({ enabled: false, asked: true });
    expect(scheduled.size).toBe(0);
  });

  it("off cancels the monthly reminder; web (no API) does nothing", async () => {
    const { api, calls } = fakeApi({ now: "granted", afterAsk: "granted" });
    expect(await turnOff(api, { ...fresh(), enabled: true })).toMatchObject({ enabled: false, asked: true });
    expect(calls).toEqual([`cancel:${MONTHLY_REMINDER_ID}`]);
    const web = fakeApi({ now: "granted", afterAsk: "granted" }, false);
    expect(await turnOn(web.api, fresh(), 3, words)).toMatchObject({ enabled: false });
    expect(web.calls).toEqual([]);
  });

  it("reschedules only while on and allowed", async () => {
    const on = fakeApi({ now: "granted", afterAsk: "granted" });
    await reschedule(on.api, { ...fresh(), enabled: true }, 5, words);
    expect(on.calls).toContain("monthly:5@10:0");
    const off = fakeApi({ now: "granted", afterAsk: "granted" });
    await reschedule(off.api, fresh(), 5, words);
    expect(off.calls).toEqual([]);
  });
});

describe("milestones", () => {
  it("announces the highest new milestone once, and lower ones passed on the way are marked", () => {
    expect(milestoneDue({ savedUsd: 10, targetUsd: 100, sent: [] })).toBeNull();
    expect(milestoneDue({ savedUsd: 25, targetUsd: 100, sent: [] })).toEqual({ milestone: 25, sent: [25] });
    expect(milestoneDue({ savedUsd: 80, targetUsd: 100, sent: [25] })).toEqual({ milestone: 75, sent: [25, 50, 75] });
    expect(milestoneDue({ savedUsd: 80, targetUsd: 100, sent: [25, 50, 75] })).toBeNull();
    expect(milestoneDue({ savedUsd: 100, targetUsd: 100, sent: [25, 50, 75] })).toEqual({ milestone: 100, sent: [25, 50, 75, 100] });
    expect(milestoneDue({ savedUsd: null, targetUsd: 100, sent: [] })).toBeNull();
  });

  it("shows one note when the app sees progress, never twice, and starts over for a new goal", async () => {
    const { api, shown } = fakeApi({ now: "granted", afterAsk: "granted" });
    let prefs: ReminderPrefs = { ...fresh(), enabled: true, asked: true };
    prefs = await seeProgress(api, prefs, { goalKey: "phone|600", savedUsd: 160, targetUsd: 600 }, words);
    prefs = await seeProgress(api, prefs, { goalKey: "phone|600", savedUsd: 170, targetUsd: 600 }, words);
    expect(shown).toEqual(["plunko-milestone-25"]);
    prefs = await seeProgress(api, prefs, { goalKey: "trip|1000", savedUsd: 300, targetUsd: 1000 }, words);
    expect(shown).toEqual(["plunko-milestone-25", "plunko-milestone-25"]);
    expect(prefs.goalKey).toBe("trip|1000");
  });

  it("stays quiet while reminders are off", async () => {
    const { api, shown } = fakeApi({ now: "granted", afterAsk: "granted" });
    await seeProgress(api, fresh(), { goalKey: "g", savedUsd: 600, targetUsd: 600 }, words);
    expect(shown).toEqual([]);
  });
});

describe("the reminder day and the saved choice", () => {
  it("fires on the first deposit's day, else the signed goal's, else today, never after the 28th", () => {
    expect(reminderDay(["2026-11-12", "2026-10-03T10:00:00Z"], new Date(2026, 11, 13))).toBe(12);
    expect(reminderDay([null, "2026-10-31T10:00:00Z"], new Date(2026, 11, 13))).toBe(28);
    expect(reminderDay([null, null], new Date(2026, 11, 13))).toBe(13);
  });

  it("reads a stored choice defensively", () => {
    expect(parseReminderPrefs('{"enabled":true,"asked":true,"sent":[50,25,25,33],"goalKey":"g"}')).toEqual({ enabled: true, asked: true, sent: [25, 50], goalKey: "g" });
    expect(parseReminderPrefs("not json")).toEqual({ enabled: false, asked: false, sent: [], goalKey: null });
  });
});

describe("local only, opt-in, and told plainly", () => {
  it("never asks for a push token or calls a server", () => {
    for (const file of ["lib/notifications/notifications-api.native.ts", "lib/notifications/reminder-controller.ts", "lib/notifications/use-reminders.ts", "shared/reminders.ts"]) {
      expect(read(file), file).not.toMatch(/getExpoPushTokenAsync|getDevicePushTokenAsync|trpc|fetch\(/);
    }
  });

  it("an older APK without the native module hides the reminders instead of crashing", () => {
    const native = read("lib/notifications/notifications-api.native.ts");
    expect(native).toMatch(/try \{\s*\/\/ eslint-disable-next-line @typescript-eslint\/no-require-imports\s*const module = require\("expo-notifications"\)/);
    expect(native).toMatch(/available: loaded !== null/);
  });

  it("asks after the goal is signed, with a switch on the Me tab", () => {
    expect(read("components/kobby/goal-commitment.tsx")).toMatch(/<ReminderPrompt \/>/);
    expect(read("app/(tabs)/me.tsx")).toMatch(/<ReminderSettings \/>/);
    expect(read("app/(tabs)/index.tsx")).toMatch(/<MilestoneWatcher savedUsd=\{progress\.saved\} \/>/);
  });

  it("says in every language that the reminders stay on the phone", () => {
    // Price news (15 Dec 2026) reads public prices, so the line says so: nothing about the saver goes out.
    expect(copyFor("en").reminders.local).toBe("The reminders are set on this phone. For price news the phone reads public prices; nothing about you is sent.");
    expect(copyFor("pt-BR").reminders.local).toMatch(/neste aparelho.*nada sobre você é enviado/);
    expect(copyFor("es").reminders.local).toMatch(/en este teléfono.*no se envía nada sobre ti/);
  });

  it("the app config adds the plugin and names the notification permissions", () => {
    const config = read("app.config.ts");
    expect(config).toMatch(/\["expo-notifications", \{ icon: "\.\/assets\/images\/notification-icon\.png", color: "#[0-9A-F]{6}" \}\]/);
    expect(existsSync(new URL("../assets/images/notification-icon.png", import.meta.url))).toBe(true);
    expect(config).toMatch(/"POST_NOTIFICATIONS"/);
    expect(JSON.parse(read("package.json")).dependencies["expo-notifications"]).toBe("~58.1.11");
  });

  it("the Privacy page no longer says the app asks only for internet access, and describes the reminders", () => {
    const privacy = read("site/privacy/index.html");
    expect(privacy).not.toMatch(/asks only for internet access/);
    expect(privacy).toMatch(/for notifications, only if you turn reminders on/);
    expect(privacy).toMatch(/Nothing about them is sent to our server or to anyone else, and there is no push service\./);
    expect(privacy).toMatch(/That request carries your currency and nothing else about you: no wallet, no account, no device token\./);
    expect(privacy).toMatch(/Seeker Genesis Token/);
  });
});

describe("Delete my data", () => {
  it("cancels the scheduled reminder too", async () => {
    const { deleteEverything } = await import("../lib/state/reset");
    const cancelled: string[] = [];
    await deleteEverything({
      storage: { getAllKeys: async () => ["kobby:reminders:v1"], multiRemove: async () => undefined },
      signOut: () => undefined,
      disconnect: () => undefined,
      clearCache: () => undefined,
      cancelReminders: () => void cancelled.push(MONTHLY_REMINDER_ID),
    });
    expect(cancelled).toEqual([MONTHLY_REMINDER_ID]);
    expect(read("app/(tabs)/me.tsx")).toMatch(/cancelReminders: \(\) => notificationsApi\.cancel\(MONTHLY_REMINDER_ID\)/);
  });
});
