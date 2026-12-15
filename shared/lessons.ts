import {
  DROP,
  brl,
  fallToLiquidation,
  leverageTable,
  loopPct,
  poolHoldValue,
  poolReplay,
  shortDay,
  usd,
  weeklyTable,
  bidAskReplay,
  bidAskStarts,
} from "./drop-replays";
import type { Tr } from "./i18n/catalog";
import { formatMoney, formatPercent } from "./i18n/format";

export type TrackId = "save" | "words" | "pays" | "leap" | "drop";

export interface Track {
  id: TrackId;
  title: string;
  blurb: string;
}

/** The saver's path, shown first: saving for a goal. Every other track sits under "Advanced: pools and prices" on Learn. */
export const SAVER_TRACKS: readonly TrackId[] = Object.freeze(["save"]);

export const TRACKS: Track[] = [
  {
    id: "save",
    title: "Saving for a goal",
    blurb: "Where interest comes from, how it can stop, and who can freeze it.",
  },
  {
    id: "words",
    title: "First words",
    blurb: "What a pool is and why it exists.",
  },
  {
    id: "pays",
    title: "How a pool pays",
    blurb: "Where tips come from and when they stop.",
  },
  {
    id: "leap",
    title: "Before you leap",
    blurb: "Checks and small first steps.",
  },
  {
    id: "drop",
    title: "When the price drops",
    blurb: "Real past prices, pretend money: buying, borrowing and pools.",
  },
];

export interface Choice {
  id: string;
  label: string;
  correct?: boolean;
  feedback: string;
}

export type Interaction =
  | {
      type: "tap";
      button: string;
      unit: string;
      perTap: number;
      max: number;
      resultLine: string;
    }
  | { type: "choice"; prompt: string; choices: Choice[] }
  | {
      type: "toggle";
      prompt: string;
      onLabel: string;
      offLabel: string;
      onText: string;
      offText: string;
    }
  | {
      type: "replay";
      /** Column titles; the first names the row label column. */
      header: string[];
      rows: { label: string; cells: string[] }[];
      /** What the replay assumes, in one or two plain sentences. */
      note: string;
      prompt: string;
      choices: Choice[];
    };

export interface Lesson {
  id: string;
  number: number;
  track: TrackId;
  title: string;
  /** Plunko's bubble: 18 words or fewer. */
  bubble: string;
  interaction: Interaction;
  /** One sentence shown after the interaction. */
  feedback: string;
  source: string;
  /** Maps to an LP Army curriculum topic. */
  lpArmy: string;
  /** A short read (80-140 words) shown before the question; paragraphs split on a blank line. */
  read?: string;
  /** A screen in the app the lesson points to, shown once it is finished. */
  link?: { label: string; href: "/advanced/check" };
}

/** The words of the price-drop lessons. Their numbers come from the dated snapshot, so most lines take them in. */
export interface DropWords {
  weekly: {
    title: string;
    bubble: string;
    header: readonly string[];
    note: (asOf: string) => string;
    prompt: string;
    choices: Readonly<Record<"a" | "b" | "c", ChoiceText>>;
    feedback: string;
    source: (asOf: string) => string;
  };
  borrow: {
    title: string;
    bubble: string;
    header: readonly string[];
    liquidated: (day: string) => string;
    note: string;
    prompt: string;
    belowLabel: (below: number, total: number) => string;
    belowFeedback: (liquidated: number) => string;
    choices: Readonly<Record<"b" | "c", ChoiceText>>;
    feedback: (fallPct: number, yearFallPct: number) => string;
    source: (asOf: string) => string;
  };
  pool: {
    title: string;
    bubble: string;
    header: readonly string[];
    leave: string;
    move24: (moves: number) => string;
    move6: (moves: number) => string;
    hold: string;
    keep: (amount: string) => string;
    note: (pool: string, binStep: number) => string;
    prompt: string;
    choices: Readonly<Record<"a" | "b" | "c", ChoiceText>>;
    feedback: string;
    source: (asOf: string) => string;
  };
  bidask: {
    title: string;
    bubble: string;
    header: readonly string[];
    note: (asOf: string) => string;
    prompt: string;
    choices: Readonly<Record<"a" | "b" | "c", ChoiceText>>;
    feedback: string;
    source: (asOf: string) => string;
  };
  rates: {
    title: string;
    bubble: string;
    header: readonly string[];
    lend: string;
    staked: string;
    borrowCost: string;
    loop: string;
    about: (pct: string) => string;
    note: string;
    prompt: string;
    choices: Readonly<Record<"a" | "b" | "c", ChoiceText>>;
    feedback: string;
    source: (asOf: string) => string;
  };
}

