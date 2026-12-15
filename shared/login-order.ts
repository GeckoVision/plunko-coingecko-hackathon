/**
 * The order of the ways in on the sign-in screen when Google and email are configured (CDP).
 * Android puts the wallet right after Google (founder, 12 Dec 2026): the Solana Mobile track
 * requires the Mobile Wallet Adapter sign-in and its judges test with the Fake Wallet app, so it
 * cannot sit closed under "More ways to sign in". MWA exists only on Android, so iOS and web keep
 * the wallet under the disclosure.
 */
export type LoginStep = "social" | "wallet" | "email" | "preview" | "more";

export function loginOrder(platform: string): readonly LoginStep[] {
  return platform === "android" ? ["social", "wallet", "email", "preview"] : ["social", "email", "preview", "more"];
}
