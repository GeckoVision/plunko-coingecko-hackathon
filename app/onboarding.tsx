import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { DollarsVsLocalCompact } from "@/components/kobby/dollars-vs-local";
import { LanguageSwitch } from "@/components/kobby/language-switch";
import { Chip } from "@/components/kobby/learn-ui";
import { LegalLinks } from "@/components/kobby/legal-links";
import { MonthsQuestion } from "@/components/kobby/months-question";
import { PathStep } from "@/components/kobby/plan-ui";
import { AdvancedDisclosure, TrustBadge } from "@/components/kobby/trust";
import { BackButton, Button, Card, K, Mascot, Wordmark } from "@/components/kobby/ui";
import { OptionCard } from "@/components/kobby/option-card";
import { ScreenContainer } from "@/components/screen-container";
import { FONT } from "@/lib/font-names";
import { safeNext } from "@/lib/navigation";
import { track, trackOnce } from "@/lib/data/events";
import { countryDetail } from "@/shared/events";
import { useCopy, useT } from "@/lib/i18n/use-copy";
import { clearDeleted, wasJustDeleted } from "@/lib/state/reset";
import { useSession } from "@/lib/state/session";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { DREAM_PRESETS, interestLine, splitRate90dPct } from "@/shared/dream";
import {
  COUNTRIES,
  countryCurrency,
  entryChoices,
  fromDollars,
  monthlyHeadline,
  monthlyLocalLine,
  officialRateNote,
  rateCodeFor,
  rateLine,
  type CountryId,
  type UsdcRate,
} from "@/shared/country";
import { fxCurrencyFor } from "@/shared/fx";
import { AMOUNT_COPY, amountGate, switchEntryAmount, type RateBook } from "@/shared/goal-amount";
import { GOAL_KINDS, LOCAL_CURRENCIES, addMonths, monthLabel, monthlyAmount, type GoalKind, type LocalCurrency } from "@/shared/goals";
import { formatAmount, formatMoney as formatLocal } from "@/shared/i18n/format";
import {
  EMPTY_DRAFT,
  HOW_IT_WORKS as HOW_IT_WORKS_EN,
  MONTH_CHIPS,
  ONBOARDING_COPY as ONBOARDING_EN,
  cleanGoalName,
  draftMonths,
  isSeekerDevice,
  parseTarget,
  previousStage,
  showSeekerNote,
  stageFromParam,
  LAST_STAGE,
  type OnboardingDraft,
  type OnboardingStage,
} from "@/shared/onboarding";
import { PLAN_ROUTES } from "@/shared/plan";
import { profileSplit, suggestedProfile } from "@/shared/profiles";

// The quickstart (founder, 9 Dec 2026 evening; to the wireframes 11 Dec 2026). Screen 0, the
// welcome: three cards with the mascot, one at a time, skippable. Screen 1, "Where do you save?":
// the country picks the local currency, kept on this phone. Screen 2, the goal as option cards,
// each with a line and a suggested date. Screen 3, how much and by when, in dollars and the local
// currency at a dated CoinGecko rate. Then "Choose a plan". No wallet, no feeling question. The
// screen lives in the URL (?q=2) and the answers in the store, so a reload keeps both and the
// browser's Back steps back.

// The goal is kept in dollars: the savings are USDC. The local currency is shown next to it.
const GOAL_CURRENCY = "USD" as const;

/** The onboarding words in the screen's language; the welcome cards keep their icons. */
function useOnboardingCopy() {
  const words = useCopy().onboarding;
  const HOW_IT_WORKS = HOW_IT_WORKS_EN.map((card, i) => ({ ...card, ...words.howItWorks[i] }));
  return { COPY: words, HOW_IT_WORKS };
}

