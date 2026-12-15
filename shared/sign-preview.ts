// A lighter Sign: what the screen can say BEFORE anything is prepared. The wallet's balances the
// moment it connects and what is missing, the "$1 to try" first deposit, the steps the wallet
// will ask for, and who pays the network fee. Pure text and rules, so each can be tested. Nothing here prepares,
// checks or sends anything: the review before signing and every guard stay where they were.
import { formatLamports, formatUsdcAtomic } from "./buy";
import type { PlanPartId } from "./best-fit";
import { shortAddress } from "./commitment";
import { hasDeposit, trialStage, type Receipt } from "./memory";
import { MAX_NETWORK_FEE_SOL, PART_LABEL, SHARE_ACCOUNT_RENT_SOL, firstStepUsd, signKind, type FirstStepGoal } from "./plan";
import { VAULT_TOTAL_DEFAULT_USD } from "./trade";
import { DEPOSITS_BANNER, KAMINO_VAULTS, usdcAtomic, type DepositsState } from "./vault";
import { feeRoute, type RelayConfigView } from "./fee-route";
import { formatMoney as formatLocal } from "./i18n/format";
import type { Catalog, Tr } from "./i18n/catalog";

/** The "$1 to try" first deposit: steady vault only, one deposit. */
export const TRIAL_USD = 1;

export const SIGN_COPY = {
  promiseLead: "First, your promise. It is free.",
  promiseSub: "A message your wallet signs. It moves no money and works with an empty wallet.",
  promiseNeedsGoal: "Give your goal an amount and a date, and your wallet can sign your promise first.",
  moneyLead: "Then your first deposit",
  trialTitle: "$1 to try",
  trialSub: "Steady vault only. One deposit. Take it back out on Track.",
  trialLine: "of USDC into the steady vault. One deposit.",
  fullTitle: "My first step",
  previewTitle: "What you will sign",
  previewNone: "Nothing to sign yet. Pick an amount below.",
  balancesReading: "Reading your wallet's balances…",
  balancesFailed: "Plunko couldn't read your wallet's balances right now. The review still checks them before anything is sent.",
  balancesEnough: "That covers this step.",
  previewWithoutWallet: "See my plan without a wallet",
  relayFeeLine: "Network fee: under 1 cent, Plunko pays it.",
  relayFeeDetail: "Plunko pays the network fee, so your wallet needs no SOL for it. You only need the dollars you put in.",
  addMoneyLabel: "No dollars yet? Add money",
  swapLabel: "No USDC yet? Swap SOL to USDC",
  emptyWalletReason: "Your wallet has no dollars yet. Add money first, then prepare the deposit.",
  addMoneyFirst: "Add money",
} as const;

/**
 * Sign's sentences with an amount, a count or a name in them, and the screen's own fixed words, in
 * English. The catalog collects them with SIGN_COPY (en.sign); every other language writes its own.
 */
