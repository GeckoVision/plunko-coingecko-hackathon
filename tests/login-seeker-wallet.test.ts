import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { copyFor } from "../shared/i18n/catalog";
import { LOGIN_COPY } from "../shared/login-copy";
import { loginOrder } from "../shared/login-order";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

// Hackathon track (Solana Mobile Seeker, founder 12 Dec 2026): judges sign in through the Mobile
// Wallet Adapter with the Fake Wallet app, so on Android the wallet cannot hide under "More ways".
describe("sign-in: the Seeker wallet up front on Android", () => {
  it("Android: Google, then the wallet, then email and Look around first, with nothing to expand", () => {
    expect(loginOrder("android")).toEqual(["social", "wallet", "email", "preview"]);
    expect(loginOrder("android")).not.toContain("more");
  });

  it("iOS and web keep today's order, the wallet closed under More ways to sign in", () => {
    for (const platform of ["ios", "web"]) {
      expect(loginOrder(platform), platform).toEqual(["social", "email", "preview", "more"]);
    }
  });

  it("the phone screen draws its options from loginOrder, keyed by the platform", () => {
    const native = read("components/kobby/login-options.native.tsx");
    expect(native).toMatch(/loginOrder\(Platform\.OS\)/);
    // The up-front step renders the same walletCard the disclosure holds: one card, one handler.
    const wallet = native.slice(native.indexOf('case "wallet":'), native.indexOf('case "email":'));
    expect(wallet).toMatch(/\{walletCard\}/);
    expect(wallet).not.toMatch(/AdvancedDisclosure/);
    const more = native.slice(native.indexOf('case "more":'));
    expect(more).toMatch(/<AdvancedDisclosure title=\{LOGIN_COPY\.more\.title\}>[\s\S]*\{walletCard\}/);
  });

  it("the wallet button runs the existing MWA sign-in, onWallet, and nothing new", () => {
    const native = read("components/kobby/login-options.native.tsx");
    const card = native.slice(native.indexOf("const walletCard"), native.indexOf("</Card>", native.indexOf("const walletCard")));
    expect(card).toMatch(/onPress=\{onWallet\}/);
    // Exactly one MWA sign-in path in the file.
    expect(native.match(/mwa\.signIn\(/g)).toHaveLength(1);
    expect(native.match(/async function onWallet\(/g)).toHaveLength(1);
    // Android names the Seeker wallet and the wallets that also answer; iOS keeps the old label.
    expect(native).toMatch(/seeker \? LOGIN_COPY\.wallet\.seeker\.button : LOGIN_COPY\.wallet\.button/);
    expect(native).toMatch(/LOGIN_COPY\.wallet\.seeker\.sub/);
  });

  it("names the button and its sub-line in all three languages, for any MWA wallet", () => {
    expect(LOGIN_COPY.wallet.seeker.button).toBe("Continue with Seeker wallet");
    expect(LOGIN_COPY.wallet.seeker.sub).toBe("Seed Vault, Phantom, Solflare or any Solana wallet app");
    const pt = copyFor("pt-BR").login.wallet.seeker;
    const es = copyFor("es").login.wallet.seeker;
    expect(pt.button).toBe("Continuar com a carteira Seeker");
    expect(pt.sub).toBe("Seed Vault, Phantom, Solflare ou qualquer app de carteira Solana");
    expect(es.button).toBe("Continuar con la billetera Seeker");
    expect(es.sub).toBe("Seed Vault, Phantom, Solflare o cualquier app de billetera de Solana");
  });

  it("the explainer names the wallet too, not only Google or email", () => {
    expect(LOGIN_COPY.social.explain).not.toMatch(/^Sign in with Google or email\./);
    expect(LOGIN_COPY.social.explain).toMatch(/wallet/);
    expect(copyFor("pt-BR").login.social.explain).toMatch(/carteira/);
    expect(copyFor("es").login.social.explain).toMatch(/billetera/);
  });
});

// The value line shows before the saver names a country, so no language names a country's own
// payment method there (founder, 12 Dec 2026).
describe("sign-in: the value line", () => {
  it("names no Pix in any language", () => {
    expect(LOGIN_COPY.lead).toBe("Save in dollars for a date that matters. Your money stays in your name.");
    expect(copyFor("pt-BR").login.lead).toBe("Guarde em dólares para uma data que importa. O seu dinheiro fica no seu nome.");
    expect(copyFor("es").login.lead).toBe("Ahorra en dólares para una fecha que importa. Tu dinero queda a tu nombre.");
  });
});