function HowItWorks({ onStart }: { onStart: () => void }) {
  const { COPY, HOW_IT_WORKS } = useOnboardingCopy();
  const copy = useCopy();
  const wallet = useWallet();
  // A wallet browser (Phantom, Solflare) injects its wallet; Plunko notices it and asks nothing.
  const walletFound = Platform.OS === "web" && wallet.mode === "wallet";
  // The Seed Vault line only for a Seeker signed in with its wallet app, never for Google or email.
  const { session } = useSession();
  const seekerNote = showSeekerNote(isSeekerDevice(Platform.OS, Platform.constants as Record<string, unknown>), session?.method);
  // Right after "Delete my data": say what was done, once, where the user lands.
  const [deleted] = useState(() => wasJustDeleted());
  const [index, setIndex] = useState(0);
  const card = HOW_IT_WORKS[index];
  const last = index === HOW_IT_WORKS.length - 1;
  return (
    <View className="flex-1 gap-4">
      <Wordmark />
      {deleted ? (
        <View className="rounded-xl border border-border p-4" accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Text className="font-sans text-[14px] leading-6 text-foreground">{copy.me.deleted}</Text>
        </View>
      ) : null}
      <Text accessibilityRole="header" className="font-display text-[34px] leading-[40px] text-foreground">
        {COPY.howTitle}
      </Text>
      <Card>
        <View className="items-center gap-4 py-2" accessibilityLiveRegion="polite">
          <Mascot size={96} />
          <View
            className="items-center justify-center rounded-full"
            style={{ width: 48, height: 48, backgroundColor: K.accentSoft }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Ionicons name={card.icon} size={24} color={K.accentText} />
          </View>
          <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
            {COPY.counter(index + 1, HOW_IT_WORKS.length)}
          </Text>
          <Text accessibilityRole="header" className="font-display text-center text-[24px] leading-[30px] text-foreground">
            {card.line}
          </Text>
          <Text className="font-sans text-center text-[15px] leading-6 text-muted">{card.body}</Text>
        </View>
      </Card>
      {/* Where the user is in the three cards; a dot is also a way back to a card already seen. */}
      <View className="flex-row justify-center gap-2" accessibilityRole="tablist">
        {HOW_IT_WORKS.map((c, i) => (
          <Pressable
            key={c.line}
            onPress={() => setIndex(i)}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === index }}
            accessibilityLabel={COPY.cardA11y(i + 1, HOW_IT_WORKS.length)}
            hitSlop={12}
          >
            <View style={{ width: i === index ? 20 : 8, height: 8, borderRadius: 4, backgroundColor: i === index ? K.accent : K.border }} />
          </Pressable>
        ))}
      </View>
      {walletFound ? (
        <View className="self-start rounded-full px-3 py-1.5" style={{ backgroundColor: K.infoSoft }}>
          <Text className="font-sans text-xs" style={{ color: K.infoText }}>
            {COPY.walletFound}
          </Text>
        </View>
      ) : null}
      <View className="mt-auto gap-2 pt-2">
        <Button label={last ? COPY.start : COPY.next} onPress={last ? onStart : () => setIndex(index + 1)} />
        {last ? null : <Button label={COPY.skip} variant="ghost" onPress={onStart} />}
        <Text className="font-sans text-center text-xs text-muted">{COPY.startNote}</Text>
        {seekerNote ? <Text className="font-sans text-center text-xs text-muted">{COPY.seekerNote}</Text> : null}
        <TrustBadge />
      </View>
    </View>
  );
}

/** One tappable option card: a title, a line under it, and the selected state for a screen reader. */
/**
 * "Where do you save?": the intro and a card per country. The choice stays on this phone. Picking
 * Brazil turns the screen to Portuguese (the language follows the country), so the intro and the
 * cards reserve their lines and keep their place, and Continue lives in the screen's footer,
 * outside the scroll, where a longer language cannot push it off-screen (roast 1.0.7).
 */