export const DROP_WORDS: DropWords = {
  weekly: {
    title: "All at once, or every week?",
    bubble: "Pretend R$1,000 in SOL, on real prices. Buy it all at once, or R$125 a week?",
    header: ["Start", "All at once", "8 weeks"],
    note: (asOf) => `Each row starts on a different day. Values are on ${asOf}, in reais, before fees.`,
    prompt: "What did buying every week do?",
    choices: {
      a: { label: "Softened the worst starts, but did not always win", feedback: "Yes. When the price rose soon after, all at once ended higher." },
      b: { label: "It always won", feedback: "Not here. Look at the rows where all at once ended higher." },
      c: { label: "It avoided the loss", feedback: "No. In a falling year, almost every start lost money." },
    },
    feedback: "Buying every week spreads your timing. It cannot stop a falling price.",
    source: (asOf) => `CoinGecko SOL/BRL daily prices, read ${asOf}`,
  },
  borrow: {
    title: "Borrowing to buy more",
    bubble: "Borrow dollars against your SOL to buy more. Gains grow, and so do losses.",
    header: ["Start", "1.5× borrowed", "SOL only"],
    liquidated: (day) => `Liquidated ${day}`,
    note: "R$1,000 of your own money plus a dollar loan of half that. Assumes 5% a year interest and liquidation when the loan reaches 75% of the SOL; Kamino's real limits differ.",
    prompt: "What did borrowing to buy more do this year?",
    belowLabel: (below, total) => `Ended below SOL alone in ${below} of ${total} starts`,
    belowFeedback: (liquidated) =>
      liquidated
        ? `Yes, and ${liquidated} start${liquidated > 1 ? "s were" : " was"} liquidated: the SOL was sold to repay the loan.`
        : "Yes. The loan made every fall bigger.",
    choices: {
      b: { label: "Doubled the gains", feedback: "Gains only grow when the price rises. This year it fell." },
      c: { label: "Changed nothing", feedback: "It changed a lot. A loan makes every move bigger, up and down." },
    },
    feedback: (fallPct, yearFallPct) => `At 1.5×, a fall of about ${fallPct}% from your start ends the position. SOL fell ${yearFallPct}% this year.`,
    source: (asOf) => `CoinGecko SOL daily prices (USD, BRL), read ${asOf}`,
  },
  pool: {
    title: "A pool in a falling month",
    bubble: "Pretend $100 in a SOL/USDC pool, real last 30 days. Leave it, or keep moving it?",
    header: ["Choice", "Ends at", "Tips in it"],
    leave: "Leave it",
    move24: (moves) => `Move it after 24 h out (${moves}×)`,
    move6: (moves) => `Move it after 6 h out (${moves}×)`,
    hold: "Just hold the two coins",
    keep: (amount) => `Keep ${amount} in USDC`,
    note: (pool, binStep) =>
      `Prices, volume and fees are the pool's real hourly data. Pool ${pool}, bin step ${binStep}; tips are estimated from today's coins near the price.`,
    prompt: "Why did moving the range lose more?",
    choices: {
      a: { label: "Each move bought SOL again before the next fall", feedback: "Yes. More tips, but every move locked in the fall so far." },
      b: { label: "Moving is free, so it should win", feedback: "Each move swaps coins and pays a fee, and buys SOL again." },
      c: { label: "The pool paid no tips", feedback: "It paid tips. The fall in SOL was much bigger." },
    },
    feedback: "A pool sells SOL as it rises and buys as it falls. It suits a sideways price.",
    source: (asOf) => `Meteora DLMM API, hourly prices and fees, read ${asOf}`,
  },
  bidask: {
    title: "Buying the dip in steps",
    bubble: "Pretend $20 waiting below the price. It buys SOL step by step, only if SOL falls.",
    header: ["Start", "Steps end at", "SOL at start"],
    note: (asOf) =>
      `$20 of USDC in the 69 steps just below the start price, more in the lower steps. Values on ${asOf}, tips included; tips are estimated from today's coins near the price.`,
    prompt: "When did the steps lose to buying SOL at the start?",
    choices: {
      a: { label: "When SOL rose and never came down to the steps", feedback: "Yes. The dollars waited, and the rise went by without them." },
      b: { label: "When SOL kept falling", feedback: "In a fall, the steps bought cheaper than buying at the start." },
      c: { label: "Never, steps always win", feedback: "Look at the start at the bottom: the steps bought nothing." },
    },
    feedback: "Steps below the price buy a fall. To gain from a rise, you need to hold SOL.",
    source: (asOf) => `Meteora DLMM API, hourly prices and fees, read ${asOf}`,
  },
  rates: {
    title: "Where bigger rates on SOL come from",
    bubble: "Staked SOL earns about 5%. Higher numbers usually mean borrowing, or new tokens.",
    header: ["Option", "Rate today", "Paid in"],
    lend: "Lend SOL on Kamino",
    staked: "Staked SOL (JitoSOL)",
    borrowCost: "Borrowing SOL on Kamino costs",
    loop: "Loop staked SOL 5 times",
    about: (pct) => `about ${pct}`,
    note: "Looping stakes SOL, borrows SOL against it and stakes again. If borrowing costs more than staking pays, it earns less than nothing, and it can be liquidated.",
    prompt: "A screen shows a much higher rate on SOL. What do you ask first?",
    choices: {
      a: { label: "Who pays it, and how could I lose it?", feedback: "Yes. Big rates come from loans, new tokens or one lucky day." },
      b: { label: "How fast can I double my money?", feedback: "A big number says nothing about how you could lose it." },
      c: { label: "Nothing, higher is better", feedback: "Higher usually means more risk somewhere." },
    },
    feedback: "On R$1,000, a few points of rate are a few reais a year. SOL's price moves more in a day.",
    source: (asOf) => `Kamino and Jito public APIs, read ${asOf}`,
  },
};

/** How the drop lessons write a day and money: English as before, other languages through shared/i18n/format.ts. */
interface DropFormat {
  day: (day: string) => string;
  brl: (n: number) => string;
  usd: (n: number) => string;
  pct: (n: number) => string;
}

const ENGLISH_DROP_FORMAT: DropFormat = { day: shortDay, brl, usd, pct: (n) => `${n.toFixed(1)}%` };

function dropFormat(tr: Tr): DropFormat {
  if (tr.locale === "en") return ENGLISH_DROP_FORMAT;
  const months = tr.copy.dates.monthsShort;
  return {
    day: (day) => {
      const [y, m, d] = day.split("-");
      return `${Number(d)} ${months[Number(m) - 1] ?? m} ${y.slice(2)}`;
    },
    brl: (n) => formatMoney(Math.round(n), "BRL", tr.locale),
    usd: (n) => formatMoney(n, "USD", tr.locale, { decimals: 2 }),
    pct: (n) => formatPercent(n, tr.locale),
  };
}