export const SIGN_LINES = {
  firstStepToward: (phrase: string) => `Your first step toward ${phrase}`,
  nextStepToward: (phrase: string) => `Your next step toward ${phrase}`,
  howMuch: "How much to start with?",
  /** "Enter an amount above $0 and up to $500 in total." */
  amountHint: (zero: string, cap: string) => `Enter an amount above ${zero} and up to ${cap} in total.`,
  /** Over what is left under the savings total: "You can add up to $120.00 more while Plunko is new." */
  roomHint: (room: string) => `You can add up to ${room} more while Plunko is new.`,
  editGoal: "Edit my goal",
  nextDeposit: "Then your next deposit",
  tickFirst: "Tick the box above first. Until you do, nothing is prepared and nothing is sent.",
  /** "1 of 2 · Steady dollars". */
  stepOf: (index: number, total: number, part: string) => `${index} of ${total} · ${part}`,
  next: (part: string) => `Next: ${part}`,
  seeProgress: "See my progress",
  queueTitle: "Withdrawals from this vault can wait in a queue",
  checkAgain: "Check again",
  /** "Deposit $20.00 of USDC into the Steakhouse USDC vault on Kamino." */
  deposit: (amount: string, vault: string) => `Deposit ${amount} of USDC into the ${vault} vault on Kamino.`,
  sharesBack: "You get vault shares back, and you take the money out from Track.",
  prepareDeposit: "Prepare the deposit",
  connectDeposit: "Connect your wallet above to prepare this deposit.",
  connectSwap: "Connect your wallet above to prepare this swap.",
  connectQuote: "Connect your wallet above to get a quote.",
  stopped: (reason: string) => `Plunko stopped this: ${reason}`,
  keepPart: (amount: string) => `Keep ${amount} as USDC in your own wallet. Nothing to sign if you already hold it.`,
  heldTitle: (amount: string) => `${amount} kept as USDC for now`,
  heldBody: (title: string) => `Plunko can't deposit into the ${title} yet, so this part stays as USDC in your own wallet. Nothing to sign for it.`,
  putIn: "You put in",
  get: "You get",
  getQuote: "Get a quote",
  readingSol: "Reading the SOL price…",
  /** "0.12 SOL (about $20.00)". */
  solAbout: (sol: string, usd: string) => `${sol} SOL (about ${usd})`,
  jupiterQuote: "Jupiter's quote",
  expect: "You expect to get",
  least: "The least you accept",
  route: "Route",
  inWallet: "In your wallet now",
  // the network fee
  feeWhoTitle: "Who pays the network fee",
  feeSolTitle: "Why you need a little SOL",
  feeSolLine: (sol: string) => `Your wallet also needs about ${sol} SOL for network fees and a one-time account.`,
  /** The "why" behind the SOL line. */
  feeSolDetail: (sol: string) =>
    `About ${sol} SOL pays the network fee and opens the account that holds what you buy. Plunko turns SOL into USDC for you with a swap you review and sign.`,
  // the wallet's balances
  holds: (usdc: string, sol: string) => `Your wallet holds ${usdc} and ${sol}.`,
  shortUsdc: (need: string, missing: string) => `This step needs ${need}. ${missing} is missing.`,
  shortSol: (need: string, missing: string) => `It needs about ${need} for fees and a one-time account. ${missing} is missing.`,
  // the step count
  steps: (count: number) => `${count} ${count === 1 ? "step" : "steps"}`,
  kinds: { deposit: "deposit", swap: "swap" } as Record<"deposit" | "swap", string>,
  promiseOnly: (steps: string) => `${steps}: a free goal promise. It moves nothing.`,
  promiseThenOne: (steps: string, kind: string) => `${steps}: a free goal promise (moves nothing), then the ${kind}.`,
  promiseThenMany: (steps: string, money: number) => `${steps}: a free goal promise (moves nothing), then ${money} that move money, one at a time.`,
  oneMoves: (steps: string, kind: string) => `${steps}: the ${kind}. It moves money.`,
  manyMove: (steps: string) => `${steps}, one at a time. Each moves money.`,
  // what the wallet will ask
  yourWallet: "your wallet",
  yourWalletAt: (short: string) => `your wallet ${short}`,
  approvePromise: (phrase: string) => `A promise to yourself for ${phrase}. Free, it moves no money.`,
  approveDeposit: (amount: string, part: string, to: string) => `Deposit ${amount} into ${part}. Vault shares come back to ${to}.`,
  approveSwap: (amount: string, to: string) => `${amount} of USDC is swapped for JitoSOL through Jupiter. The JitoSOL comes to ${to}.`,
  approveKeep: (amount: string, to: string) => `${amount} stays as USDC in ${to}. Nothing to approve for it.`,
  count: (index: number, total: number) => `${index} of ${total}`,
  detailOwnScreen: "Each approval opens your wallet's own screen. Every wallet draws it its own way, so its words can differ from these.",
  detailReview: "Before each one that moves money, Plunko shows a review with the amount, the costs and its checks. Nothing is sent before you approve.",
  detailNetwork: (maxSol: string, rentSol: string) =>
    `The network charges up to about ${maxSol} SOL for each one that moves money. About ${rentSol} SOL opens a new account the first time, and comes back if you close it.`,
  detailHigherTick: "The higher-yield part is prepared only after you tick its queue box.",
  detailVaults: (steady: string, higher: string) => `Steady dollars is the ${steady} vault on Kamino; Higher yield is the ${higher} vault on Kamino.`,
  // the deposits banner
  bannerWhich: { steady: "steady", higher: "higher-yield" } as Record<"steady" | "higher", string>,
  bannerAnd: " and ",
  bannerOffTitle: (which: string) => `${which.charAt(0).toUpperCase()}${which.slice(1)} vault deposits are off right now`,
  bannerOffBody: "Nothing was sent. Keep that money as USDC in your own wallet for now.",
  bannerCheckingTitle: DEPOSITS_BANNER.checking.title,
  bannerCheckingBody: "Swaps here are real and need your signature either way.",
  bannerUnknownTitle: DEPOSITS_BANNER.unknown.title,
  bannerUnknownBody: "If deposits are off, Plunko stops before your wallet opens, and nothing is sent.",
};

