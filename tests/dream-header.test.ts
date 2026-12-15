import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { fitsSummary } from "../shared/summary";
import { CONTROL_COPY, controlLine, controlLineSpoken } from "../shared/trust-copy";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const WALLET = "7xKpQm3fVhT9aB2cD4eF6gH8jK1mN5pR7sT9uV3wX3fQa";
// The 3-step path (9 Dec 2026 evening): the profiles, the profile detail, Sign, and Track as the Goal tab's progress view.
const PATH_SCREENS = ["app/plan/index.tsx", "app/profile/[id].tsx", "app/plan/sign.tsx", "app/plan/track.tsx"];
/** The screens that count a step: the profile screen and Sign (the quickstart is the Goal step). */
const STEP_SCREENS = ["app/plan/index.tsx", "app/plan/sign.tsx"];

describe("the control line", () => {
  it("names the wallet by its first 4 and last 4 characters, and says who signs and that it can come out", () => {
    expect(controlLine(WALLET)).toBe("Your wallet 7xKp…3fQa · you sign · you can take it out");
    expect(controlLine(WALLET)).not.toContain(WALLET);
    expect(controlLineSpoken(WALLET)).toBe("Your wallet 7xKp…3fQa. You sign. You can take it out.");
  });

  it("with no wallet connected says nothing moves until the user's own wallet signs", () => {
    for (const none of [null, undefined, ""]) {
      expect(controlLine(none)).toBe("Nothing moves until your own wallet signs.");
      expect(controlLineSpoken(none)).toBe("Nothing moves until your own wallet signs.");
    }
    expect(CONTROL_COPY.noWallet).toBe("Nothing moves until your own wallet signs.");
  });

  it("is one short line, with no promise about time", () => {
    for (const line of [controlLine(WALLET), controlLine(null)]) {
      expect(fitsSummary(line), line).toBe(true);
      expect(line).not.toMatch(/any ?time|instant|always|!/i);
    }
  });

  it("is under the dream header on the profiles and Track; Sign says it once, in the wallet card and the signer line", () => {
    for (const file of PATH_SCREENS) expect(read(file), file).toMatch(/<DreamHeader( mark=\{false\})? \/>/);
    for (const file of ["app/plan/index.tsx", "app/plan/track.tsx"]) {
      const code = read(file);
      expect(code, file).toMatch(/<ControlStrip( link=\{false\})? \/>/);
      expect(code.indexOf("<DreamHeader"), file).toBeLessThan(code.indexOf("<ControlStrip"));
    }
    expect(read("app/plan/index.tsx").indexOf("<ControlStrip")).toBeLessThan(read("app/plan/index.tsx").indexOf("<PathStep stage="));
    // Device walk, 9 Dec 2026: the duplicate trust lines on Sign are gone; the wallet card and the signer line stay.
    const sign = read("app/plan/sign.tsx");
    expect(sign).not.toMatch(/<ControlStrip/);
    expect(sign).toMatch(/<WalletStatusRow /);
    expect(sign).toMatch(/<SignerLine feeBps=\{PLUNKO_FEE_BPS\} \/>/);
  });

  it("only reads the wallet: it never connects one, so the path still has no wallet before Sign", () => {
    const header = read("components/kobby/dream-header.tsx");
    expect(header).toMatch(/const address = wallet\.connected \? wallet\.address : null;/);
    expect(header).not.toMatch(/\.connect\(|signIn|router\.(push|replace)\("\/login"/);
    // Track does not link away: a review may be open there.
    expect(read("app/plan/track.tsx")).toMatch(/<ControlStrip link=\{false\} \/>/);
    expect(header).toMatch(/minHeight: 44/);
  });
});

describe("the dream header", () => {
  const header = read("components/kobby/dream-header.tsx");

  it("makes the goal's picture, name and date the header, and reduces the wordmark to the fish", () => {
    expect(header).toMatch(/<GoalPictureBadge picture=\{state\.goalPicture\} size=\{48\} \/>/);
    expect(header).toMatch(/font-display text-\[30px\] leading-\[36px\] text-foreground" numberOfLines=\{2\}>\n\s*\{title\}/);
    expect(header).toMatch(/const by = state\.goalBy \? CONTROL\.by\(monthLabel\(state\.goalBy, t\.copy\.dates\)\) : CONTROL\.noDate;/);
    expect(header).toMatch(/\{mark \? <FishMark size=\{28\} \/> : null\}/);
    // With no goal there is nothing of the user's to show yet: the wordmark stays.
    expect(header).toMatch(/if \(!state\.goal\) return <Wordmark compact \/>;/);
    const ui = read("components/kobby/ui.tsx");
    const mark = ui.slice(ui.indexOf("export function FishMark"), ui.indexOf("// One drawing for now"));
    expect(mark).toMatch(/accessibilityLabel="Plunko AI"/);
    expect(mark).not.toMatch(/Animated|mood/);
  });

  it("is shared by the Goal tab and the path screens, and the screen's own title steps down", () => {
    expect(read("app/(tabs)/index.tsx")).toMatch(/\{state\.goal \? <DreamHeader \/> : <Wordmark compact \/>\}/);
    for (const file of PATH_SCREENS) {
      const code = read(file);
      const screen = code.slice(code.lastIndexOf("export default function"));
      // The goal's name is the only 30 px title.
      expect(screen, file).not.toMatch(/font-display text-\[30px\]/);
    }
    for (const file of STEP_SCREENS) {
      const screen = read(file).slice(read(file).lastIndexOf("export default function"));
      // The screen's own title is 22 px, right under its step.
      expect(screen, file).toMatch(/<PathStep stage="\w+" \/>\n\s*<Text className="mt-1 font-display text-\[22px\] leading-\[28px\] text-foreground">/);
    }
  });

  it("uses one brand blue for every goal: tokens only, no colour chosen by the goal", () => {
    for (const file of ["components/kobby/dream-header.tsx", "components/kobby/moment-card.tsx", "components/kobby/sign-cards.tsx", "components/kobby/receipts-card.tsx"]) {
      const code = read(file);
      expect(code, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
      expect(code, file).not.toMatch(/goalColou?r|pictureColou?r|colou?rFor|PICTURE_COLOU?R/i);
    }
    const badge = read("components/kobby/goal-ui.tsx");
    const picture = badge.slice(badge.indexOf("export function GoalPictureBadge"), badge.indexOf("/** Counted savings"));
    expect(picture).toMatch(/backgroundColor: K\.accentSoft/);
    expect(picture).toMatch(/color=\{K\.accentText\}/);
    expect(picture).not.toMatch(/picture \? [^:]+: [^}]*K\.(watch|good|destructive)/);
  });

  it("sets its words in existing text tokens only, which the contrast test already holds to AA", () => {
    const classes = header.match(/text-(foreground|muted|primary|\[[^\]]+\])/g) ?? [];
    const colours = classes.filter((name) => !name.startsWith("text-["));
    expect(colours.length).toBeGreaterThan(2);
    for (const name of colours) expect(["text-foreground", "text-muted"]).toContain(name);
    // The one icon is the text blue, never the raw accent on body-size content.
    expect(header).toMatch(/color=\{K\.accentText\}/);
    expect(header).not.toMatch(/K\.accent\b(?!Text|Soft|Line)/);
  });
});

describe("where the fish never appears", () => {
  it("is absent from the basket checks, Sign, the reviews before signing, refusals and errors", () => {
    for (const file of [
      "components/kobby/basket-detail.tsx",
      "app/plan/sign.tsx",
      "components/kobby/sign-cards.tsx",
      "components/kobby/vault-review.tsx",
      "components/kobby/trade-review.tsx",
      "components/kobby/plan-ui.tsx",
      "components/kobby/wallet-status.tsx",
      "components/kobby/trust.tsx",
      "components/kobby/receipts-card.tsx",
      "components/kobby/buy-ui.tsx",
    ]) {
      expect(read(file), file).not.toMatch(/<Mascot|NoddingFish|<FishMark|plunko-fish/);
    }
  });

  it("is switched off in the shared pieces Sign reuses", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/<DreamHeader mark=\{false\} \/>/);
    expect(sign).toMatch(/fish=\{false\}\n\s*compact/);
    expect(sign).not.toMatch(/<MomentCard[^>]*\bfish\b/);
    // The queue tick box on Sign, and the withdraw section's own box on Track.
    const box = sign.slice(sign.indexOf("function QueueTick("), sign.indexOf("export default function SignScreen"));
    expect(box).toMatch(/accessibilityRole="checkbox"/);
    expect(box).not.toMatch(/Mascot|Fish/);
    const moment = read("components/kobby/moment-card.tsx");
    expect(moment).toMatch(/\{fish \? <NoddingFish \/> : null\}/);
    expect(moment).toMatch(/fish = false,/);
  });

  it("never falls, bounces, rolls or throws confetti on the path", () => {
    for (const file of [...PATH_SCREENS, "app/(tabs)/index.tsx", "components/kobby/dream-header.tsx", "components/kobby/moment-card.tsx", "components/kobby/goal-ring.tsx", "components/kobby/sign-cards.tsx"]) {
      expect(read(file), file).not.toMatch(/confetti|withSpring|withRepeat|withDecay|Easing\.(bounce|elastic)|rollingNumber|AnimatedNumber|CountUp/i);
    }
  });
});
