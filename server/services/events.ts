import { z } from "zod";

import { EVENT_DETAILS, EVENT_SURFACES, type EventName, type PlunkoEvent } from "../../shared/events";

/**
 * Plunko's ten anonymous events: counts of where people stop on the path. One structured log line
 * per event and nothing else: no database, no third party, no cookie. The line holds the event's
 * name, the surface, one detail from a fixed list and the UTC day. Never a wallet address, a goal
 * name, an amount, an id, an IP address or a user agent: this module is never handed the request.
 *
 * KOBBY_EVENTS_ENABLED is the switch: on only when it is exactly "on". Unset or anything else is
 * off, and then nothing is written.
 */
export type EventsEnv = Readonly<Record<string, string | undefined>>;

export function eventsEnabled(env: EventsEnv = process.env): boolean {
  return env.KOBBY_EVENTS_ENABLED === "on";
}

const surface = z.enum(EVENT_SURFACES);

/** One strict object per event: an extra field, an unknown name or a detail off the list is rejected. */
function shape<N extends EventName>(name: N) {
  return z.object({ name: z.literal(name), surface, detail: z.enum(EVENT_DETAILS[name]) }).strict();
}

export const eventInputSchema = z.discriminatedUnion("name", [
  shape("goal_set"),
  shape("number_seen"),
  shape("plan_changed"),
  shape("signature_result"),
  shape("moment_shown"),
  shape("return_open"),
  shape("sign_in"),
  shape("add_money_open"),
  shape("sign_open"),
  shape("deposit_signed"),
  shape("country_chosen"),
]);

/** The keys a log line may hold, in order. */
export const EVENT_LOG_KEYS = Object.freeze(["plunko_event", "surface", "detail", "day"] as const);

/** `{"plunko_event":"goal_set","surface":"app","detail":"named","day":"2026-12-09"}` */
export function eventLogLine(event: PlunkoEvent, now: Date = new Date()): string {
  return JSON.stringify({ plunko_event: event.name, surface: event.surface, detail: event.detail, day: now.toISOString().slice(0, 10) });
}

export type EventDeps = { env: EventsEnv; log: (line: string) => void; now: () => Date };

export function eventDeps(): EventDeps {
  return { env: process.env, log: (line) => console.log(line), now: () => new Date() };
}

/** Writes the one line when the switch is on. The answer says only whether it was counted. */
export function recordEvent(event: PlunkoEvent, deps: EventDeps = eventDeps()): { counted: boolean } {
  if (!eventsEnabled(deps.env)) return { counted: false };
  deps.log(eventLogLine(event, deps.now()));
  return { counted: true };
}
