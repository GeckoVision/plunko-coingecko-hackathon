import { Switch, Text, View } from "react-native";

import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { useReminders } from "@/lib/notifications/use-reminders";

/**
 * After the goal is signed: one plain question, asked once. Yes asks the phone for permission and
 * sets the monthly reminder; "Not now" closes it (the toggle on Me stays). Hidden on web.
 */
export function ReminderPrompt() {
  const t = useT();
  const R = t.copy.reminders;
  const reminders = useReminders();
  const { prefs } = reminders;
  if (!reminders.available || !prefs) return null;
  if (prefs.asked) {
    // Right after a yes: say what happened, in the same place. Otherwise the question is gone.
    if (reminders.outcome === null) return null;
    return (
      <Text accessibilityLiveRegion="polite" className="font-sans text-[13px] leading-5" style={{ color: reminders.outcome === "on" ? K.good : K.watch }}>
        {reminders.outcome === "on" ? R.on : R.denied}
      </Text>
    );
  }
  return (
    <View className="gap-2 rounded-xl border p-4" style={{ borderColor: K.border, backgroundColor: K.surface }}>
      <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{R.promptTitle}</Text>
      <Text className="font-sans text-[13px] leading-5 text-foreground">{R.promptBody(String(reminders.day))}</Text>
      <Text className="font-sans text-[12px] leading-5 text-muted">{R.local}</Text>
      <View className="flex-row gap-2">
        <Button label={R.yes} icon="notifications-outline" loading={reminders.busy} onPress={() => void reminders.turnOn()} style={{ flex: 1 }} />
        <Button label={R.later} variant="ghost" onPress={() => void reminders.turnOff()} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

/** Me tab: the same reminders as a switch, with what they do and that they stay on the phone. */
export function ReminderSettings() {
  const t = useT();
  const R = t.copy.reminders;
  const reminders = useReminders();
  const { prefs } = reminders;
  if (!reminders.available || !prefs) return null;
  const deniedNote = reminders.outcome === "denied" && !prefs.enabled;
  return (
    <Card className="gap-2">
      <Eyebrow>{R.settingsTitle}</Eyebrow>
      <View className="flex-row items-center justify-between gap-3" style={{ minHeight: 44 }}>
        <Text className="font-sans flex-1 text-[14px] leading-5 text-foreground">{R.toggle}</Text>
        <Switch
          accessibilityLabel={R.toggle}
          value={prefs.enabled}
          disabled={reminders.busy}
          onValueChange={(next) => void (next ? reminders.turnOn() : reminders.turnOff())}
          trackColor={{ true: K.accent, false: K.border }}
        />
      </View>
      <Text className="font-sans text-[12px] leading-5 text-muted">{R.settingsLine(String(reminders.day))}</Text>
      <Text className="font-sans text-[12px] leading-5 text-muted">{R.local}</Text>
      {deniedNote ? <Text className="font-sans text-[12px] leading-5" style={{ color: K.watch }}>{R.denied}</Text> : null}
    </Card>
  );
}
