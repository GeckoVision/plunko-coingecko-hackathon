// Eleven anonymous events, so Plunko can count where people stop on the path. Each one is a name,
// the surface ("app" or "web") and at most one small detail from a fixed list. Nothing else can be
// sent: no wallet address, no goal name, no amount, no id of any kind, no free text. The server
// rejects anything outside these lists and writes one count line. It keeps no database and calls
// no third party.
//
// This file is in the app's bundle: it holds the lists and the request shape only, never a server
// switch's name.

export const EVENT_SURFACES = ["app", "web"] as const;
export type EventSurface = (typeof EVENT_SURFACES)[number];

/** Every event and the only details it may carry. */
export const EVENT_DETAILS = {
  /** A goal was saved, with or without a name of its own. */
  goal_set: ["named", "unnamed"],
  /** The user reached their own number: the monthly step, or the plan on past days. */
  number_seen: ["monthly", "past_days"],
  /** A profile was chosen (9 Dec 2026: the profile ids replaced the 0/30/50 shares). */
  plan_changed: ["conservative", "balanced", "aggressive"],
  /** A wallet request ended: which kind, and how. */
  signature_result: [
    "promise_ok",
    "promise_cancelled",
    "promise_refused",
    "deposit_ok",
    "deposit_cancelled",
    "deposit_refused",
    "withdraw_ok",
    "withdraw_cancelled",
    "withdraw_refused",
  ],
  /** The landed moment was shown. */
  moment_shown: ["deposit", "withdraw", "try_in", "try_out"],
  /** A saver with a receipt opened the app again: how long after the first deposit. */
  return_open: ["day_1", "day_2_6", "day_7_29", "day_30_plus"],
  // The onboarding funnel (friction audit, 12 Dec 2026): sign-in to the first deposit.
  /** A sign-in landed, and how. */
  sign_in: ["wallet", "email", "google", "apple", "preview"],
  /** Add money opened: the first way it offered. */
  add_money_open: ["usdc"],
  /** Sign opened, with or without dollars in the wallet. */
  sign_open: ["funded", "unfunded"],
  /** A deposit landed and matched the review: the "$1 to try", the first step, or a later one. */
  deposit_signed: ["trial", "first", "next"],
  /**
   * Onboarding finished: which of the offered countries the saver picked (founder, 15 Dec 2026: the
   * app is listed worldwide, and this is how Plunko learns where savers are). Only the choice made
   * on the screen; never the phone's location, region or language.
   */
  country_chosen: ["bo", "py", "ar", "br", "other"],
} as const;

export type EventName = keyof typeof EVENT_DETAILS;
export const EVENT_NAMES = Object.freeze(Object.keys(EVENT_DETAILS) as EventName[]);
export type EventDetail<N extends EventName> = (typeof EVENT_DETAILS)[N][number];
export type PlunkoEvent = { [N in EventName]: { name: N; surface: EventSurface; detail: EventDetail<N> } }[EventName];

export type SignatureKind = "promise" | "deposit" | "withdraw";
export type SignatureOutcome = "ok" | "cancelled" | "refused";

export function signatureDetail(kind: SignatureKind, outcome: SignatureOutcome): EventDetail<"signature_result"> {
  return `${kind}_${outcome}`;
}

/** A wallet's or a guard's message as an outcome: a cancel is the user's own choice, anything else a refusal. */
export function signatureOutcome(message: string | null | undefined): Exclude<SignatureOutcome, "ok"> {
  return /cancel|declin|reject|dismiss|closed the wallet/i.test(message ?? "") ? "cancelled" : "refused";
}

/** The chosen profile as a detail; null for anything that is not one of the three. */
export function planDetail(profile: unknown): EventDetail<"plan_changed"> | null {
  return profile === "conservative" || profile === "balanced" || profile === "aggressive" ? profile : null;
}

/** Days since the first deposit as one of four buckets; null on the deposit's own day or before it. */
export function returnBucket(days: number): EventDetail<"return_open"> | null {
  if (!Number.isFinite(days) || days < 1) return null;
  if (days === 1) return "day_1";
  if (days <= 6) return "day_2_6";
  if (days <= 29) return "day_7_29";
  return "day_30_plus";
}

export function momentDetail(kind: "deposit" | "withdraw", trial: boolean): EventDetail<"moment_shown"> {
  if (trial) return kind === "deposit" ? "try_in" : "try_out";
  return kind;
}

export function depositDetail(input: { trial: boolean; first: boolean }): EventDetail<"deposit_signed"> {
  if (input.trial) return "trial";
  return input.first ? "first" : "next";
}

/** The onboarding country as a detail; null before a country is picked. */
export function countryDetail(country: "BO" | "PY" | "AR" | "BR" | "other" | null | undefined): EventDetail<"country_chosen"> | null {
  if (country === "BO") return "bo";
  if (country === "PY") return "py";
  if (country === "AR") return "ar";
  if (country === "BR") return "br";
  return country === "other" ? "other" : null;
}

export const EVENT_PATH = "/api/trpc/kobby.event";

/**
 * The one request an event makes: a POST with the three fields and nothing else. No cookies and
 * no credentials go with it, and nothing that identifies the phone or the person is in the body.
 */
export function eventRequest<N extends EventName>(
  baseUrl: string,
  name: N,
  surface: EventSurface,
  detail: EventDetail<N>,
): { url: string; init: { method: "POST"; headers: { "content-type": string }; body: string; credentials: "omit" } } {
  return {
    url: `${baseUrl.replace(/\/+$/, "")}${EVENT_PATH}`,
    init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ json: { name, surface, detail } }), credentials: "omit" },
  };
}