type SignWords = Catalog["sign"];
const EN_SIGN: SignWords = { ...SIGN_COPY, ...SIGN_LINES };

function signWords(t?: Tr): SignWords {
  return t?.copy.sign ?? EN_SIGN;
}

/** Plain amounts on Sign: "$20.00" in English, "US$ 20,00" in Portuguese and Spanish. */
function signDollars(usd: number, t?: Tr): string {
  return t ? formatLocal(usd, "USD", t.locale, { decimals: 2 }) : `$${usd.toFixed(2)}`;
}

/** A coin amount from buy.ts ("12.5 USDC") with the screen's decimal mark. */
function coin(text: string, t?: Tr): string {
  return t && t.locale !== "en" ? text.replace(/(\d)\.(\d)/g, "$1,$2") : text;
}

/** Dollars rounded down to the cent, so Sign never asks for more than the wallet holds. */
const floorCents = (usd: number) => Math.floor(Math.round(usd * 1e6) / 1e4) / 100;

/**
 * Where Sign starts (friction audit, 12 Dec 2026). A wallet with at least $1 starts on "My first
 * step" at what it holds, never above the cap or the rest of the goal. An amount passed in
 * ("Put it to work") starts at that amount, never above what the wallet holds. An empty or unread
 * wallet keeps the old start: the "$1 to try" when it is offered, else the first step's default.
 * A choice the saver already made here (`saved`, kept in the store) wins over all of that: "$1 to
 * try" while it is still offered, or the first-step amount they typed, within the cap and the rest.
 */
export function signStart(input: {
  walletUsdc: number | null;
  arrivedUsd?: number | null;
  goal: FirstStepGoal;
  /** What Plunko already put in toward the goal (putInUsd), so the rest is what is left. */
  depositedUsd: number | null;
  trialVisible: boolean;
  trialSelected: boolean;
  saved?: { choice: "trial" | "full"; usd: number } | null;
  /** The savings total cap the screen knows (kobby.tradeStatus vaultTotalMaxUsd); default VAULT_TOTAL_DEFAULT_USD. */
  capUsd?: number;
}): { choice: "trial" | "full"; amount: number; funded: boolean } {
  const { walletUsdc, goal } = input;
  const capUsd = input.capUsd !== undefined && Number.isFinite(input.capUsd) && input.capUsd > 0 ? input.capUsd : VAULT_TOTAL_DEFAULT_USD;
  const funded = walletUsdc !== null && walletUsdc >= 1;
  const restLeft = goal.currency === "USD" && goal.target !== null && goal.target > 0 ? Math.max(0, goal.target - (input.depositedUsd ?? 0)) : Number.POSITIVE_INFINITY;
  const saved = input.saved ?? null;
  if (saved?.choice === "trial" && input.trialVisible) return { choice: "trial", amount: firstStepUsd(goal, capUsd), funded };
  if (saved?.choice === "full" && saved.usd > 0) {
    const amount = floorCents(Math.min(saved.usd, capUsd, restLeft));
    if (amount > 0) return { choice: "full", amount, funded };
  }
  const arrived = input.arrivedUsd != null && input.arrivedUsd > 0 ? input.arrivedUsd : null;
  const from = arrived !== null ? (walletUsdc !== null ? Math.min(arrived, walletUsdc) : arrived) : walletUsdc;
  const rest = goal.currency === "USD" && goal.target !== null && goal.target > 0 ? Math.max(0, goal.target - (input.depositedUsd ?? 0)) : Number.POSITIVE_INFINITY;
  if (from !== null && from >= 1) {
    const amount = floorCents(Math.min(from, capUsd, rest));
    if (amount > 0) return { choice: "full", amount, funded: true };
  }
  return { choice: input.trialVisible && input.trialSelected ? "trial" : "full", amount: firstStepUsd(goal, capUsd), funded: walletUsdc !== null && walletUsdc >= 1 };
}