const paragraphs = (...parts: string[]) => parts.join("\n\n");

const choice = (id: string, text: ChoiceText, correct = false): Choice => (correct ? { id, ...text, correct } : { id, ...text });

export const LESSONS: Lesson[] = [
  // USDC first: what the saver holds, who stands behind it and who can block it. Kept from the
  // "Crypto from zero" track removed on 12 Dec 2026 (roast 1.0.7): Ask links to it.
  {
    id: "what-stablecoin",
    number: 1,
    track: "save",
    title: "What is a stablecoin?",
    bubble: "A stablecoin aims to stay worth one dollar, because its issuer holds money behind it.",
    read: paragraphs(
      "A stablecoin is a token that aims to stay worth one US dollar. The issuer keeps reserves for the tokens it issues. For USDC, Circle says these are cash and short US government debt. One USDC trades for about one dollar because those reserves exist.",
      "A stablecoin is not a bank deposit. The FGC does not cover it, and no central bank stands behind it. If the issuer failed, you would depend on its reserves.",
      "The issuer can also block one account, for example on a court order. On Solana, USDC, USDT and USDG all have that power written into the token. USDG's issuer can even move tokens out of any account. Plunko's Check a token shows who holds which power.",
    ),
    interaction: {
      type: "choice",
      prompt: "What is true of the USDC in your Plunko wallet?",
      choices: [
        {
          id: "a",
          label: "Circle can block one account, for example on a court order",
          correct: true,
          feedback: "Yes. The issuers of USDT and USDG can do the same.",
        },
        {
          id: "b",
          label: "The FGC covers it, like a bank deposit",
          feedback: "No. A stablecoin is not a bank deposit, so the FGC does not cover it.",
        },
        {
          id: "c",
          label: "Nobody can ever block it",
          feedback: "Not quite. Circle can block one account, and so can the issuers of USDT and USDG.",
        },
      ],
    },
    feedback: "A stablecoin rests on its issuer's reserves, not on a bank, and its issuer can block one account.",
    source: "Circle's USDC reserve reports (cash and short US Treasuries). USDC, USDT and USDG mints on Solana have a freeze authority, and USDG a permanent delegate, read on-chain 11 Dec 2026",
    lpArmy: "Basics: Key Terms",
  },
  // Four lessons back from the "Crypto from zero" track (founder, 12 Dec 2026): who holds the
  // money, how a transfer works, what an exchange costs and how scams start. Bitcoin and the other
  // intro lessons stay out.
  {
    id: "who-holds",
    number: 2,
    track: "save",
    title: "Who holds your money? Custodial vs non-custodial",
    bubble: "Custodial means a company holds it for you. Non-custodial means only you can open it.",
    read: paragraphs(
      "Custodial means a bank or an exchange holds your money for you. That is easy: they can reset your password. But they can also freeze it, limit what you take out, or fail. In Argentina in December 2001, banks limited cash withdrawals for months. In Bolivia in 2023, many people could not take their dollars out of their banks.",
      "Non-custodial means only your key, or the sign-in that unlocks it, can open the account. Plunko works this way. When you sign in with Google, Apple or email, Coinbase makes a wallet for you and secures that sign-in. Plunko never holds your keys or your money.",
      "The catch: nobody can reset it for you the way a bank can. Protect your Google, Apple or email account, and turn on two-step sign-in.",
    ),
    interaction: {
      type: "choice",
      prompt: "Your Plunko account is non-custodial. What does that mean for you?",
      choices: [
        {
          id: "a",
          label: "Only my sign-in opens it, so I protect that sign-in",
          correct: true,
          feedback: "Yes. Keep your Google, Apple or email account well protected.",
        },
        {
          id: "b",
          label: "Plunko can reset it if I lose access",
          feedback: "No. Plunko never holds your keys, so it can't open or reset your account.",
        },
        {
          id: "c",
          label: "A bank holds it for me",
          feedback: "No bank holds it. A bank holding it would be the custodial kind.",
        },
      ],
    },
    feedback: "Custodial is easy to reset but the holder can freeze it. Non-custodial is yours, so guard the sign-in.",
    source: "Argentina: Decree 1570/2001 of 1 Dec 2001 (the corralito). Bolivia: bank dollar shortages reported through 2023",
    lpArmy: "Basics: Key Terms",
  },
  {
    id: "transfers",
    number: 3,
    track: "save",
    title: "Accounts, addresses and transfers",
    bubble: "An address is like an account number. A transfer can't be undone, so check it first.",
    read: paragraphs(
      "Every wallet has an address: a long string of letters and numbers. It works like an account number. You can share it with anyone who wants to send you money, and nobody can take anything out with it.",
      "A transfer on Solana usually settles within seconds, at any hour, any day. Once it is done, it is final. There is no bank to call and no chargeback. If you send to a wrong address, the money is gone, so check the first and last few characters before you confirm.",
      "The network fee for a transfer is a small fraction of one cent. For wallets made at a Plunko sign-in, Plunko pays that fee for you.",
    ),
    interaction: {
      type: "choice",
      prompt: "You sent USDC to a wrong address. What can you do?",
      choices: [
        {
          id: "a",
          label: "Usually nothing. A transfer can't be reversed",
          correct: true,
          feedback: "Yes. That is why you check the address before you confirm.",
        },
        {
          id: "b",
          label: "Ask Plunko to reverse it",
          feedback: "Plunko can't. Nobody can reverse a finished transfer.",
        },
        {
          id: "c",
          label: "Wait a few days for a refund",
          feedback: "No refund comes. The transfer is final.",
        },
      ],
    },
    feedback: "An address is fine to share, a transfer is final, and the network fee is under a cent.",
    source: "Solana docs, transaction fees: 5,000 lamports (0.000005 SOL) per signature",
    lpArmy: "Basics: Transactions",
  },
  {
    id: "exchanges-pix",
    number: 4,
    track: "save",
    title: "Exchanges",
    bubble: "An exchange turns your money into digital dollars. It is a separate company with its own price.",
    read: paragraphs(
      "To turn your local money into digital dollars, someone has to change it for you. That is an exchange. Once you hold USDC there, you can send it on Solana to your own wallet, and Plunko shows it.",
      "An exchange is a separate company, not Plunko. Its price has a few parts. The spread is the gap between the price it buys at and the price it sells at. Then come its own fee and its fee to send. A good exchange shows the full price before you pay, so you can compare it with another one.",
      "Many exchanges also hold money for their customers. That is custodial: you depend on them to let you take your money out. Plunko sends your dollars to your own wallet instead.",
    ),
    interaction: {
      type: "choice",
      prompt: "An exchange shows you a price for US$100 of digital dollars. What is in it?",
      choices: [
        {
          id: "a",
          label: "Its rate, with the spread, and its fees",
          correct: true,
          feedback: "Yes. Compare every part before you pay.",
        },
        {
          id: "b",
          label: "Nothing, the exchange is free",
          feedback: "An exchange always costs something. Read every part before you pay.",
        },
        {
          id: "c",
          label: "Only the fee to send",
          feedback: "Its rate and spread are in it too.",
        },
      ],
    },
    feedback: "An exchange is a separate company. Read the full price, spread and fees, before you pay.",
    source: "How exchanges price a purchase: the buy-sell spread, the exchange's own fee and a withdrawal fee",
    lpArmy: "Basics: Exchanges, Aggregators, Validators",
  },
  {
    id: "scams",
    number: 5,
    track: "save",
    title: "Scams to spot",
    bubble: "Nobody from Plunko will ever ask for your code or password. Anyone who asks is not Plunko.",
    read: paragraphs(
      "Most losses start with a message, not a hack. Learn four signs.",
      "One: someone asks for your sign-in code, password or recovery words. Plunko never asks for them, not in the app, not by email, not in a chat.",
      "Two: a promise of a fixed high return, or of doubling your money. Real returns move, and nobody can promise them.",
      "Three: “support” that writes to you first in a DM on WhatsApp, Telegram or Instagram, and rushes you to act.",
      "Four: a token with a famous name but a different issuer. Anyone can copy a name like USDC. Before you trust a token, check who issued it. Plunko's Check a token shows whether it is the real one.",
    ),
    interaction: {
      type: "choice",
      prompt: "A message says it is Plunko support and asks for your sign-in code to fix your account. What do you do?",
      choices: [
        {
          id: "a",
          label: "Not share it. Plunko never asks for it",
          correct: true,
          feedback: "Yes. Whoever has the code can open your account.",
        },
        {
          id: "b",
          label: "Send it, so they can fix my account",
          feedback: "Never. Whoever has the code can open your account and move your money.",
        },
        {
          id: "c",
          label: "Ask them to prove who they are first",
          feedback: "No proof makes it fine. Plunko never asks for your code.",
        },
      ],
    },
    feedback: "No code or password to anyone, no promised returns, and check a token's issuer, not its name.",
    source: "Plunko teaching example",
    lpArmy: "Basics: Key Terms",
    link: { label: "Check a token", href: "/advanced/check" },
  },
  {
    id: "what-lending",
    number: 6,
    track: "save",
    title: "What is lending?",
    bubble:
      "Lending means people borrow your dollars and pay interest. You can ask for them back.",
    interaction: {
      type: "choice",
      prompt: "You lend your dollars in a lending app. Who pays you interest?",
      choices: [
        {
          id: "a",
          label: "The people who borrow them",
          correct: true,
          feedback: "Yes. Borrowers pay interest, and the app keeps a share.",
        },
        {
          id: "b",
          label: "Plunko",
          feedback: "Plunko never pays you. Borrowers do.",
        },
        {
          id: "c",
          label: "Nobody, it grows by itself",
          feedback: "Money does not grow by itself. Someone pays for using it.",
        },
      ],
    },
    feedback: "Interest is what borrowers pay to use your dollars for a while.",
    source: "Plunko teaching example",
    lpArmy: "Lending basics",
  },
  {
    id: "rate-moves",
    number: 7,
    track: "save",
    title: "Why does the rate move?",
    bubble:
      "When most dollars are lent out, the rate rises. Taking yours out also gets harder.",
    interaction: {
      type: "choice",
      prompt:
        "On 30 Oct 2026, 95% of Kamino's USDC was lent out. What happened?",
      choices: [
        {
          id: "a",
          label: "The rate jumped, and taking money out got hard",
          correct: true,
          feedback:
            "Yes. The rate hit 23% that day, and little was free to take out.",
        },
        {
          id: "b",
          label: "Nothing changed",
          feedback: "A lot changed. The rate jumped and withdrawals got hard.",
        },
        {
          id: "c",
          label: "The rate fell to zero",
          feedback:
            "The opposite. Almost everything lent out pushes the rate up.",
        },
      ],
    },
    feedback: "A sudden high rate often means money is hard to take out.",
    source: "Kamino API, USDC daily history, read 6 Dec 2026",
    lpArmy: "Interest rates",
  },
  {
    id: "rate-risk",
    number: 8,
    track: "save",
    title: "Higher rate, more risk",
    bubble:
      "A higher rate usually pays you for a bigger risk. Always ask how you could lose it.",
    interaction: {
      type: "choice",
      prompt: "A post shows a big yearly rate. What do you ask first?",
      choices: [
        {
          id: "a",
          label: "How could I lose it?",
          correct: true,
          feedback: "Yes. Then ask who pays, and if you can take it out today.",
        },
        {
          id: "b",
          label: "How fast can I get rich?",
          feedback: "A big number says nothing about how you could lose it.",
        },
        {
          id: "c",
          label: "Nothing, big is good",
          feedback:
            "Big rates often come from rewards that stop, or bigger risks.",
        },
      ],
    },
    feedback:
      "Even USDC carries a risk: Circle can freeze it. Plunko's Check shows that.",
    source: "Plunko teaching example",
    lpArmy: "Risk and return",
  },
  {
    id: "who-can-freeze",
    number: 9,
    track: "save",
    title: "Who can freeze your money?",
    bubble: "No bank or app holds your dollars. Every digital dollar's issuer can block one wallet.",
    interaction: {
      type: "choice",
      prompt: "Your bank stops paying out dollars, as Bolivia's banks did in 2023. What happens to your Plunko savings?",
      choices: [
        {
          id: "a",
          label: "Nothing. They are in my own wallet",
          correct: true,
          feedback: "Yes. No bank, cooperative or app holds them, so none of them can stop paying them out.",
        },
        {
          id: "b",
          label: "Plunko freezes them too",
          feedback: "Plunko can't. It never holds your money, and your own wallet signs every move.",
        },
        {
          id: "c",
          label: "Nobody can ever freeze them",
          feedback: "Not quite. The company behind each digital dollar can block one wallet, for example on a court order. For USDC, that is Circle.",
        },
      ],
    },
    feedback: "Every digital dollar's issuer can block one wallet; for USDC, the one Plunko uses, that is Circle. Plunko, banks and cooperatives can't.",
    source: "USDC's mint on Solana has a freeze authority, read on-chain 10 Dec 2026; USDT's and USDG's mints have one too",
    lpArmy: "Custody basics",
  },
  {
    id: "swap-jar",
    number: 10,
    track: "words",
    title: "What is a pool?",
    bubble:
      "A pool is a shared jar of two coins. People swap by trading with the jar.",
    interaction: {
      type: "choice",
      prompt: "Someone swaps SOL for USDC. What happens to the jar?",
      choices: [
        {
          id: "a",
          label: "It gains SOL and loses USDC",
          correct: true,
          feedback: "Yes. One coin goes in, the other comes out.",
        },
        {
          id: "b",
          label: "It stays exactly the same",
          feedback: "Not quite. A swap always changes what is in the jar.",
        },
        {
          id: "c",
          label: "It gains both coins",
          feedback:
            "Not quite. The jar gives one coin out for the one it receives.",
        },
      ],
    },
    feedback: "A pool is just two coins in a jar that swappers trade against.",
    source: "Plunko teaching example",
    lpArmy: "LP basics",
  },
  {
    id: "fee-coins",
    number: 11,
    track: "words",
    title: "Where do tips come from?",
    bubble:
      "Every swap leaves a small tip in the jar. Pool owners share those tips.",
    interaction: {
      type: "tap",
      button: "Make a swap",
      unit: "cents in tips",
      perTap: 4,
      max: 10,
      resultLine:
        "Ten swaps left behind 40 cents. Real fee rates differ by pool.",
    },
    feedback:
      "More swaps usually means more tips. Nobody can promise how many.",
    source: "Plunko teaching example (4 cents per swap is pretend)",
    lpArmy: "Fees and volume",
  },
  {
    id: "why-supply",
    number: 12,
    track: "words",
    title: "Why add coins?",
    bubble:
      "Swappers need coins in the jar. You add coins, and you earn a share of tips.",
    interaction: {
      type: "choice",
      prompt: "Why would a pool pay you?",
      choices: [
        {
          id: "a",
          label: "You make swaps possible",
          correct: true,
          feedback: "Right. Without coins in the jar there is nothing to swap.",
        },
        {
          id: "b",
          label: "Plunko gives a bonus",
          feedback: "Plunko never pays you. Tips come from swappers.",
        },
        {
          id: "c",
          label: "The price always goes up",
          feedback: "Prices can go either way. Tips are the payment.",
        },
      ],
    },
    feedback:
      "You are paid in tips for keeping swaps possible, not for the price going up.",
    source: "Plunko teaching example",
    lpArmy: "Liquidity provision",
  },
  {
    id: "shelves",
    number: 13,
    track: "pays",
    title: "Shelves, not one jar",
    bubble:
      "Some pools split coins onto shelves by price. Only the shelf at today's price earns.",
    interaction: {
      type: "choice",
      prompt: "The price is $150. Which shelf earns tips right now?",
      choices: [
        {
          id: "a",
          label: "The $140 to $160 shelf",
          correct: true,
          feedback: "Yes. $150 sits inside that shelf.",
        },
        {
          id: "b",
          label: "The $100 to $120 shelf",
          feedback: "That shelf is below today's price, so it waits.",
        },
        {
          id: "c",
          label: "The $200 to $220 shelf",
          feedback: "That shelf is above today's price, so it waits.",
        },
      ],
    },
    feedback:
      "Only the shelf at the current price is working. The rest are waiting.",
    source: "Plunko teaching example (DLMM bins)",
    lpArmy: "Concentrated liquidity",
  },
  {
    id: "in-range",
    number: 14,
    track: "pays",
    title: "In range, or out?",
    bubble: "A position earns only while the price is inside its range.",
    interaction: {
      type: "toggle",
      prompt: "Move the price to see what happens.",
      onLabel: "Price inside range",
      offLabel: "Price outside range",
      onText: "Earning tips. Your coins are doing their job.",
      offText: "Not earning. You mostly hold one coin until the price returns.",
    },
    feedback: "Out of range is not a loss by itself. It means tips pause.",
    source: "Plunko teaching example",
    lpArmy: "Ranges",
  },
  {
    id: "fees-vs-price",
    number: 15,
    track: "pays",
    title: "Tips versus price moves",
    bubble:
      "Tips can be small next to price moves. Both change what you end up with.",
    interaction: {
      type: "choice",
      prompt: "Tips added $2. The price move took away $5. Where did you land?",
      choices: [
        {
          id: "a",
          label: "About $3 behind",
          correct: true,
          feedback: "Yes. $2 minus $5 leaves you $3 behind.",
        },
        {
          id: "b",
          label: "About $2 ahead",
          feedback: "That counts the tips but forgets the price move.",
        },
        {
          id: "c",
          label: "Exactly even",
          feedback: "Not here. The price move was bigger than the tips.",
        },
      ],
    },
    feedback: "Always read tips and price moves together. The jar shows both.",
    source: "Plunko teaching example",
    lpArmy: "Impermanent loss",
  },
  {
    id: "token-check",
    number: 16,
    track: "leap",
    title: "Check the coin first",
    bubble: "Before adding a coin, check who can mint more or freeze it.",
    interaction: {
      type: "choice",
      prompt: "A coin's owner can freeze your coins. What does Plunko say?",
      choices: [
        {
          id: "a",
          label: "Worth a closer look",
          correct: true,
          feedback: "Yes. That is a power worth understanding first.",
        },
        {
          id: "b",
          label: "Nothing to worry about",
          feedback:
            "Plunko never waves a freeze power through. It deserves a closer look.",
        },
        {
          id: "c",
          label: "Nothing to see",
          feedback: "A freeze power is worth a pause.",
        },
      ],
    },
    feedback:
      "Plunko checks mint, freeze and lookalike names so you do not have to guess.",
    source: "Plunko token check",
    lpArmy: "Token risk",
  },
  {
    id: "start-small",
    number: 17,
    track: "leap",
    title: "Start small",
    bubble:
      "Your first step can be tiny. Learn with a little before using more.",
    interaction: {
      type: "choice",
      prompt: "Which first step is gentlest?",
      choices: [
        {
          id: "a",
          label: "A small amount you can afford to watch",
          correct: true,
          feedback: "Yes. Small lets you learn without stress.",
        },
        {
          id: "b",
          label: "Everything at once",
          feedback: "That leaves no room to learn. Start smaller.",
        },
        {
          id: "c",
          label: "Borrow to add more",
          feedback: "Plunko never suggests borrowing for this.",
        },
      ],
    },
    feedback: "Start with an amount you could lose without losing sleep.",
    source: "Plunko teaching example",
    lpArmy: "Risk management",
  },
  {
    id: "collect-tips",
    number: 18,
    track: "leap",
    title: "Collecting your tips",
    bubble: "Tips wait in your position. You choose when to collect them.",
    interaction: {
      type: "choice",
      prompt: "Before collecting, what should you check?",
      choices: [
        {
          id: "a",
          label: "Where the tips will go",
          correct: true,
          feedback:
            "Yes. Plunko shows the exact destination before anything is sent.",
        },
        {
          id: "b",
          label: "Nothing, just tap",
          feedback: "Always look at where tips are going first.",
        },
        {
          id: "c",
          label: "Only the total",
          feedback: "The total matters, but so does the destination.",
        },
      ],
    },
    feedback: "Plunko shows a preview first. On the web nothing is ever sent.",
    source: "Plunko claim preview",
    lpArmy: "Claiming fees",
  },
  ...dropLessons(),
];

