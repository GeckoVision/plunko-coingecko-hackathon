import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import { useCopy } from "@/lib/i18n/use-copy";
import { readLastMethod, type LastMethod } from "@/lib/state/last-method";

/** The way in used last on this device, read once (lib/state/last-method.ts); null until read or when none. */
export function useLastMethod(): LastMethod | null {
  const [last, setLast] = useState<LastMethod | null>(null);
  useEffect(() => {
    let alive = true;
    void readLastMethod(AsyncStorage).then((method) => {
      if (alive) setLast(method);
    });
    return () => {
      alive = false;
    };
  }, []);
  return last;
}

/**
 * "Last time: Google" next to the button for the way in used last on this device. Google and email
 * open different CDP accounts unless linked (founder, 12 Dec 2026), so the hint keeps a returning
 * saver on the account that holds their money. Renders nothing for any other way in.
 */
export function LastMethodHint({ method, last }: { method: LastMethod; last: LastMethod | null }) {
  const words = useCopy().account;
  if (last !== method) return null;
  return (
    <Text className="font-sans text-xs font-semibold text-foreground" accessibilityLiveRegion="polite">
      {words.lastTime(words.lastWay[method])}
    </Text>
  );
}