/** A dollar amount from a link (?usd=10): positive, finite and at most a million, else null. */
export function parseUsdParam(raw: string | string[] | undefined | null): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || !/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  const usd = Number(value);
  return Number.isFinite(usd) && usd > 0 && usd <= 1_000_000 ? usd : null;
}

/**
 * With an empty wallet, "Add money" is the step and "Prepare the deposit" waits, with one line
 * saying why. An unread wallet is never treated as empty. Once this card's deposit has landed the
 * wallet is empty because the money moved: no line, so nothing stale sits above the receipt.
 */
export function depositAction(walletUsdc: number | null, t?: Tr, opts?: { landed?: boolean }): { addMoneyFirst: boolean; reason: string | null } {
  if (opts?.landed) return { addMoneyFirst: false, reason: null };
  return walletUsdc !== null && walletUsdc < 0.01 ? { addMoneyFirst: true, reason: signWords(t).emptyWalletReason } : { addMoneyFirst: false, reason: null };
}

/**
 * Who pays the network fee on this screen (shared/fee-route.ts). A Google, Apple or email sign-in
 * wallet (`wallet.source === "plunko"`) always goes through Plunko's relay. A wallet app does too
 * while the server says the relay is on for wallet apps (founder, 11 Dec 2026); otherwise, or
 * before the relay config is read, it pays its own fee in SOL and keeps the SOL line.
 */
export function relayPaidFor(source: string | null, relay?: RelayConfigView): boolean {
  return feeRoute({ source, relay }) === "relay";
}

/**
 * Who pays on Sign for the steps it will ask for. A wallet app's swaps still pay their own fee
 * (only deposit, withdraw and send go through the relay for it), so a plan with a swap keeps the
 * SOL line for a wallet app. The sign-in wallet signs everything through the relay.
 */
export function signRelayPaid(input: { source: string | null; relay?: RelayConfigView; stepKinds: readonly string[] }): boolean {
  if (!relayPaidFor(input.source, input.relay)) return false;
  return input.source === "plunko" || input.stepKinds.every((kind) => kind === "vault-deposit" || kind === "keep");
}

export interface FeeLine {
  /** The one line under the amount. */
  line: string;
  /** Behind its disclosure: why. */
  detailTitle: string;
  detail: string;
}

/**
 * The network-fee line on Sign. A relay-paid wallet never sees the SOL line: it holds no SOL and
 * needs none. A wallet app keeps the SOL line and its "why".
 */
export function signFeeLine(input: { relayPaid: boolean; sol: number }, t?: Tr): FeeLine {
  const words = signWords(t);
  if (input.relayPaid) return { line: words.relayFeeLine, detailTitle: words.feeWhoTitle, detail: words.relayFeeDetail };
  const sol = coin(String(input.sol), t);
  return { line: words.feeSolLine(sol), detailTitle: words.feeSolTitle, detail: words.feeSolDetail(sol) };
}

/** The SOL a wallet must hold for this step: none when Plunko's relay pays the fee. */
export function solToHold(input: { relayPaid: boolean; sol: number }): number {
  return input.relayPaid ? 0 : input.sol;
}

