import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CLAIM_PLATFORM_FEE_BPS } from "../lib/wallet/claim-guard";
import { PHONE_TRADE_POLICY, PLUNKO_FEE_BPS } from "../lib/wallet/phone-policy";
import type { Flag } from "../shared/kobby";
import { copyFor } from "../shared/i18n/catalog";
import { SIGN_STOP_LINE, ISSUER_LINE, TRUST_COPY, outcomeRows, riskVerdict, trustBadgeLine, trustLineFor, zeroFeeLine, zeroFeeRow } from "../shared/trust-copy";
import { TAKE_OUT_WALLET_LINE } from "../shared/take-out";
import { palette } from "../theme.config";
import { withoutComments } from "./helpers/copy-rules";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL = "So11111111111111111111111111111111111111112";
const RANDOM = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const flag = (key: string, tone: Flag["tone"]): Flag => ({ key, label: key, detail: key, tone });

describe("risk verdict", () => {
  it("is a conservative match only for a clean regulated dollar coin", () => {
    expect(riskVerdict([], [USDC]).level).toBe("conservative");
    expect(riskVerdict([], [USDC, SOL]).level).toBe("moderate");
    expect(riskVerdict([], [SOL]).title).toBe("Moderate");
  });
  it("is high risk for a look-alike, a risky extension, or two watch flags", () => {
    expect(riskVerdict([flag("X-impersonation", "watch")], [RANDOM]).level).toBe("high");
    expect(riskVerdict([flag("X-ext-permanentDelegate", "watch")], [RANDOM]).level).toBe("high");
    expect(riskVerdict([flag("X-mint", "watch"), flag("X-freeze", "watch")], [RANDOM]).body).toMatch(/Not recommended for savings goals/);
  });
  it("is moderate with one watch flag, and can't tell with only missing values", () => {
    expect(riskVerdict([flag("X-mint", "watch")], [USDC]).level).toBe("moderate");
    expect(riskVerdict([flag("X-unknown", "unknown")], [RANDOM]).level).toBe("unknown");
  });
  it("never claims safety", () => {
    const cases = [riskVerdict([], [USDC]), riskVerdict([], [SOL]), riskVerdict([flag("a-mint", "watch"), flag("a-freeze", "watch")], [RANDOM])];
    for (const v of cases) expect(`${v.title} ${v.body}`).not.toMatch(/\bsafe|guarantee/i);
  });
});

describe("outcome rows", () => {
  it("translates authorities and holders into Yes/No questions", () => {
    const rows = outcomeRows({ mint: RANDOM, mintAuthority: "none", freezeAuthority: RANDOM, top10Pct: 80 });
    expect(rows.map((r) => [r.question, r.answer])).toEqual([
      ["Can anyone print more of this token?", "No"],
      ["Can anyone freeze your tokens?", "Yes"],
      ["Do a few wallets hold most of it?", "Yes"],
    ]);
    expect(rows[1].tone).toBe("watch");
  });
  it("names the issuer for a regulated dollar coin and keeps missing values missing", () => {
    const rows = outcomeRows({ mint: USDC, mintAuthority: RANDOM, freezeAuthority: null, top10Pct: null });
    expect(rows[0]).toMatchObject({ answer: "Yes", tone: "info" });
    expect(rows[0].detail).toMatch(/Circle/);
    expect(rows[1].answer).toBe("Can't tell");
    expect(rows[2].answer).toBe("Can't tell");
  });
});

describe("trust line", () => {
  it("names providers, never raw endpoints", () => {
    const line = trustLineFor([
      { label: "CoinGecko onchain API (pro) /pools/megafilter" },
      { label: "Solana mainnet RPC getMultipleAccounts" },
    ]);
    expect(line).toBe("Verified via GeckoTerminal & Solana");
    expect(line).not.toMatch(/megafilter|getMultipleAccounts/);
    expect(trustLineFor([])).toBe("Source can't tell");
  });
});

