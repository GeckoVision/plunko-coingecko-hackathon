import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { profileSplit } from "../shared/profiles";
import type { Receipt } from "../shared/memory";
import { signSteps, solNeeded, solNeededFor, splitAmounts } from "../shared/plan";
import { SIGN_COPY, TRIAL_USD, approvalPreview, balanceLines, fundingOffer, relayPaidFor, signFeeLine, solToHold, stepCountHeadline, trialOffer } from "../shared/sign-preview";
import { fitsSummary } from "../shared/summary";
import { DEFAULT_TRADE_MAX_USD } from "../shared/trade";
import type { DepositsState } from "../shared/vault";

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
const WALLET = "7xKpQm3fVhT9aB2cD4eF6gH8jK1mN5pR7sT9uV3wX3fQa";
const receipt = (overrides: Partial<Receipt> = {}): Receipt => ({ kind: "deposit", part: "steady", usd: 1, at: "2026-12-09T15:00:00.000Z", signature: "A".repeat(88), ...overrides });

describe("\"$1 to try\": when it shows, and when it is the default", () => {
  const none = { receipts: [] as Receipt[], firstDepositDay: null };

  it("shows only while the server's vault switch is confirmed on", () => {
    expect(trialOffer({ ...none, steadyDeposits: "on" })).toEqual({ visible: true, selected: true });
    for (const state of ["off", "checking", "unknown"] as DepositsState[]) {
      expect(trialOffer({ ...none, steadyDeposits: state }), state).toEqual({ visible: false, selected: false });
    }
  });

  it("is the default only for a saver with no receipts", () => {
    // A withdrawal receipt alone (money taken out of an older deposit): offered, not pre-selected.
    const withdrew = { receipts: [receipt({ kind: "withdraw" })], firstDepositDay: null, steadyDeposits: "on" as const };
    expect(trialOffer(withdrew)).toEqual({ visible: true, selected: false });
  });

  it("is gone once any deposit was made: the dollar in, the dollar back out, or a full step", () => {
    const tried = [receipt({ trial: true })];
    expect(trialOffer({ receipts: tried, firstDepositDay: "2026-12-09", steadyDeposits: "on" }).visible).toBe(false);
    expect(trialOffer({ receipts: [...tried, receipt({ kind: "withdraw", signature: "B".repeat(88) })], firstDepositDay: "2026-12-09", steadyDeposits: "on" }).visible).toBe(false);
    expect(trialOffer({ receipts: [receipt({ usd: 50 })], firstDepositDay: "2026-12-09", steadyDeposits: "on" }).visible).toBe(false);
    // A deposit recorded before receipts existed.
    expect(trialOffer({ receipts: [], firstDepositDay: "2026-12-01", steadyDeposits: "on" }).visible).toBe(false);
  });

  it("is one dollar into the steady vault, one deposit, under the cap, through the same guarded deposit", () => {
    expect(TRIAL_USD).toBe(1);
    expect(TRIAL_USD).toBeLessThanOrEqual(DEFAULT_TRADE_MAX_USD);
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/trial \? \[\{ id: "steady" as const, usd: TRIAL_USD \}\] : splitAmounts\(plan\.split, total\)/);
    expect(sign).toMatch(/\{offer\.visible \? \(\n\s*<FirstStepChoice/);
    expect(sign).toMatch(/trialOffer\(\{ steadyDeposits: deposits, receipts: state\.receipts, firstDepositDay: state\.firstDepositDay \}\)/);
    expect(sign).toMatch(/<VaultDeposit part=\{vaultPartOf\(current\.id\) \?\? "steady"\} usd=\{current\.usd\} trial=\{trial\} acknowledged=\{acknowledged\} walletUsdc=\{walletUsdc\} \/>/);
    // The savings total (the room left under it, once both positions are read) still gates every amount, the try included.
    expect(sign).toMatch(/const totalOk = Number\.isFinite\(total\) && total > 0 && total <= limit;/);
    expect(sign).toMatch(/const limit = room === null \? vaultCap : Math\.min\(vaultCap, room\);/);
    expect(sign).toMatch(/const vaultCap = vaultTotalCap\(tradeStatus\.data\?\.vaultTotalMaxUsd\);/);
    const preview = approvalPreview({ promise: "signed", phrase: "Lisbon", steps: [{ id: "steady", usd: TRIAL_USD }], wallet: WALLET });
    expect(preview.items).toHaveLength(1);
    expect(preview.headline).toBe("1 step: the deposit. It moves money.");
    // With the promise still to sign, the try is two wallet steps, and the screen says two.
    expect(approvalPreview({ promise: "sign", phrase: "Lisbon", steps: [{ id: "steady", usd: TRIAL_USD }], wallet: WALLET }).headline).toBe(
      "2 steps: a free goal promise (moves nothing), then the deposit.",
    );
    expect(SIGN_COPY.trialSub).toBe("Steady vault only. One deposit. Take it back out on Track.");
    expect(`${SIGN_COPY.trialSub} ${SIGN_COPY.trialLine}`).not.toMatch(/approval/i);
    // 0.00203928 SOL of rent twice (USDC account, share account) plus two fees of 0.000105.
    expect(solNeededFor(["steady"])).toBeCloseTo(0.004289, 6);
  });

  it("after it lands Track offers the way out through the same prepare, review and signature", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/\{trial \? <Button label=\{t\.copy\.home\.memory\.takeTrialOut\} variant="secondary" onPress=\{\(\) => router\.push\(PLAN_ROUTES\.track as Href\)\} \/> : null\}/);
    const track = read("app/plan/track.tsx");
    expect(track).toMatch(/trialIn=\{trial === "in"\}/);
    expect(track).toMatch(/\{trialIn && !moment \? \(/);
    const out = track.slice(track.indexOf("const takeTrialOut = () => {"), track.indexOf("const prepared = prepare.data;"));
    expect(out).toMatch(/withdraw\.ask\(all \? \{ all: true \} : \{ amountUsd: TRIAL_USD \}\)/);
    // The shared hook builds the ask and prepares it, the same path as any withdrawal.
    const hook = read("lib/wallet/use-vault-withdraw.ts");
    expect(hook).toMatch(/vaultWithdrawAsk\(owner, choice, part\)/);
    expect(hook).toMatch(/prepare\.mutate\(withRelay\(built\.input\)\);/);
    expect(hook).not.toMatch(/send\(|signAndSend/);
    expect(out).not.toMatch(/send\(|signAndSend/);
    // The withdrawal is still reviewed before the wallet opens: the second confirmation stays.
    expect(track).toMatch(/\{prepared\?\.ok && request \? \(\n\s*<VaultReview/);
    // Only after the dollar is back does Track suggest the full first step.
    expect(track).toMatch(/\{moment\.trial \? <Button label=\{t\.copy\.home\.memory\.fullStep\}/);
  });
});

describe("the wallet's balances, said before Prepare", () => {
  it("says what the wallet holds and that it covers the step", () => {
    expect(balanceLines({ usdcAtomic: 60_000_000n, lamports: 20_000_000n, needUsd: 50, needSol: 0.004289 })).toEqual({ holds: "Your wallet holds 60 USDC and 0.02 SOL.", short: [] });
  });

  it("says plainly what is missing, per coin", () => {
    // 50 - 12 = 38 USDC short; 0.004289 - 0.001 = 0.003289 SOL short.
    expect(balanceLines({ usdcAtomic: 12_000_000n, lamports: 1_000_000n, needUsd: 50, needSol: 0.004289 })).toEqual({
      holds: "Your wallet holds 12 USDC and 0.001 SOL.",
      short: ["This step needs 50 USDC. 38 USDC is missing.", "It needs about 0.004289 SOL for fees and a one-time account. 0.003289 SOL is missing."],
    });
    expect(balanceLines({ usdcAtomic: 0n, lamports: 0n, needUsd: 1, needSol: 0.004289 }).short[0]).toBe("This step needs 1 USDC. 1 USDC is missing.");
  });

  it("is read on the phone as soon as the wallet is connected, and only informs", () => {
    const cards = read("components/kobby/sign-cards.tsx");
    expect(cards).toMatch(/queryKey: \["track-funds", owner\]/);
    expect(cards).toMatch(/readWalletFunds\(rpcFunds, owner\)/);
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/\{owner && totalOk \? <WalletBalances owner=\{owner\} needUsd=\{total\} needSol=\{solToHold\(\{ relayPaid, sol \}\)\} \/> : null\}/);
    // It sits above the part card, so it is read before "Prepare the deposit".
    expect(sign.indexOf("<WalletBalances")).toBeLessThan(sign.indexOf("<Card key={`${current.id}"));
    // The Prepare button's own conditions are unchanged: the review's funding check still decides.
    expect(sign).toMatch(/disabled=\{action\.addMoneyFirst \|\| !owner \|\| prepare\.isPending \|\| usd <= 0 \|\| \(needsAck && !acknowledged\)\}/);
  });
});

describe("\"What you will sign\": the approvals, from the plan's own steps", () => {
  // A 12-month dollar goal, "curious": Plunko suggests half steady, half higher yield.
  const split = profileSplit("balanced");
  const { steps } = signSteps(splitAmounts(split, 50));

  it("lists each approval with its count, what it does, the amount and where it goes", () => {
    expect(steps).toEqual([
      { id: "steady", usd: 25 },
      { id: "higher", usd: 25 },
    ]);
    const preview = approvalPreview({ promise: "sign", phrase: "Lisbon", steps, wallet: WALLET });
    expect(preview.headline).toBe("3 steps: a free goal promise (moves nothing), then 2 that move money, one at a time.");
    expect(preview.items).toEqual([
      { count: "1 of 3", line: "A promise to yourself for Lisbon. Free, it moves no money.", moves: false },
      { count: "2 of 3", line: "Deposit $25.00 into Steady dollars. Vault shares come back to your wallet 7xKp…3fQa.", moves: true },
      { count: "3 of 3", line: "Deposit $25.00 into Higher yield. Vault shares come back to your wallet 7xKp…3fQa.", moves: true },
    ]);
    expect(preview.details.join(" ")).toMatch(/The higher-yield part is prepared only after you tick its queue box\./);
  });

  it("drops the promise once it is signed or cannot be signed, and names the wallet only when connected", () => {
    const signed = approvalPreview({ promise: "signed", phrase: "Lisbon", steps, wallet: null });
    expect(signed.headline).toBe("2 steps, one at a time. Each moves money.");
    expect(signed.items[0].line).toBe("Deposit $25.00 into Steady dollars. Vault shares come back to your wallet.");
    expect(approvalPreview({ promise: "unavailable", phrase: "Lisbon", steps, wallet: null }).items).toHaveLength(2);
  });

  it("covers a swap, a part that needs no approval, and a step with nothing to approve", () => {
    const preview = approvalPreview({ promise: "signed", phrase: "your trip", steps: [{ id: "keep", usd: 10 }, { id: "jitosol", usd: 15.5 }], wallet: WALLET });
    expect(preview.items).toEqual([{ count: "1 of 1", line: "$15.50 of USDC is swapped for JitoSOL through Jupiter. The JitoSOL comes to your wallet 7xKp…3fQa.", moves: true }]);
    expect(preview.notes).toEqual(["$10.00 stays as USDC in your wallet 7xKp…3fQa. Nothing to approve for it."]);
    expect(approvalPreview({ promise: "signed", phrase: "Lisbon", steps: [], wallet: null }).headline).toBe(SIGN_COPY.previewNone);
    expect(approvalPreview({ promise: "sign", phrase: "Lisbon", steps: [], wallet: null }).headline).toBe("1 step: a free goal promise. It moves nothing.");
    expect(preview.headline).toBe("1 step: the swap. It moves money.");
  });

  it("never claims to show the wallet's own screen, and keeps every line short", () => {
    const preview = approvalPreview({ promise: "sign", phrase: "a very long goal name of forty characters", steps, wallet: WALLET });
    expect(preview.details[0]).toBe("Each approval opens your wallet's own screen. Every wallet draws it its own way, so its words can differ from these.");
    for (const line of [preview.headline, ...preview.items.map((item) => item.line), SIGN_COPY.promiseLead, SIGN_COPY.promiseSub, SIGN_COPY.trialSub, SIGN_COPY.balancesEnough]) {
      expect(fitsSummary(line), line).toBe(true);
    }
  });

  it("shows on Sign before any part is prepared, with the amounts and destinations outside Details", () => {
    const sign = read("app/plan/sign.tsx");
    // Right after the amount and the wallet (outside review, 11 Dec 2026): shown even before an amount is valid.
    expect(sign).toMatch(/\{\/\* What will be signed[^\n]*\*\/\}\n\s*<ApprovalPreviewCard preview=\{preview\} \/>/);
    expect(SIGN_COPY.previewTitle).toBe("What you will sign");
    expect(sign.indexOf("<ApprovalPreviewCard")).toBeLessThan(sign.indexOf("<Card key={`${current.id}"));
    const cards = read("components/kobby/sign-cards.tsx");
    const card = cards.slice(cards.indexOf("export function ApprovalPreviewCard"));
    const outside = card.replace(/<AdvancedDisclosure[\s\S]*?<\/AdvancedDisclosure>/g, "");
    expect(outside).toMatch(/\{preview\.headline\}/);
    expect(outside).toMatch(/\{item\.line\}/);
    expect(outside).toMatch(/\{item\.count\}/);
    expect(card.match(/<AdvancedDisclosure /g)).toHaveLength(1);
  });
});

describe("Sign's order: the amount first, the wallet, what you will sign, the fee, then the promise and money", () => {
  const sign = read("app/plan/sign.tsx");
  const screen = sign.slice(sign.indexOf("export default function SignScreen"));

  it("puts the amount choice first, then the wallet, the preview, the queue tick and the fee, then the promise before the first review", () => {
    // The decision comes first (outside review, 11 Dec 2026): the $1 / first-step choice and the amount.
    // The promise is still the first thing a wallet is asked: it comes before every deposit review.
    const order = ["<DepositsBanner", "<FirstStepChoice", "<AmountField", "<WalletStatusRow", "{SIGN_COPY.previewWithoutWallet}", "<ApprovalPreviewCard", "<QueueTick", "<WalletBalances", "{fee.line}", "{SIGN_COPY.promiseLead}", "<GoalCommitment", "<Card key={`${current.id}", "<SignerLine", "{t.copy.planCard.signStop}", "<TrustBadge"];
    const places = order.map((piece) => screen.indexOf(piece));
    for (const [i, place] of places.entries()) expect(place, order[i]).toBeGreaterThan(-1);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });

  it("says the promise is free and moves no money before the wallet is asked", () => {
    expect(SIGN_COPY.promiseLead).toBe("First, your promise. It is free.");
    expect(SIGN_COPY.promiseSub).toBe("A message your wallet signs. It moves no money and works with an empty wallet.");
    // The same signMessage path as Track: a message, never a transaction.
    expect(screen).toMatch(/<GoalCommitment\n[\s\S]*?fish=\{false\}\n\s*compact\n\s*\/>/);
    const commitment = read("components/kobby/goal-commitment.tsx");
    expect(commitment).toMatch(/signer\.sign\(\(address\) =>/);
    expect(commitment).not.toMatch(/signAndSend|sendTransaction/);
    expect(commitment).toMatch(/\{firstSignature && fish \? <Mascot/);
  });

  it("keeps every existing stop in place: the banners, the queue tick, the refusals and the stop line", () => {
    for (const piece of [
      // The two orange boxes became one banner that still covers each vault in the profile.
      /signDepositsBanner\(\{ steady: hasSteady \? deposits : null, higher: hasHigher \? higherDeposits : null \}, t\)/,
      /\{banner \? \(\n\s*<DepositsBanner/,
      /accessibilityLabel=\{t\.copy\.review\.vaultScreen\.queueAckLabel\}/,
      /vaultDepositAsk\(owner, usd, part, VAULT_TOTAL_CEILING_USD, \{ queueAcknowledged: acknowledged \}\)/,
      /S\.stopped\(vaultRefusalLine\("deposit", prepared\.reason, t\)\)/,
      /S\.stopped\(nothingSentLine\(prepared\.reason\)\)/,
      /\{t\.copy\.review\.vaultScreen\.depositsOffInline\}/,
      /\{t\.copy\.planCard\.signStop\}/,
    ]) {
      expect(sign, String(piece)).toMatch(piece);
    }
    expect(solNeeded(profileSplit("balanced"))).toBe(solNeededFor(["steady", "higher"]));
  });

  it("draws no fish on Sign or its cards", () => {
    for (const file of ["app/plan/sign.tsx", "components/kobby/sign-cards.tsx"]) expect(read(file), file).not.toMatch(/Mascot|NoddingFish|plunko-fish/);
  });
});

describe("Sign's steps and fee: from the real steps and the real fee payer", () => {
  it("counts the promise and each money step, never one approval while two are asked", () => {
    expect(stepCountHeadline([])).toBe(SIGN_COPY.previewNone);
    expect(stepCountHeadline(["promise", "deposit"])).toBe("2 steps: a free goal promise (moves nothing), then the deposit.");
    expect(stepCountHeadline(["promise", "swap"])).toBe("2 steps: a free goal promise (moves nothing), then the swap.");
    expect(stepCountHeadline(["promise"])).toBe("1 step: a free goal promise. It moves nothing.");
    expect(stepCountHeadline(["deposit"])).toBe("1 step: the deposit. It moves money.");
    expect(stepCountHeadline(["deposit", "swap"])).toBe("2 steps, one at a time. Each moves money.");
    for (const kinds of [["promise", "deposit"], ["promise", "deposit", "deposit"], ["deposit"]] as const) {
      const headline = stepCountHeadline(kinds);
      expect(headline.startsWith(`${kinds.length} step`), headline).toBe(true);
      expect(headline).not.toMatch(/approval/);
      expect(fitsSummary(headline), headline).toBe(true);
    }
  });

  it("knows the relay path from the wallet source the screen already reads", () => {
    expect(relayPaidFor("plunko")).toBe(true);
    // A wallet app: only once the server says the relay is on for wallet apps (founder, 11 Dec 2026).
    expect(relayPaidFor("wallet-app")).toBe(false);
    expect(relayPaidFor("wallet-app", { enabled: true, feePayer: "Kora111", walletApps: true })).toBe(true);
    expect(relayPaidFor(null)).toBe(false);
    // The deposit itself is prepared on the same rule (shared/fee-route.ts), so the screen and the relay never disagree.
    const sign = read("app/plan/sign.tsx");
    expect(sign).toMatch(/prepare\.mutate\(relayAsk\(wallet\.source, relayConfig\.data\) \? \{ \.\.\.built\.input, relay: true \} : built\.input\)/);
    expect(sign).toMatch(/const relayPaid = signRelayPaid\(\{ source: wallet\.source, relay: relayConfig\.data,/);
  });

  it("sign-in wallet: Plunko pays the fee, no SOL line, no SOL needed, Add money instead of a swap", () => {
    const fee = signFeeLine({ relayPaid: true, sol: 0.004289 });
    expect(fee.line).toBe("Network fee: under 1 cent, Plunko pays it.");
    expect(`${fee.line} ${fee.detail} ${fee.detailTitle}`).not.toMatch(/SOL for network fees|a little SOL|Swap SOL/);
    expect(solToHold({ relayPaid: true, sol: 0.004289 })).toBe(0);
    expect(fundingOffer(true)).toEqual({ kind: "add-money", label: "No dollars yet? Add money" });
    const preview = approvalPreview({ promise: "sign", phrase: "Lisbon", steps: [{ id: "steady", usd: 1 }], wallet: WALLET, relayPaid: true });
    expect(preview.details.join(" ")).not.toMatch(/The network charges up to/);
    expect(preview.details).toContain(SIGN_COPY.relayFeeDetail);
  });

  it("wallet app off the relay: keeps the SOL line, its why, the SOL it needs and the SOL to USDC swap", () => {
    const fee = signFeeLine({ relayPaid: false, sol: 0.004289 });
    expect(fee.line).toBe("Your wallet also needs about 0.004289 SOL for network fees and a one-time account.");
    expect(fee.detailTitle).toBe("Why you need a little SOL");
    expect(fee.detail).toMatch(/with a swap you review and sign\.$/);
    expect(solToHold({ relayPaid: false, sol: 0.004289 })).toBe(0.004289);
    expect(fundingOffer(false)).toEqual({ kind: "swap", label: "No USDC yet? Swap SOL to USDC" });
    expect(approvalPreview({ promise: "sign", phrase: "Lisbon", steps: [{ id: "steady", usd: 1 }], wallet: WALLET }).details.join(" ")).toMatch(/The network charges up to/);
  });

  it("wires both branches on Sign: one offer under every part, Add money goes to the Add money flow", () => {
    const sign = read("app/plan/sign.tsx");
    expect(sign.match(/<NoDollarsYet /g)?.length).toBe(3);
    expect(sign).toMatch(/const offer = fundingOffer\(relayPaidFor\(wallet\.source\), t\);/);
    expect(sign).toMatch(/router\.push\(MONEY_ROUTES\.add as Href\)/);
    expect(sign).not.toMatch(/Your wallet also needs about \{sol\}/);
    expect(sign).toMatch(/\{!owner \? <Button label=\{SIGN_COPY\.previewWithoutWallet\}/);
  });

  it("the goal promise: Confirm my goal, with a small note that the wallet signs it", async () => {
    const { COMMITMENT_COPY } = await import("../shared/commitment");
    expect(COMMITMENT_COPY.confirm).toBe("Confirm my goal");
    expect(COMMITMENT_COPY.signedNote).toBe("Signed by your wallet. It moves no money.");
    const commitment = read("components/kobby/goal-commitment.tsx");
    expect(commitment).not.toMatch(/Sign my commitment|Signature: /);
    // The note follows the signer: "your wallet" for a wallet app, "your Plunko account" for CDP.
    expect(commitment).toMatch(/const copy = commitmentCopy\(signer\.signedBy, t\)/);
    expect(commitment).toMatch(/\{copy\.signedNote\}/);
    // What is signed is unchanged: the same message builder, a message never a transaction.
    expect(commitment).toMatch(/buildCommitmentMessage\(\{ goal, amount, currency, byMonth, parts, address, nonce, date \}\)/);
  });
});
