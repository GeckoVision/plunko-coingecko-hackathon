// The weekly market brief's shape: a few topics, each a title and a short summary Plunko wrote in
// every language, and the sources it was written from (titles as published, never translated).
// One file per week in this folder, registered in index.ts; the newest week_of wins.
import type { Locale } from "../i18n/locale";

export type BriefSource = {
  /** As published, in the publisher's language. */
  title: string;
  publisher: string;
  /** YYYY-MM-DD, or null when the page carries no date. */
  date: string | null;
  url: string;
};

export type BriefTopic = {
  id: string;
  title: Readonly<Record<Locale, string>>;
  summary: Readonly<Record<Locale, string>>;
  sources: readonly BriefSource[];
};

export type MarketBrief = {
  /** YYYY-MM-DD: the week the brief covers. */
  week_of: string;
  /** When the sources were read (ISO). */
  read_at: string;
  /** The Gecko data run the brief was built from. */
  gecko_run_id: string;
  topics: readonly BriefTopic[];
};