/**
 * The "no dollars yet" offer under each part. A relay-paid wallet has no SOL to swap, so it is
 * sent to Add money; a wallet app is offered the SOL to USDC swap.
 */
export function fundingOffer(relayPaid: boolean, t?: Tr): { kind: "add-money"; label: string } | { kind: "swap"; label: string } {
  const words = signWords(t);
  return relayPaid ? { kind: "add-money", label: words.addMoneyLabel } : { kind: "swap", label: words.swapLabel };
}

/**
 * Whether the "$1 to try" choice shows, and whether it starts selected. It shows only while the
 * server's vault switch is confirmed on (never while it is off, unread or unknown) and only before
 * any deposit: once the dollar is in, or back out, the full first step is what Sign offers. It
 * starts selected for a saver with no receipts at all.
 */
export function trialOffer(input: { steadyDeposits: DepositsState; receipts: readonly Receipt[]; firstDepositDay: string | null }): { visible: boolean; selected: boolean } {
  const visible = input.steadyDeposits === "on" && input.firstDepositDay === null && !hasDeposit(input.receipts) && trialStage(input.receipts) === "none";
  return { visible, selected: visible && input.receipts.length === 0 };
}

export interface BalanceLines {
  /** "Your wallet holds 12 USDC and 0.01 SOL." */
  holds: string;
  /** What is missing, one line per coin; empty when the wallet covers the step. */
  short: string[];
}

/**
 * The wallet's own balances against what this step needs, said before "Prepare". It informs
 * only: the review's funding check is still what decides whether anything can be sent.
 */
export function balanceLines(input: { usdcAtomic: bigint; lamports: bigint; needUsd: number; needSol: number }, t?: Tr): BalanceLines {
  const words = signWords(t);
  const usdc = (atomic: bigint) => coin(formatUsdcAtomic(atomic), t);
  const sol = (lamports: bigint) => coin(formatLamports(lamports), t);
  const needUsdc = usdcAtomic(input.needUsd);
  const needLamports = BigInt(Math.max(0, Math.round(input.needSol * 1e9)));
  const short: string[] = [];
  if (needUsdc > input.usdcAtomic) short.push(words.shortUsdc(usdc(needUsdc), usdc(needUsdc - input.usdcAtomic)));
  if (needLamports > input.lamports) short.push(words.shortSol(sol(needLamports), sol(needLamports - input.lamports)));
  return { holds: words.holds(usdc(input.usdcAtomic), sol(input.lamports)), short };
}

export interface ApprovalItem {
  /** "1 of 2". */
  count: string;
  /** What this approval does, with its amount and where it goes. */
  line: string;
  /** True when the approval moves money. */
  moves: boolean;
}

export interface ApprovalPreview {
  headline: string;
  items: ApprovalItem[];
  /** Parts that need no approval, said so nobody waits for one. */
  notes: string[];
  /** Behind Details: what the list cannot show. */
  details: string[];
}

export type SignStepKind = "promise" | "deposit" | "swap";

/**
 * The count of wallet steps, said from the real steps in order: the free promise (a message, it
 * moves nothing) when it will be asked, then each step that moves money. Never "1 approval" while
 * the promise is also asked.
 */
export function stepCountHeadline(kinds: readonly SignStepKind[], t?: Tr): string {
  const words = signWords(t);
  const promise = kinds.includes("promise");
  const money = kinds.filter((kind): kind is "deposit" | "swap" => kind !== "promise");
  const total = kinds.length;
  if (total === 0) return words.previewNone;
  const steps = words.steps(total);
  if (promise) {
    if (money.length === 0) return words.promiseOnly(steps);
    if (money.length === 1) return words.promiseThenOne(steps, words.kinds[money[0]]);
    return words.promiseThenMany(steps, money.length);
  }
  if (money.length === 1) return words.oneMoves(steps, words.kinds[money[0]]);
  return words.manyMove(steps);
}