/** Built from the dated snapshot in shared/data/drop-replays.json, so every number is real. */
function dropLessons(words: DropWords = DROP_WORDS, f: DropFormat = ENGLISH_DROP_FORMAT): Lesson[] {
  const asOf = f.day(DROP.fetchedAt.slice(0, 10));
  const weekly = weeklyTable(1000, 8);
  const lev = leverageTable(1.5);
  const liquidated = lev.filter((r) => r.liquidatedOn).length;
  const below = lev.filter((r) => r.endBrl < r.solOnlyBrl).length;
  const { usd: sol } = DROP.solDaily;
  const yearFall = Math.round((1 - sol[sol.length - 1] / sol[0]) * 100);
  const stay = poolReplay(100, null);
  const move24 = poolReplay(100, 24);
  const move6 = poolReplay(100, 6);
  const pool = DROP.pool.address;
  const bidAsk = bidAskStarts().map((h) => bidAskReplay(h, 20));
  const { weekly: w, borrow: b, pool: p, bidask: ba, rates: r } = words;

  return [
    {
      id: "drop-weekly",
      number: 19,
      track: "drop",
      title: w.title,
      bubble: w.bubble,
      interaction: {
        type: "replay",
        header: [...w.header],
        rows: weekly.map((row) => ({ label: f.day(row.start), cells: [f.brl(row.allAtOnce), f.brl(row.weekly)] })),
        note: w.note(asOf),
        prompt: w.prompt,
        choices: [choice("a", w.choices.a, true), choice("b", w.choices.b), choice("c", w.choices.c)],
      },
      feedback: w.feedback,
      source: w.source(asOf),
      lpArmy: "Dollar-cost averaging",
    },
    {
      id: "drop-borrow",
      number: 20,
      track: "drop",
      title: b.title,
      bubble: b.bubble,
      interaction: {
        type: "replay",
        header: [...b.header],
        rows: lev.map((row) => ({
          label: f.day(row.start),
          cells: [row.liquidatedOn ? b.liquidated(f.day(row.liquidatedOn)) : f.brl(row.endBrl), f.brl(row.solOnlyBrl)],
        })),
        note: b.note,
        prompt: b.prompt,
        choices: [
          { id: "a", label: b.belowLabel(below, lev.length), correct: true, feedback: b.belowFeedback(liquidated) },
          choice("b", b.choices.b),
          choice("c", b.choices.c),
        ],
      },
      feedback: b.feedback(Math.round(fallToLiquidation(1.5) * 100), yearFall),
      source: b.source(asOf),
      lpArmy: "Leverage and liquidation",
    },
    {
      id: "drop-pool",
      number: 21,
      track: "drop",
      title: p.title,
      bubble: p.bubble,
      interaction: {
        type: "replay",
        header: [...p.header],
        rows: [
          { label: p.leave, cells: [f.usd(stay.value + stay.tips), f.usd(stay.tips)] },
          { label: p.move24(move24.moves), cells: [f.usd(move24.value + move24.tips), f.usd(move24.tips)] },
          { label: p.move6(move6.moves), cells: [f.usd(move6.value + move6.tips), f.usd(move6.tips)] },
          { label: p.hold, cells: [f.usd(poolHoldValue(100)), "—"] },
          { label: p.keep(f.usd(100).replace(/[.,]00$/, "")), cells: [f.usd(100), "—"] },
        ],
        note: p.note(`${pool.slice(0, 4)}…${pool.slice(-4)}`, DROP.pool.binStep),
        prompt: p.prompt,
        choices: [choice("a", p.choices.a, true), choice("b", p.choices.b), choice("c", p.choices.c)],
      },
      feedback: p.feedback,
      source: p.source(asOf),
      lpArmy: "Range management",
    },
    {
      id: "drop-bidask",
      number: 22,
      track: "drop",
      title: ba.title,
      bubble: ba.bubble,
      interaction: {
        type: "replay",
        header: [...ba.header],
        rows: bidAsk.map((row) => ({ label: `${f.day(row.start)} · ${f.usd(row.startPrice)}`, cells: [f.usd(row.end), f.usd(row.solAtStart)] })),
        note: ba.note(asOf),
        prompt: ba.prompt,
        choices: [choice("a", ba.choices.a, true), choice("b", ba.choices.b), choice("c", ba.choices.c)],
      },
      feedback: ba.feedback,
      source: ba.source(asOf),
      lpArmy: "Liquidity shapes",
    },
    {
      id: "drop-rates",
      number: 23,
      track: "drop",
      title: r.title,
      bubble: r.bubble,
      interaction: {
        type: "replay",
        header: [...r.header],
        rows: [
          { label: r.lend, cells: [f.pct(DROP.kamino.solSupplyPct), "SOL"] },
          { label: r.staked, cells: [f.pct(DROP.jitoApyPct), "SOL"] },
          { label: r.borrowCost, cells: [f.pct(DROP.kamino.solBorrowPct), "SOL"] },
          { label: r.loop, cells: [r.about(f.pct(loopPct(5))), "SOL"] },
        ],
        note: r.note,
        prompt: r.prompt,
        choices: [choice("a", r.choices.a, true), choice("b", r.choices.b), choice("c", r.choices.c)],
      },
      feedback: r.feedback,
      source: r.source(asOf),
      lpArmy: "Yield sources",
    },
  ];
}

