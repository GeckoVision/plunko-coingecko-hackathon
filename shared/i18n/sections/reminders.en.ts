// Local reminders (expo-notifications, scheduled on the phone only) and the Seeker saver badge, in
// English. Its own section so the catalog stays one spread line per part. Never import the catalog here.
export const REMINDERS_EN = {
  reminders: {
    promptTitle: "Want a reminder?",
    /** "Plunko can remind you each month on day 12 ..." */
    promptBody: (day: string) => `Plunko can remind you each month on day ${day} to make this month's deposit, tell you when you reach 25%, 50%, 75% and 100% of your goal, and tell you when the dollar's price moves.`,
    local: "The reminders are set on this phone. For price news the phone reads public prices; nothing about you is sent.",
    yes: "Yes, remind me",
    later: "Not now",
    on: "Reminders are on. You can turn them off on the Me tab.",
    denied: "Notifications are off for Plunko in your phone's settings. Turn them on there to get reminders.",
    settingsTitle: "Reminders",
    toggle: "Reminders and price news",
    settingsLine: (day: string) => `Each month on day ${day}, when you reach 25%, 50%, 75% and 100%, and when the dollar's price moves.`,
    channel: "Reminders",
    monthlyTitle: "Time for this month's deposit",
    monthlyBody: (goal: string) => `One more step toward ${goal}. Open Plunko when you are ready.`,
    milestoneTitle: (pct: string) => `You reached ${pct} of your goal`,
    milestoneBody: (goal: string) => `${goal} is getting closer. Keep going.`,
    doneTitle: "You reached your goal",
    doneBody: (goal: string) => `You saved what you planned for ${goal}.`,
    /** Price news (shared/price-news.ts). "The dollar rose 1.4% this week" */
    priceUpTitle: (pct: string) => `The dollar rose ${pct} this week`,
    priceDownTitle: (pct: string) => `The dollar fell ${pct} this week`,
    /** "1 digital dollar is R$5.77 now. It was R$5.69 a week ago. Price from CoinGecko." */
    priceBody: (now: string, before: string) => `1 digital dollar is ${now} now. It was ${before} a week ago. Price from CoinGecko.`,
    pegTitle: "USDC is off its price",
    pegBody: (price: string) => `1 USDC is ${price} now, not $1.00. Price from CoinGecko. Open Plunko to see what that means.`,
  },
  seekerBadge: {
    title: "Seeker saver",
    line: "Your wallet holds the Seeker Genesis Token.",
    a11y: "Badge: Seeker saver. Your wallet holds the Seeker Genesis Token.",
  },
};
