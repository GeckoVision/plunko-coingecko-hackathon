const { withAndroidManifest } = require("expo/config-plugins");

const BROWSABLE = "android.intent.category.BROWSABLE";

/**
 * Mobile Wallet Adapter discovers wallets through the solana-wallet URI scheme.
 * Expo does not add that <queries> entry by default. The MWA docs declare it as
 * VIEW + BROWSABLE + data scheme "solana-wallet"; without BROWSABLE, package
 * visibility on Android 11+ can hide installed wallets.
 */
module.exports = function withSolanaWalletQueries(config) {
  return withAndroidManifest(config, (result) => {
    const manifest = result.modResults.manifest;
    const queries = manifest.queries ?? [{}];
    const first = queries[0] ?? {};
    const intents = first.intent ?? [];
    let wallet = intents.find((intent) =>
      (intent.data ?? []).some((data) => data?.$?.["android:scheme"] === "solana-wallet"),
    );
    if (!wallet) {
      wallet = {
        action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
        data: [{ $: { "android:scheme": "solana-wallet" } }],
      };
      intents.push(wallet);
    }
    const categories = wallet.category ?? [];
    if (!categories.some((category) => category?.$?.["android:name"] === BROWSABLE)) {
      categories.push({ $: { "android:name": BROWSABLE } });
    }
    wallet.category = categories;
    first.intent = intents;
    queries[0] = first;
    manifest.queries = queries;
    return result;
  });
};