// ---- the words of a lesson, per language ------------------------------------------------------

export interface ChoiceText {
  label: string;
  feedback: string;
}

export type InteractionText =
  | { prompt: string; choices: Readonly<Record<string, ChoiceText>> }
  | { button: string; unit: string; resultLine: string }
  | { prompt: string; onLabel: string; offLabel: string; onText: string; offText: string };

/** Every word of one fixed lesson; ids, numbers and links stay in the lesson itself. */
export interface LessonText {
  title: string;
  bubble: string;
  read?: string;
  feedback: string;
  source: string;
  interaction: InteractionText;
  /** The label of the screen the lesson points to, when it has one. */
  link?: string;
}

/** The fixed lessons' words, keyed by lesson id: what the English catalog gathers and every language fills. */
export function lessonTexts(lessons: readonly Lesson[] = LESSONS): Record<string, LessonText> {
  const out: Record<string, LessonText> = {};
  for (const l of lessons) {
    if (l.track === "drop") continue;
    const it = l.interaction;
    const interaction: InteractionText =
      it.type === "tap"
        ? { button: it.button, unit: it.unit, resultLine: it.resultLine }
        : it.type === "toggle"
          ? { prompt: it.prompt, onLabel: it.onLabel, offLabel: it.offLabel, onText: it.onText, offText: it.offText }
          : { prompt: it.prompt, choices: Object.fromEntries(it.choices.map((c) => [c.id, { label: c.label, feedback: c.feedback }])) };
    out[l.id] = {
      title: l.title,
      bubble: l.bubble,
      ...(l.read ? { read: l.read } : {}),
      feedback: l.feedback,
      source: l.source,
      interaction,
      ...(l.link ? { link: l.link.label } : {}),
    };
  }
  return out;
}