/**
 * "What your wallet will ask": every approval that follows, in order, before the user taps. Built
 * from the plan's own steps (the same amounts the reviews will carry), so it needs nothing from
 * the server. It describes the request, never the wallet's own screen: each wallet draws that
 * its own way.
 */
export function approvalPreview(input: {
  /** "sign": the promise will be asked for. "signed" or "unavailable": it will not. */
  promise: "sign" | "signed" | "unavailable";
  /** The goal mid-sentence: "Lisbon", "your trip". */
  phrase: string;
  steps: readonly { id: PlanPartId; usd: number }[];
  /** The connected wallet, or null before it is connected. */
  wallet: string | null;
  /** True when Plunko's relay pays the network fee (relayPaidFor). */
  relayPaid?: boolean;
}, t?: Tr): ApprovalPreview {
  const words = signWords(t);
  const parts = t?.copy.plan.partLabel ?? PART_LABEL;
  const dollars = (usd: number) => signDollars(usd, t);
  const lines: { line: string; moves: boolean; kind: SignStepKind }[] = [];
  const notes: string[] = [];
  const to = input.wallet ? words.yourWalletAt(shortAddress(input.wallet)) : words.yourWallet;
  if (input.promise === "sign") lines.push({ line: words.approvePromise(input.phrase), moves: false, kind: "promise" });
  for (const step of input.steps) {
    const kind = signKind(step.id);
    if (kind === "vault-deposit" && (step.id === "steady" || step.id === "higher")) {
      lines.push({ line: words.approveDeposit(dollars(step.usd), parts[step.id], to), moves: true, kind: "deposit" });
    } else if (kind === "swap-jitosol") {
      lines.push({ line: words.approveSwap(dollars(step.usd), to), moves: true, kind: "swap" });
    } else {
      notes.push(words.approveKeep(dollars(step.usd), to));
    }
  }
  const total = lines.length;
  return {
    headline: stepCountHeadline(
      lines.map((entry) => entry.kind),
      t,
    ),
    items: lines.map((entry, index) => ({ count: words.count(index + 1, total), line: entry.line, moves: entry.moves })),
    notes,
    details: [
      words.detailOwnScreen,
      words.detailReview,
      input.relayPaid ? words.relayFeeDetail : words.detailNetwork(coin(String(MAX_NETWORK_FEE_SOL), t), coin(SHARE_ACCOUNT_RENT_SOL.toFixed(4), t)),
      ...(input.steps.some((step) => step.id === "higher") ? [words.detailHigherTick] : []),
      words.detailVaults(KAMINO_VAULTS.steady.name, KAMINO_VAULTS.higher.name),
    ],
  };
}

/**
 * Sign's one deposits banner (device walk, 9 Dec 2026: two orange boxes became one). It covers
 * every vault the profile holds whose switch is not on, and fails closed the same way: still
 * reading says "checking", a failed read says Plunko cannot confirm. Null when every switch is on.
 */
export function signDepositsBanner(input: { steady: DepositsState | null; higher: DepositsState | null }, t?: Tr): { state: Exclude<DepositsState, "on">; title: string; body: string } | null {
  const words = signWords(t);
  const states = [input.steady, input.higher].filter((s): s is Exclude<DepositsState, "on"> => s !== null && s !== "on");
  if (states.length === 0) return null;
  // The least certain state wins: unknown over checking over off.
  const state = states.includes("unknown") ? "unknown" : states.includes("checking") ? "checking" : "off";
  const which = [
    input.steady !== null && input.steady !== "on" ? words.bannerWhich.steady : null,
    input.higher !== null && input.higher !== "on" ? words.bannerWhich.higher : null,
  ]
    .filter(Boolean)
    .join(words.bannerAnd);
  const short: Record<Exclude<DepositsState, "on">, { title: string; body: string }> = {
    off: { title: words.bannerOffTitle(which), body: words.bannerOffBody },
    checking: { title: words.bannerCheckingTitle, body: words.bannerCheckingBody },
    unknown: { title: words.bannerUnknownTitle, body: words.bannerUnknownBody },
  };
  return { state, ...short[state] };
}
