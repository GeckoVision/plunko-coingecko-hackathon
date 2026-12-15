// The client side of Plunko's six anonymous events (shared/events.ts). Fire and forget: the call
// never waits, never throws and never shows anything, so a failed count cannot touch the path.
// It sends the event's name, "app" or "web", and one detail from a fixed list. Never a wallet
// address, a goal name, an amount or an id.
import { Platform } from "react-native";

import { getApiBaseUrl } from "@/constants/api";
import { eventRequest, type EventDetail, type EventName } from "@/shared/events";

export function track<N extends EventName>(name: N, detail: EventDetail<N>): void {
  try {
    const { url, init } = eventRequest(getApiBaseUrl(), name, Platform.OS === "web" ? "web" : "app", detail);
    void fetch(url, init).catch(() => undefined);
  } catch {
    // Counting is optional. Nothing to do.
  }
}

const once = new Set<string>();

/** The same, at most one time per app start for a given key (a screen that renders many times). */
export function trackOnce<N extends EventName>(key: string, name: N, detail: EventDetail<N>): void {
  if (once.has(key)) return;
  once.add(key);
  track(name, detail);
}