/** One fixed lesson with another language's words laid over it; a missing word keeps the English. */
function withText(lesson: Lesson, text: LessonText | undefined): Lesson {
  if (!text) return lesson;
  const it = lesson.interaction;
  const ti = text.interaction;
  let interaction: Interaction = it;
  if (it.type === "tap" && "button" in ti) interaction = { ...it, button: ti.button, unit: ti.unit, resultLine: ti.resultLine };
  else if (it.type === "toggle" && "onLabel" in ti) interaction = { ...it, ...ti };
  else if (it.type === "choice" && "choices" in ti)
    interaction = { ...it, prompt: ti.prompt, choices: it.choices.map((c) => ({ ...c, ...(ti.choices[c.id] ?? {}) })) };
  return {
    ...lesson,
    title: text.title,
    bubble: text.bubble,
    read: text.read ?? lesson.read,
    feedback: text.feedback,
    source: text.source,
    interaction,
    link: lesson.link && text.link ? { ...lesson.link, label: text.link } : lesson.link,
  };
}

const LESSONS_BY_LOCALE = new Map<string, Lesson[]>();

/** Every lesson in the screen's language; English (and no `tr`) is LESSONS itself. */
export function lessonsFor(tr?: Tr): Lesson[] {
  if (!tr || tr.locale === "en") return LESSONS;
  const cached = LESSONS_BY_LOCALE.get(tr.locale);
  if (cached) return cached;
  const words = tr.copy.learn;
  const fixed = LESSONS.filter((l) => l.track !== "drop").map((l) => withText(l, words.lessons[l.id]));
  const built = [...fixed, ...dropLessons(words.drop, dropFormat(tr))];
  LESSONS_BY_LOCALE.set(tr.locale, built);
  return built;
}

