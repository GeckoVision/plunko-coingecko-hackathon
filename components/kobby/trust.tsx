// Trust and disclosure pieces shared by the simulators, the check screens and the signing
// reviews: a visible one-line trust badge, a collapsed drawer for the plumbing (raw endpoints,
// DLMM shapes, bins), the CoinGecko attribution for real price windows, and the line every
// signing screen carries. Copy lives in shared/trust-copy.ts so tests can read it.
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View } from "react-native";

import { K, TonePill } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import type { Tone } from "@/shared/kobby";
import { COINGECKO_LOGO_CREDIT, DATA_SOURCES, creditGroups, type DataSourceId } from "@/shared/attribution";
import { HISTORY_WINDOWS, windowRange, type HistoryWindowId } from "@/shared/sol-history";
import { PLUNKO_FEE_BPS } from "@/lib/wallet/phone-policy";
import { formatAmount } from "@/shared/i18n/format";
import { feeExampleLine, trustBadgeLine, zeroFeeLine, type OutcomeRow, type Verdict } from "@/shared/trust-copy";

/**
 * "Data provided by CoinGecko" (or several sources), and "On-chain data provided by
 * GeckoTerminal" for CoinGecko's on-chain endpoints, each name linked to its site: the one
 * attribution every screen uses, per CoinGecko's attribution guide. One credit per data block,
 * next to the data. Each link is a 44 pt target.
 */