describe("signing reviews", () => {
  it("print a $0 fee only because both fee paths are compiled at 0 bps", () => {
    expect(PHONE_TRADE_POLICY.platformFeeBps).toBe(0);
    expect(CLAIM_PLATFORM_FEE_BPS).toBe(0);
    expect(PLUNKO_FEE_BPS).toBe(0);
    // "$0" is true for a deposit, a swap or a claim; a withdrawal prints its earnings fee instead.
    expect(TRUST_COPY.zeroFee).toBe("Plunko fee: $0");
    expect(zeroFeeLine(PLUNKO_FEE_BPS)).toBe("Plunko fee: $0");
    expect(zeroFeeRow(PLUNKO_FEE_BPS)).toEqual({ label: "Plunko fee", value: "$0" });
    // A fee that is not 0 prints no "$0" anywhere.
    expect(zeroFeeLine(25)).toBeNull();
    expect(zeroFeeRow(25)).toBeNull();
  });
  it("never type the fee by hand: every screen reads PLUNKO_FEE_BPS", () => {
    const files = [
      "app/(tabs)/index.tsx",
      "app/plan/check.tsx",
      "app/plan/sign.tsx",
      "app/plan/track.tsx",
      "app/buy/swap.tsx",
      "components/kobby/trade-review.tsx",
      "components/kobby/vault-review.tsx",
      "shared/buy.ts",
    ];
    for (const file of files) {
      // Comments may name the fee; code and copy may not spell it out.
      const code = readFileSync(join(__dirname, "..", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/Plunko(&apos;s|'s)? fee/);
      expect(code, file).not.toMatch(/label="Plunko fee"|value: "\$0"/);
    }
    for (const file of ["components/kobby/trade-review.tsx", "components/kobby/vault-review.tsx", "app/plan/sign.tsx"]) {
      expect(readFileSync(join(__dirname, "..", file), "utf8"), file).toMatch(/<SignerLine feeBps=\{PLUNKO_FEE_BPS\}/);
    }
  });
  it("carry the signer line on the trade review and the claim screen", () => {
    for (const file of ["components/kobby/trade-review.tsx", "app/claim/[protocol]/[pool]/[position].tsx"]) {
      expect(readFileSync(join(__dirname, "..", file), "utf8")).toMatch(/<SignerLine feeBps=/);
    }
    expect(TRUST_COPY.signer).toBe("You review and sign every move from your own wallet. Plunko never holds your keys.");
  });
});

describe("text contrast (WCAG AA)", () => {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  it("keeps every text token at or above 4.5:1 on every light surface", () => {
    for (const fg of [palette.foreground, palette.muted, palette.primary, palette.warning, palette.error]) {
      for (const bg of [palette.background, palette.surface, palette.surface2, palette.accentSoft]) {
        expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Muted body text keeps room above the floor on the page background (light theme, 11 Dec 2026).
    expect(ratio(palette.muted, palette.background)).toBeGreaterThanOrEqual(5.5);
  });
  it("keeps the CSS tokens in step with theme.config.js", () => {
    const css = readFileSync(join(__dirname, "..", "src/global.css"), "utf8").toLowerCase();
    for (const token of ["muted", "accent", "primary", "accentSoft", "accentLine", "warning", "error"] as const) {
      expect(css, token).toContain(`--color-${token.toLowerCase()}: ${palette[token].toLowerCase()};`);
    }
  });

  // Founder ruling, 9 Dec 2026: the pufferfish blue replaces the orange. #0062FF is the logo's own
  // fill; on the light surfaces (founder, 11 Dec 2026) it is 4.4 to 5.0:1, under 4.5 on surface2
  // and accentSoft, so it is for fills, icons, borders and large text, and a deeper blue carries
  // every body-size blue word.
  it("uses the logo's blue as the only accent, with white text on blue fills", () => {
    const ui = readFileSync(join(__dirname, "..", "components/kobby/ui.tsx"), "utf8");
    const token = (name: string) => new RegExp(`\\b${name}: "(#[0-9A-Fa-f]{6})"`).exec(ui)?.[1] ?? "";
    const logo = readFileSync(join(__dirname, "..", "assets/images/source/plunko-favicon.svg"), "utf8");
    expect(palette.accent).toBe("#0062FF");
    expect(logo).toContain(`fill="${palette.accent}"`);
    // Button labels (15 px, not large text) on the accent fill: full 4.5:1.
    expect(token("onAccent")).not.toBe("");
    expect(ratio(token("onAccent"), palette.accent)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token("infoText"), token("infoSoft"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(token("watch") || palette.warning, token("watchSoft"))).toBeGreaterThanOrEqual(4.5);
    // Blue text (accentText = primary) clears body-text AA on every surface, info fills included.
    for (const bg of [palette.background, palette.surface, palette.surface2, palette.accentSoft, token("infoSoft")]) {
      expect(ratio(palette.primary, bg), `primary on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    // The accent as an icon, border or large display text on the light surfaces (3:1, WCAG
    // non-text and large text). It is not trusted with body text: on surface2 it misses 4.5:1.
    for (const bg of [palette.background, palette.surface, palette.surface2]) {
      expect(ratio(palette.accent, bg)).toBeGreaterThanOrEqual(3);
    }
    expect(ratio(palette.accent, palette.surface2)).toBeLessThan(4.5);
    expect(ui).toMatch(/accentText: palette\.primary/);
    // The orange left with the rebrand and does not come back.
    const tokens = `${readFileSync(join(__dirname, "..", "theme.config.js"), "utf8")}\n${ui}\n${readFileSync(join(__dirname, "..", "src/global.css"), "utf8")}`;
    expect(tokens).not.toMatch(/#FF7A1A|#FF9A4D|#FF8F3D|#1A0E05|#3A1F0A|#7A3A10/i);
  });

  it("never sets body-size text in the raw accent", () => {
    // K.accent as a text colour is only allowed on large display text (the 30 px and up titles);
    // body text uses K.accentText. Each hit must sit on a font-display line.
    const files = ["app/onboarding.tsx", "components/kobby/welcome-preview.tsx", "app/(tabs)/index.tsx", "app/plan/index.tsx", "app/profile/[id].tsx", "app/baskets.tsx", "app/basket/[id].tsx", "components/kobby/profile-ui.tsx", "components/kobby/backtest-card.tsx", "app/plan/sign.tsx"];
    for (const file of files) {
      for (const line of readFileSync(join(__dirname, "..", file), "utf8").split("\n")) {
        if (/color: K\.accent\b(?!Text|Soft|Line|Bright)/.test(line) && /<Text/.test(line)) expect(line, file).toMatch(/font-display/);
      }
    }
  });
});

describe("the trust badge", () => {
  const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

  it("is one line: the wallet signs, Plunko holds nothing, saving is free and the fee is on earnings", () => {
    // Not "$0": taking money out carries Plunko's 10% of earnings (founder, 13 Dec 2026), so the
    // badge says both truths in one line.
    const line = "Your wallet signs. Plunko never holds your money. Saving is free; Plunko keeps 10% of earnings when you withdraw.";
    expect(trustBadgeLine(0)).toBe(line);
    expect(trustBadgeLine(PLUNKO_FEE_BPS)).toBe(line);
    expect(trustBadgeLine(0)).not.toMatch(/\$0/);
    expect(TAKE_OUT_WALLET_LINE).toBe(line);
    // A fee above zero prints no fee claim at all.
    expect(trustBadgeLine(25)).toBe("Your wallet signs. Plunko never holds your money.");
    // "Plunko fee", never a bare "Fee: $0" or "zero fees": the network and the vault both charge.
    expect(trustBadgeLine(0)).not.toMatch(/(^|\. )Fee: \$0|zero fees/i);
  });

  it("keeps the longer text one tap away, with the fees Plunko does not charge", () => {
    expect(TRUST_COPY.badgeMore).toBe(
      "Every digital dollar's issuer can block one account; Circle issues USDC, the one Plunko uses. Plunko, banks and cooperatives can't touch the money in your own wallet. Plunko suggests a plan. You decide. Past days are not a promise. The network charges a small fee in SOL. The vault keeps 5% of what it earns.",
    );
    // Precise, never "nobody can freeze it".
    expect(ISSUER_LINE).not.toMatch(/nobody can freeze|can't be frozen|cannot be frozen/i);
    const badge = read("components/kobby/trust.tsx");
    expect(badge).toMatch(/export function TrustBadge/);
    expect(badge).toMatch(/accessibilityState=\{\{ expanded: open \}\}/);
    expect(badge).toMatch(/trustBadgeLine\(PLUNKO_FEE_BPS, t\)/);
    expect(badge).toMatch(/minHeight: 48/);
  });

  it("closes every path screen, and Sign keeps its refusal line in plain sight above it", () => {
    for (const file of ["app/onboarding.tsx", "app/(tabs)/index.tsx", "app/goal/edit.tsx", "app/plan/index.tsx", "app/profile/[id].tsx", "app/baskets.tsx", "app/basket/[id].tsx", "app/plan/sign.tsx", "app/plan/track.tsx", "app/(tabs)/me.tsx"]) {
      const code = read(file);
      expect(code, file).toMatch(/<TrustBadge/);
      expect(code, file).not.toMatch(/<Disclosure>/);
    }
    expect(SIGN_STOP_LINE).toBe("Plunko stops anything that does not match what you asked, and nothing is sent.");
    const sign = read("app/plan/sign.tsx");
    expect(sign.indexOf("{t.copy.planCard.signStop}")).toBeGreaterThan(-1);
    expect(sign.indexOf("{t.copy.planCard.signStop}")).toBeLessThan(sign.indexOf("<TrustBadge"));
    // The words are SIGN_STOP_LINE, read through the catalog.
    expect(copyFor("en").planCard.signStop).toBe(SIGN_STOP_LINE);
    // The signing line and the queue tick are still on Sign, untouched by the badge.
    expect(sign).toMatch(/<SignerLine feeBps=\{PLUNKO_FEE_BPS\} \/>/);
    expect(sign).toMatch(/accessibilityLabel=\{t\.copy\.review\.vaultScreen\.queueAckLabel\}/);
  });
});

describe("who can freeze, said truthfully (11 Dec 2026)", () => {
  // USDT's and USDG's mints on Solana carry a freeze authority too, so no copy says only USDC's issuer can.
  const dirs = ["shared", "components", "app"];
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
    );

  it("never claims only USDC's issuer can freeze", () => {
    for (const file of dirs.flatMap(files)) {
      const text = withoutComments(readFileSync(file, "utf8"));
      expect(text, file).not.toMatch(/Only USDC/);
      expect(text, file).not.toMatch(/only USDC's issuer|only Circle/i);
    }
  });

  it("says every issuer can block one account, Circle is USDC's, and Plunko can't", () => {
    expect(ISSUER_LINE).toMatch(/Every digital dollar's issuer can block one account/);
    expect(ISSUER_LINE).toMatch(/Circle issues USDC/);
    expect(ISSUER_LINE).toMatch(/Plunko, banks and cooperatives can't/);
  });
});