/** The tracks in the screen's language. */
export function tracksFor(tr?: Tr): Track[] {
  if (!tr || tr.locale === "en") return TRACKS;
  return TRACKS.map((t) => ({ ...t, ...tr.copy.learn.tracks[t.id] }));
}

/** The badges in the screen's language. */
export function badgeDefsFor(tr?: Tr): BadgeDef[] {
  if (!tr || tr.locale === "en") return BADGES;
  return BADGES.map((b) => ({ ...b, ...tr.copy.learn.badges[b.id] }));
}

export function getLesson(id: string, tr?: Tr): Lesson | undefined {
  return lessonsFor(tr).find((l) => l.id === id);
}

// ---- how a lesson links to the goal's plan ----------------------------------------------------

/** What each saving lesson explains about the user's own plan, as the end of "Up next · …". */
export const LESSON_PLAN_NOTE: Readonly<Record<string, string>> = Object.freeze({
  "what-lending": "how your steady part earns",
  "rate-moves": "why your plan's rate changes every day",
  "rate-risk": "why your higher part can make you wait",
  "who-can-freeze": "who can freeze your money",
});

/** What the user now knows about their plan, said once the lesson is finished. */
export const LESSON_DONE_LINE: Readonly<Record<string, string>> = Object.freeze({
  "what-lending": "Done. Now you know who pays your steady part.",
  "rate-moves": "Done. Now you know why your plan's rate changes every day.",
  "rate-risk": "Done. Now you know why your higher part can make you wait.",
  "who-can-freeze": "Done. Now you know who can freeze your money, and who can't.",
});