export function DataCredits({ sources, detail }: { sources: readonly DataSourceId[]; detail?: string | null }) {
  const t = useT();
  const groups = creditGroups(sources, t);
  if (groups.length === 0) return null;
  return (
    <View className="flex-row flex-wrap items-center">
      <Ionicons name="information-circle-outline" size={14} color={K.secondary} style={{ marginRight: 6 }} />
      {groups.map((group, groupIndex) => (
        <View key={group.lead} className="flex-row flex-wrap items-center">
          <Text className="font-sans text-[12px] leading-5 text-muted">{`${groupIndex > 0 ? group.sep : ""}${group.lead} `}</Text>
          {group.ids.map((id, index) => (
            <View key={id} className="flex-row items-center">
              {index > 0 ? (
                <Text className="font-sans text-[12px] leading-5 text-muted" accessibilityElementsHidden importantForAccessibility="no">
                  {" · "}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`${group.lead} ${DATA_SOURCES[id].name}. ${t.copy.home.credits.opens(DATA_SOURCES[id].url.replace(/^https:\/\/(www\.)?/, "").replace(/\?.*$/, ""))}`}
                onPress={() => void Linking.openURL(DATA_SOURCES[id].url)}
                hitSlop={{ top: 4, bottom: 4, left: 6, right: 6 }}
                style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
              >
                <Text className="font-sans text-[12px] leading-5 text-primary underline">{DATA_SOURCES[id].name}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ))}
      {/* On its own line: a separator dot here would start the line whenever the credit wrapped. */}
      {detail ? <Text className="font-sans w-full pl-5 text-[12px] leading-5 text-muted">{detail.charAt(0).toUpperCase() + detail.slice(1)}</Text> : null}
    </View>
  );
}

/** The official CoinGecko combination mark for light backgrounds (dark logotype), from CoinGecko's Brand Kit. */
const COINGECKO_LOGO = require("@/assets/images/attribution/coingecko-lockup-light-bg.png");
/** The Brand Kit's minimum on screen is 120 px wide; the file is 1000 x 219. */
const LOGO_WIDTH = 120;
const LOGO_HEIGHT = Math.round((LOGO_WIDTH * 219) / 1000);
/** Clear space of one "o" of the logotype, about 7% of the logo's width. */
const LOGO_CLEAR = 9;

/**
 * The logo attribution from CoinGecko's guide: "Price data provided by" next to CoinGecko's
 * official logo, the whole row one link (44 pt) to coingecko.com with the UTM tag. One per data
 * block, directly under the CoinGecko number it credits; compact places keep DataCredits.
 */
export function CoinGeckoAttribution({ detail }: { detail?: string | null }) {
  const t = useT();
  const CREDITS = t.copy.home.credits;
  return (
    <View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${CREDITS.priceBy} CoinGecko`}
        accessibilityHint={CREDITS.opens("coingecko.com")}
        onPress={() => void Linking.openURL(COINGECKO_LOGO_CREDIT.url)}
        style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}
      >
        <Text className="font-sans text-[12px] leading-5 text-muted">{CREDITS.priceBy}</Text>
        <Image
          source={COINGECKO_LOGO}
          style={{ width: LOGO_WIDTH, height: LOGO_HEIGHT, margin: LOGO_CLEAR }}
          contentFit="contain"
          accessible={false}
        />
      </Pressable>
      {detail ? <Text className="font-sans text-[12px] leading-5 text-muted">{detail.charAt(0).toUpperCase() + detail.slice(1)}</Text> : null}
    </View>
  );
}

/**
 * The credit under a backtest chart: CoinGecko's logo credit when the run used a CoinGecko price
 * (USDC, SOL, JitoSOL), then the other sources it used (Kamino's vault growth, Banco Central)
 * as text. Only the sources the run really used, so nothing is credited for another's data.
 */
export function BacktestCredits({ sources, detail }: { sources: readonly DataSourceId[]; detail?: string | null }) {
  const others = sources.filter((id) => id !== "coingecko");
  const coingecko = sources.includes("coingecko");
  return (
    <View>
      {coingecko ? <CoinGeckoAttribution detail={others.length === 0 ? detail : null} /> : null}
      {others.length > 0 ? <DataCredits sources={others} detail={detail} /> : null}
    </View>
  );
}

/**
 * "Real SOL prices, Jul 18 to Aug 16, 2026" and CoinGecko's logo credit: the Jar and the strategy
 * replays run on CoinGecko's SOL daily closes (the bundled snapshot in shared/data/drop-replays.json).
 */
export function HistoryAttribution({ windowId }: { windowId: HistoryWindowId }) {
  return (
    <View>
      <View className="flex-row flex-wrap items-center gap-x-1">
        <Ionicons name="calendar-outline" size={13} color={K.secondary} />
        <Text className="font-sans text-xs text-muted">Real SOL prices, {windowRange(HISTORY_WINDOWS[windowId])}</Text>
      </View>
      <CoinGeckoAttribution />
    </View>
  );
}

/** The always-visible trust badge that stands in for the raw source list. */
export function TrustLine({ text }: { text?: string }) {
  const t = useT();
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons name="shield-checkmark-outline" size={14} color={K.accentText} />
      <Text className="font-sans flex-1 text-xs text-foreground">{text ?? t.copy.home.trust.verified}</Text>
    </View>
  );
}

/**
 * The trust badge: one line and a lock on every path screen, in place of a legal paragraph. A tap
 * opens the longer text (who suggests, who decides, the fees Plunko does not charge), plus any
 * screen's own notes passed as `more`. The whole row is one 44 pt target.
 */
export function TrustBadge({ more }: { more?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const TRUST = t.copy.home.trust;
  const line = trustBadgeLine(PLUNKO_FEE_BPS, t);
  return (
    <View className="rounded-2xl border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${line} ${TRUST.badgeOpen}.`}
        onPress={() => setOpen((v) => !v)}
        className="flex-row items-center gap-2 px-4"
        style={{ minHeight: 48 }}
      >
        <Ionicons name="lock-closed-outline" size={16} color={K.accentText} />
        <Text className="font-sans flex-1 py-2 text-[13px] leading-5 text-foreground">{line}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={K.secondary} />
      </Pressable>
      {open ? (
        <View className="gap-1 px-4 pb-4" accessibilityLiveRegion="polite">
          <Text className="font-sans text-xs leading-5 text-muted">{TRUST.badgeMore}</Text>
          <Text className="font-sans text-xs leading-5 text-muted">{feeExampleLine((usd) => formatAmount(usd, "USD", t.locale), t)}</Text>
          {more?.map((text) => (
            <Text key={text} className="font-sans text-xs leading-5 text-muted">
              {text}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A collapsed drawer: closed by default, so plumbing and jargon stay out of the main flow. */
export function AdvancedDisclosure({
  title: given,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const title = given ?? t.copy.home.trust.advanced;
  return (
    <View className="rounded-2xl border border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        onPress={() => setOpen((v) => !v)}
        className="flex-row items-center gap-2 p-4"
      >
        <Ionicons name={open ? "chevron-down" : "chevron-forward"} size={16} color={K.secondary} />
        <Text className="flex-1 text-sm font-semibold text-foreground">{title}</Text>
      </Pressable>
      {open ? <View className="gap-3 px-4 pb-4">{children}</View> : null}
    </View>
  );
}

const VERDICT_ICON: Record<Verdict["level"], "checkmark-circle-outline" | "alert-circle-outline" | "warning-outline" | "help-circle-outline"> = {
  // A check mark, not a shield: "fits your goal" is not "protected".
  conservative: "checkmark-circle-outline",
  moderate: "alert-circle-outline",
  high: "warning-outline",
  unknown: "help-circle-outline",
};

/** The plain-English verdict at the top of a check screen. */
export function VerdictBanner({ verdict }: { verdict: Verdict }) {
  const strong = verdict.level === "high";
  return (
    <View
      accessibilityRole="summary"
      className="gap-1 rounded-2xl border p-4"
      style={{
        backgroundColor: strong ? K.surface2 : K.accentSoft,
        borderColor: strong ? K.destructive : K.accentLine,
      }}
    >
      <View className="flex-row items-center gap-2">
        <Ionicons name={VERDICT_ICON[verdict.level]} size={18} color={strong ? K.destructive : K.infoText} />
        <Text className="font-display text-lg text-foreground">{verdict.title}</Text>
      </View>
      <Text className="font-sans text-sm leading-5 text-foreground">{verdict.body}</Text>
    </View>
  );
}

/**
 * The line every signing review carries, plus the app fee: "$0" when the code says it is zero, or
 * a withdrawal's earnings fee with its amount (`feeLine`, from withdrawFeeLine in shared/buy.ts).
 */
export function SignerLine({ feeBps, feeLine }: { feeBps: number | null; feeLine?: string | null }) {
  const t = useT();
  const fee = feeLine !== undefined ? feeLine : feeBps !== null ? zeroFeeLine(feeBps, t) : null;
  return (
    <View className="gap-1 rounded-2xl border border-border p-3">
      <View className="flex-row items-start gap-2">
        <Ionicons name="key-outline" size={14} color={K.accentText} style={{ marginTop: 2 }} />
        <Text className="font-sans flex-1 text-xs leading-5 text-foreground">{t.copy.home.trust.signer}</Text>
      </View>
      {fee ? <Text className="font-sans pl-6 text-xs text-foreground">{fee}</Text> : null}
    </View>
  );
}

const ANSWER_TONE: Record<OutcomeRow["tone"], Tone> = { good: "good", watch: "watch", info: "info", unknown: "unknown" };

/** A plain question, its short answer and one line of detail (token checks and plan parts). */
type QuestionRow = { key: string; question: string; answer: string; tone: OutcomeRow["tone"]; detail: string };

/** The technical checks as plain questions with a Yes/No answer. */
export function OutcomeList({ rows }: { rows: readonly QuestionRow[] }) {
  return (
    <View>
      {rows.map((row, i) => (
        <View key={row.key} className={i === 0 ? "py-3" : "border-t border-border py-3"}>
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-sm font-semibold text-foreground">{row.question}</Text>
            <TonePill tone={ANSWER_TONE[row.tone]} compact>
              {row.answer}
            </TonePill>
          </View>
          <Text className="font-sans mt-1 text-xs leading-5 text-muted">{row.detail}</Text>
        </View>
      ))}
    </View>
  );
}