function CountryStep({ selected, onPick }: { selected: CountryId | null; onPick: (id: CountryId) => void }) {
  const copy = useCopy();
  const COPY = copy.onboarding;
  return (
    <View className="flex-1 gap-3">
      <LanguageSwitch align="start" />
      <Text className="font-sans text-[15px] leading-6 text-muted" style={{ minHeight: 72 }}>
        {COPY.countryIntro}
      </Text>
      <View className="gap-3" accessibilityRole="radiogroup" accessibilityLabel={COPY.countryTitle}>
        {COUNTRIES.map((c) => (
          <OptionCard key={c.id} title={copy.country[c.id].label} line={copy.country[c.id].line} selected={selected === c.id} onPress={() => onPick(c.id)} reserveLines={2} />
        ))}
      </View>
      {/* CoinGecko up front (roast 1.0.7): a year of the dollar in the picked currency, against the bank the card names. Hidden while reading, on failure, and where no year is read. */}
      <DollarsVsLocalCompact vs={fxCurrencyFor(selected)} />
    </View>
  );
}

/** The goals as option cards: a line each and a suggested amount and date the next screen fills. */
function GoalCards({ selected, onPick, onContinue }: { selected: GoalKind | null; onPick: (kind: GoalKind) => void; onContinue: () => void }) {
  const t = useT();
  const COPY = t.copy.onboarding;
  const now = new Date();
  return (
    <View className="flex-1 gap-3">
      <View className="gap-3" accessibilityRole="radiogroup" accessibilityLabel={COPY.what}>
        {GOAL_KINDS.map((k) => {
          const preset = DREAM_PRESETS[k.id];
          const note = `${COPY.suggested}: ${formatAmount(preset.target, GOAL_CURRENCY, t.locale)} ${COPY.by.toLowerCase()} ${monthLabel(addMonths(now, preset.months), t.copy.dates)}`;
          return <OptionCard key={k.id} title={COPY.goalLabel[k.id]} line={COPY.goalCardLine[k.id]} note={note} selected={selected === k.id} onPress={() => onPick(k.id)} />;
        })}
      </View>
      <View className="mt-auto gap-2 pt-2">
        <Button label={COPY.continue} onPress={onContinue} disabled={selected === null} />
      </View>
    </View>
  );
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-[15px] font-semibold text-foreground">{title}</Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}

/** Says why the button is off, in one line, where the eye already is. */
function Reason({ children }: { children: ReactNode }) {
  return (
    <View className="flex-row items-center justify-center gap-1.5" accessibilityLiveRegion="polite">
      <Ionicons name="information-circle-outline" size={14} color={K.secondary} />
      <Text className="font-sans text-center text-xs text-muted">{children}</Text>
    </View>
  );
}

const inputStyle = {
  minHeight: 52,
  borderWidth: 1,
  borderColor: K.border,
  borderRadius: 8,
  paddingHorizontal: 14,
  color: K.text,
  backgroundColor: K.surface,
} as const;

export default function Onboarding() {
  const { state, ready, update } = useKobby();
  const t = useT();
  const COPY = t.copy.onboarding;
  const params = useLocalSearchParams<{ next?: string; q?: string }>();
  const next = safeNext(params.next);
  const stage = stageFromParam(params.q);
  const draft = state.onboardingDraft ?? EMPTY_DRAFT;
  const web = Platform.OS === "web";
  const local = countryCurrency(state.country);

  const setDraft = (patch: Partial<OnboardingDraft>) => update({ onboardingDraft: { ...draft, ...patch } });

  // The rates for every currency the amount can be typed in (the local one, reais, euros), read
  // up front so a currency chip converts the amount at once instead of emptying it.
  const rateOpts = { staleTime: 10 * 60_000, retry: 1 } as const;
  const localCode = rateCodeFor(local);
  const localExtra = localCode !== null && local !== "BRL" && local !== "EUR";
  const brlQuery = trpc.kobby.usdcRate.useQuery({ vs: "brl" }, { ...rateOpts, enabled: stage >= 2 });
  const eurQuery = trpc.kobby.usdcRate.useQuery({ vs: "eur" }, { ...rateOpts, enabled: stage >= 2 });
  const localQuery = trpc.kobby.usdcRate.useQuery({ vs: localCode ?? "brl" }, { ...rateOpts, enabled: stage >= 2 && localExtra });
  const readRate = (q: { isError: boolean; data?: UsdcRate }): UsdcRate | null => (q.isError ? null : (q.data ?? null));
  const rateBook: RateBook = { BRL: readRate(brlQuery), EUR: readRate(eurQuery), ...(localExtra ? { [local]: readRate(localQuery) } : {}) };
  const queryFor = (c: LocalCurrency) => (c === "EUR" ? eurQuery : c === "BRL" || !localExtra ? brlQuery : localQuery);
  // The rate for the currency the amount is typed in, or the local one when typing in dollars.
  const shownCurrency: LocalCurrency = draft.entry !== "USD" ? draft.entry : local;
  const rateQuery = queryFor(shownCurrency);
  const rate = rateBook[shownCurrency] ?? null;
  // Why the last currency tap kept the amount where it was; cleared by the next tap or edit.
  const [switchNote, setSwitchNote] = useState<string | null>(null);

  // A goal card fills the suggested amount (in the entry currency, when it can be converted) and
  // the months, unless the user already typed an amount of their own.
  const pickDream = (kind: GoalKind) => {
    const typed = parseTarget(draft.typed);
    const presetIn = (usd: number) => fromDollars(usd, draft.entry, rateBook[draft.entry]);
    const untouched = typed === null || Object.values(DREAM_PRESETS).some((p) => p.target === typed || Math.round(presetIn(p.target) ?? -1) === typed);
    if (!untouched) return setDraft({ goal: kind });
    const presetMonths = DREAM_PRESETS[kind].months;
    const when = MONTH_CHIPS.includes(presetMonths)
      ? { when: String(presetMonths) as OnboardingDraft["when"], whenTyped: "" }
      : { when: "other" as const, whenTyped: String(presetMonths) };
    const inEntry = presetIn(DREAM_PRESETS[kind].target);
    // No rate for the entry currency yet: the suggestion is filled in dollars.
    const entry = inEntry === null ? ("USD" as const) : draft.entry;
    setDraft({ goal: kind, typing: true, entry, typed: String(Math.round(inEntry ?? DREAM_PRESETS[kind].target)), ...when });
  };

  // Switching the entry currency converts the amount; with no rate it stays put and says why.
  const switchEntry = (to: LocalCurrency) => {
    const result = switchEntryAmount(draft.typed, draft.entry, to, rateBook, t);
    setSwitchNote(result.note);
    if (result.ok) setDraft({ entry: result.entry, typed: result.typed, typing: true });
  };

  // What the answers add up to, in dollars. "Choose a plan" waits for an amount worth at least $1,
  // so an empty field can never reach the plan screen, where it would fall back to an example.
  const months = draftMonths(draft);
  const gate = amountGate(draft.typed, draft.entry, rateBook[draft.entry]);
  const target = gate.usd;
  // goal-amount.ts speaks English; its no-rate line is matched there and shown in the screen's language.
  const needsRate = gate.reason === ONBOARDING_EN.noRate;
  const monthly = monthlyAmount(target, 0, months);
  const goalBy = months === null ? null : addMonths(new Date(), months);
  const rates = trpc.kobby.vaultRates.useQuery(undefined, { enabled: stage === LAST_STAGE, staleTime: 10 * 60_000, retry: 1 });
  const draftPlan = { split: profileSplit(suggestedProfile(months)) };
  const interest = interestLine({
    currency: GOAL_CURRENCY,
    monthly,
    months,
    ratePct: splitRate90dPct(draftPlan.split, rates.isError ? null : rates.data),
    readAt: rates.data?.ok ? rates.data.readAt : null,
  }, t);
  const localMonthly = monthly !== null && months !== null ? monthlyLocalLine(monthly, months, shownCurrency, rate, t) : null;
  const rateText = rateLine(shownCurrency, rate, rateQuery.isFetching && !rateQuery.data, t);
  const officialNote = officialRateNote(shownCurrency, rate, t);
  // The first time the user's own monthly number is on screen.
  const monthlySeen = monthly !== null && goalBy !== null;
  useEffect(() => {
    if (monthlySeen) trackOnce("number-monthly", "number_seen", "monthly");
  }, [monthlySeen]);

  // Forward: on web each screen is a history entry, so the browser's Back returns to the one
  // before; on a phone it changes in place and the hardware Back is handled below.
  const goTo = (to: OnboardingStage) => {
    const q = String(to);
    if (web) router.push({ pathname: "/onboarding", params: next ? { next, q } : { q } });
    else router.setParams({ q });
  };
  const back = () => {
    if (stage === 0) return;
    if (web && router.canGoBack()) router.back();
    else router.setParams({ q: String(previousStage(stage)) });
  };

  // Android hardware back steps one screen back before leaving the screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stage > 0) {
        router.setParams({ q: String(previousStage(stage)) });
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [stage]);

  // The country is kept on this phone; the amount is typed in its currency when it can be converted.
  const pickCountry = (country: CountryId) => {
    const currency = countryCurrency(country);
    update({ country, onboardingDraft: { ...draft, entry: rateCodeFor(currency) !== null ? currency : "USD" } });
  };

  const finish = () => {
    if (draft.goal === null || !gate.ok) return;
    update({
      onboarded: true,
      goal: draft.goal,
      goalName: cleanGoalName(draft.name),
      goalPicture: GOAL_KINDS.find((k) => k.id === draft.goal)?.picture ?? null,
      goalBy,
      currency: GOAL_CURRENCY,
      target: Math.round(gate.usd),
      onboardingDraft: null,
    });
    // A new goal is saved: the "deleted" line has done its job.
    clearDeleted();
    // Counted without the name itself: only whether the goal has one.
    track("goal_set", cleanGoalName(draft.name) ? "named" : "unnamed");
    // Which offered country was picked, and nothing else about where the saver is.
    const country = countryDetail(state.country);
    if (country) track("country_chosen", country);
    // On web the screens were history entries; drop them so Back from the plan does not reopen them.
    if (web && router.canDismiss()) router.dismissAll();
    router.replace((next ?? PLAN_ROUTES.plan) as never);
  };

  // The stored answers load once; until then a question would show as unanswered.
  if (!ready) return <ScreenContainer>{null}</ScreenContainer>;

  const title = stage === 1 ? COPY.countryTitle : stage === 2 ? COPY.what : COPY.amountTitle;
  const symbol = LOCAL_CURRENCIES.find((c) => c.id === draft.entry)?.symbol ?? "$";

  return (
    // The country step's footer sits at the bottom edge, so the container keeps it above the system bar.
    <ScreenContainer edges={stage === 1 ? ["top", "left", "right", "bottom"] : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 24, gap: 20, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {stage === 0 ? (
          <HowItWorks onStart={() => goTo(1)} />
        ) : (
          <>
            <BackButton onPress={back} />
            <View className="gap-2">
              <PathStep stage="Goal" screen={stage} />
              <View className="flex-row items-center gap-3">
                <Mascot size={44} />
                <Text accessibilityRole="header" className="font-display flex-1 text-[26px] leading-[32px] text-foreground" style={stage === 1 ? { minHeight: 64 } : undefined}>
                  {title}
                </Text>
              </View>
            </View>

            {stage === 1 ? <CountryStep selected={state.country} onPick={pickCountry} /> : null}
            {stage === 2 ? <GoalCards selected={draft.goal} onPick={(k) => pickDream(k)} onContinue={() => goTo(3)} /> : null}

            {stage === 3 ? (
              <>
                <TextInput
                  value={draft.name}
                  onChangeText={(name) => setDraft({ name })}
                  maxLength={40}
                  placeholder={draft.goal ? COPY.nameHint[draft.goal] : COPY.name}
                  placeholderTextColor={K.secondary}
                  accessibilityLabel={COPY.name}
                  style={{ ...inputStyle, fontFamily: FONT.text, fontSize: 16 }}
                />

                <View className="gap-2">
                  <Text className="text-[15px] font-semibold text-foreground">{COPY.amount}</Text>
                  <View className="flex-row items-center gap-2" style={{ ...inputStyle, paddingHorizontal: 14 }}>
                    <Text className="font-sans text-[18px] font-semibold text-foreground">{symbol}</Text>
                    <TextInput
                      value={draft.typed}
                      onChangeText={(typed) => {
                        setSwitchNote(null);
                        setDraft({ typed, typing: true });
                      }}
                      keyboardType="number-pad"
                      inputMode="numeric"
                      placeholder={COPY.example(draft.entry === "USD" ? "600" : String(Math.round(fromDollars(600, draft.entry, rate) ?? 6000)))}
                      placeholderTextColor={K.secondary}
                      accessibilityLabel={`${COPY.amount} ${draft.entry}`}
                      style={{ flex: 1, minHeight: 50, color: K.text, fontFamily: FONT.textSemibold, fontSize: 18 }}
                    />
                  </View>
                </View>
                <Row title={COPY.amountIn}>
                  {entryChoices(local).map((c) => (
                    <Chip key={c} label={c} selected={draft.entry === c} onPress={() => switchEntry(c)} />
                  ))}
                </Row>
                {switchNote ? <Reason>{switchNote}</Reason> : null}

                <View className="gap-2">
                  <Text className="text-[15px] font-semibold text-foreground">{COPY.byWhen}</Text>
                  <MonthsQuestion
                    key={`${draft.goal ?? "none"}-${draft.when ?? "none"}`}
                    months={months}
                    onMonths={(m) => setDraft(MONTH_CHIPS.includes(m) ? { when: String(m) as OnboardingDraft["when"], whenTyped: "" } : { when: "other", whenTyped: String(m) })}
                  />
                </View>

                {/* The card: the monthly step in dollars, the same in the other currency, the dated rate. */}
                <View className="rounded-xl border p-4" style={{ borderColor: K.accentLine, backgroundColor: K.surface }} accessibilityLiveRegion="polite">
                  <Text className="font-sans text-[17px] font-semibold leading-6 text-foreground">
                    {monthly !== null && goalBy !== null
                      ? monthlyHeadline(monthly, t)
                      : needsRate
                        ? COPY.noRate
                        : !gate.ok
                          ? COPY.dream.needAmount
                          : COPY.dream.needMonth}
                  </Text>
                  {localMonthly ? <Text className="font-sans mt-1 text-[14px] leading-5 text-foreground">{localMonthly}</Text> : null}
                  {goalBy !== null && monthly !== null ? (
                    <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">
                      {formatLocal(Math.round(target ?? 0), "USD", t.locale)} {COPY.by.toLowerCase()} {monthLabel(goalBy, t.copy.dates)}
                    </Text>
                  ) : null}
                  {rateText ? <Text className="font-sans mt-2 text-[11px] leading-4 text-muted">{rateText}</Text> : null}
                  {officialNote ? <Text className="font-sans mt-0.5 text-[11px] leading-4 text-muted">{officialNote}</Text> : null}
                  {interest ? <Text className="font-sans mt-1 text-xs leading-5 text-muted">{interest}</Text> : null}
                  <View className="mt-2">
                    <AdvancedDisclosure title={COPY.details}>
                      <Text className="font-sans text-xs leading-5 text-muted">{`${COPY.savingsInDollars} ${COPY.dream.contributionsOnlyWhy}`}</Text>
                    </AdvancedDisclosure>
                  </View>
                </View>

                <View className="gap-2">
                  <Button label={COPY.finish} onPress={finish} disabled={draft.goal === null || !gate.ok} />
                  {draft.goal === null ? <Reason>{COPY.reason}</Reason> : gate.reason ? <Reason>{needsRate ? COPY.noRate : gate.reason === AMOUNT_COPY.needAmount ? COPY.amountGate.needAmount : gate.reason}</Reason> : null}
                </View>
                <TrustBadge />
              </>
            ) : null}
          </>
        )}
        <View className="pt-2">
          <LegalLinks />
        </View>
      </ScrollView>
      {stage === 1 ? (
        <View testID="country-continue" style={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, borderTopWidth: 1, borderColor: K.border, backgroundColor: K.bg }}>
          <Button label={COPY.continue} onPress={() => goTo(2)} disabled={state.country === null} />
        </View>
      ) : null}
    </ScreenContainer>
  );
}