export const LESSON_SEE_PLAN = "See it in my plan";
/** The text link on a plan part whose lesson is finished. It says what the user did, nothing more. */
export const LEARNED_PART = "You learned this part";

/** "Done", "Up next · how your steady part earns", "Later · why your plan's rate changes every day". */
export function lessonStatusLine(lessonId: string, done: boolean, isCurrent: boolean, tr?: Tr): string {
  const words = tr?.copy.learn.status ?? LESSON_STATUS;
  if (done) return words.done;
  const note = (tr?.copy.learn.planNote ?? LESSON_PLAN_NOTE)[lessonId];
  const when = isCurrent ? words.upNext : words.later;
  return note ? `${when} · ${note}` : when;
}

/** The words of a lesson's place on the path. */
export const LESSON_STATUS = Object.freeze({ done: "Done", upNext: "Up next", later: "Later" });

/** The finished lesson behind a plan part, or null: the steady part's is lending, the higher part's is rate and risk. */
export function learnedLessonFor(partId: string, completed: readonly string[]): string | null {
  const lesson = partId === "steady" ? "what-lending" : partId === "higher" ? "rate-risk" : null;
  return lesson && completed.includes(lesson) ? lesson : null;
}

/** The saving track's blurb names the goal once there is one. `phrase` is the goal mid-sentence. */
export function trackBlurb(track: Track, phrase: string | null, tr?: Tr): string {
  return track.id === "save" && phrase ? (tr?.copy.learn.saveBlurb ?? saveBlurb)(phrase) : track.blurb;
}

/** The saving track's blurb once the goal has a name. */
export const saveBlurb = (phrase: string) => `How your plan for ${phrase} earns, how it can stop, and who can freeze it.`;

export function nextLessonId(completed: string[]): string | null {
  return LESSONS.find((l) => !completed.includes(l.id))?.id ?? null;
}

export const XP_PER_LESSON = 10;

export interface BadgeDef {
  id: string;
  title: string;
  description: string;
}

export const BADGES: BadgeDef[] = [
  {
    id: "first-drop",
    title: "First drop",
    description: "Finish your first lesson.",
  },
  {
    id: "saver",
    title: "Steady saver",
    description: "Finish the saving track.",
  },
  {
    id: "pay-day",
    title: "Pay day",
    description: "Finish the track on how a pool pays.",
  },
  {
    id: "drop-ready",
    title: "Drop ready",
    description: "Finish the track on price drops.",
  },
  { id: "leaper", title: "Ready to leap", description: "Finish every lesson." },
];

/** Badges reward finished lessons only, never a simulated trade or an opened position. */
export function badgesFor(completed: string[]): string[] {
  const done = new Set(completed);
  const trackDone = (t: TrackId) =>
    LESSONS.filter((l) => l.track === t).every((l) => done.has(l.id));
  const out: string[] = [];
  if (completed.length >= 1) out.push("first-drop");
  if (trackDone("save")) out.push("saver");
  if (trackDone("pays")) out.push("pay-day");
  if (trackDone("drop")) out.push("drop-ready");
  if (LESSONS.every((l) => done.has(l.id))) out.push("leaper");
  return out;
}
