import type { Tr } from "./i18n/catalog";
import { formatMoney, formatNumber } from "./i18n/format";
import { nothingSentLine } from "./plain-error";
import { TOKEN_ACCOUNT_RENT_LAMPORTS, USDC_MINT, VAULT_TOTAL_CEILING_USD, VAULT_TOTAL_DEFAULT_USD, type TradeGroup } from "./trade";

/**
 * Kamino Earn (kvault) deposit and withdraw: the two vaults Plunko signs for, their program ids,
 * instruction layout and the shapes the server, the phone guard and the screens share. Pure.
 *
 * Every value here was read from a recorded KTX response (tests/fixtures/kamino/) and is pinned
 * by tests/vault-guard.test.ts, so a Kamino change shows up in CI before a user sees it.
 */

/** A relay withdraw that would open the saver's USDC account: Kora pays fees only, never that rent. */
export const RELAY_NO_USDC_ACCOUNT =
  "Your Plunko wallet has no USDC account yet, and Plunko pays only the network fee on a withdrawal. Receive any amount of USDC first, then withdraw. Nothing was sent.";
export const RELAY_UNAVAILABLE = "Plunko can't pay the network fee for your Plunko wallet right now. Nothing was sent.";

/**
 * A wallet app asked for the relay and the server could not prepare it that way (no USDC account
 * for a withdraw, relay gone): prepare again with the wallet paying, as before 11 Dec 2026. A
 * sign-in wallet never retries: it holds no SOL to pay with.
 */
export function retryPrepareSelfPaid(source: string | null, prepared: { ok: boolean; reason: string | null } | undefined): boolean {
  return source === "wallet-app" && prepared?.ok === false && (prepared.reason === RELAY_NO_USDC_ACCOUNT || prepared.reason === RELAY_UNAVAILABLE);
}

export const KVAULT_PROGRAM_ID = "KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd";
/** Kamino Lend: the vault reaches it by CPI. It is never allowed as a top-level instruction. */
export const KLEND_PROGRAM_ID = "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD";
/** Kamino Farms: named only so the guard can say why it refuses farm-staked shares. */
export const FARMS_PROGRAM_ID = "FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr";

/** Anchor discriminators of kvault `deposit` and `withdraw` (data = discriminator + u64 amount). */
export const KVAULT_DEPOSIT_DISCRIMINATOR = [0xf2, 0x23, 0xc6, 0x89, 0x52, 0xe1, 0xf2, 0xb6] as const;
export const KVAULT_WITHDRAW_DISCRIMINATOR = [0x13, 0x83, 0x70, 0x9b, 0xaa, 0xdc, 0x22, 0x39] as const;
/**
 * kvault has two withdraw instructions. KVAULT_WITHDRAW_DISCRIMINATOR above is
 * `withdraw_from_available`: it pays from the vault's idle cash only. This one is `withdraw`: the
 * same accounts, then one reserve leg, so it can also pull the user's USDC back out of a lending
 * reserve. Kamino's builder returns it whenever the vault holds no idle cash, which is the RWA
 * vault's usual state (measured 9 Dec 2026: 43 accounts; 1,296 bytes with every key static, so it
 * only fits with the vault's own lookup table).
 */
export const KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR = [0xb7, 0x12, 0x46, 0x9c, 0x94, 0x6d, 0xa1, 0x22] as const;
export const KVAULT_DATA_LENGTH = 16;
export const U64_MAX = 18_446_744_073_709_551_615n;

/**
 * Account positions inside the two kvault instructions, as KTX emits them. Positions after
 * these are the vault's reserves and lending markets, which the vault program checks against
 * its own state; the guard only refuses the wallet or a signer appearing there.
 */
export const KVAULT_DEPOSIT_LAYOUT = {
  user: 0,
  vault: 1,
  tokenVault: 2,
  tokenMint: 3,
  baseVaultAuthority: 4,
  sharesMint: 5,
  userTokenAta: 6,
  userSharesAta: 7,
  klendProgram: 8,
  tokenProgram: 9,
  sharesTokenProgram: 10,
  minAccounts: 13,
} as const;

export const KVAULT_WITHDRAW_LAYOUT = {
  user: 0,
  vault: 1,
  tokenVault: 3,
  baseVaultAuthority: 4,
  userTokenAta: 5,
  tokenMint: 6,
  userSharesAta: 7,
  sharesMint: 8,
  tokenProgram: 9,
  sharesTokenProgram: 10,
  klendProgram: 11,
  minAccounts: 14,
} as const;

/**
 * `withdraw`: the first positions are KVAULT_WITHDRAW_LAYOUT's; the reserve leg starts with the
 * vault again. Accounts before `tableFrom` are read by the guard and must be static keys of the
 * signed message; the reserve leg and the vault's other reserves after it may come from the
 * vault's own lookup table (the vault program checks them against its own state).
 */
export const KVAULT_WITHDRAW_RESERVE_LAYOUT = {
  ...KVAULT_WITHDRAW_LAYOUT,
  reserveLegVault: 14,
  tableFrom: 15,
  minAccounts: 25,
} as const;

export type KaminoVault = {
  part: VaultPart;
  name: string;
  address: string;
  tokenMint: string;
  sharesMint: string;
  tokenVault: string;
  baseVaultAuthority: string;
  /** The vault's own lookup table. Plunko names none; this is the only one the guard would accept. */
  lookupTable: string;
  decimals: number;
  /** The largest transaction the guard accepts for this vault, when tighter than Solana's 1,232 bytes. */
  maxBytes?: number;
  /** True when almost all of the vault is lent out: a deposit needs the user's own "I understand" first. */
  queueWarning?: boolean;
  /** True when a withdraw may be kvault `withdraw` (with a reserve leg), compiled with the vault's own lookup table. */
  reserveWithdraw?: boolean;
};

export const VAULT_PARTS = ["steady", "higher"] as const;
export type VaultPart = (typeof VAULT_PARTS)[number];

/** Steakhouse USDC: the quick-exit vault (about 69% instantly withdrawable on 9 Dec 2026). */
export const STEADY_VAULT: KaminoVault = Object.freeze({
  part: "steady",
  name: "Steakhouse USDC",
  address: "HDsayqAsDWy3QvANGqh2yNraqcD8Fnjgh73Mhb3WRS5E",
  tokenMint: USDC_MINT,
  sharesMint: "7D8C5pDFxug58L9zkwK7bCiDg4kD4AygzbcZUmf5usHS",
  tokenVault: "CKTEDx5z19CntAB9B66AxuS98S1NuCgMvfpsew7TQwi",
  baseVaultAuthority: "AyY6VCkHfTWdFs7SqBbu6AnCqLUhgzVHBzW3WcJu5Jc8",
  lookupTable: "9p2oT9J6BojHigd3V5qXzrwsQf4dtgMgLxtrzLVR3rwu",
  decimals: 6,
});

/**
 * RWA USDC (curated by RockawayX): the higher-yield vault. Its addresses were read from a KTX
 * response recorded on 9 Dec 2026 (tests/fixtures/kamino/higher-*.json). Measured with every key
 * static: deposit 1,144 bytes, withdraw 1,177, about 247k compute units; the guard holds it to
 * 1,200 bytes so a change in Kamino's shape is refused before a user sees it.
 */
export const HIGHER_VAULT: KaminoVault = Object.freeze({
  part: "higher",
  name: "RWA USDC",
  address: "DWSXb18xZApz29vnQpgR2m6MynCT7PznaXt7Ut7M7KaP",
  tokenMint: USDC_MINT,
  sharesMint: "DgHN3q3dSYAchNX7V3D4aYiTWMx8RHTgHbfPiwiqBkE9",
  tokenVault: "6ea6GorjfT2SmUH8HSwg4LLae5RCqVVEYzcznBJEge9e",
  baseVaultAuthority: "D6hDbSjooxfjXrfKo7xBKVFeoaJrtnXY75uAbxeFbPgU",
  lookupTable: "GzavHphVhGp9PERAfT3NcQwFesevQD386puHtVtsbq6m",
  decimals: 6,
  maxBytes: 1_200,
  queueWarning: true,
  reserveWithdraw: true,
});

export const KAMINO_VAULTS: Readonly<Record<VaultPart, KaminoVault>> = Object.freeze({ steady: STEADY_VAULT, higher: HIGHER_VAULT });

export function vaultByAddress(address: string): KaminoVault | null {
  return Object.values(KAMINO_VAULTS).find((vault) => vault.address === address) ?? null;
}

/**
 * What the device decides: the most ONE deposit may put in, and the vaults it may touch. The
 * saver's TOTAL across both vaults is the server's to check (it needs a live read); the guard
 * holds a single deposit to `capUsd`, and never above VAULT_TOTAL_CEILING_USD.
 */
export type VaultPolicy = { capUsd: number; vaults: readonly string[] };

export const KOBBY_VAULT_POLICY: VaultPolicy = Object.freeze({
  capUsd: VAULT_TOTAL_CEILING_USD,
  vaults: Object.freeze(Object.values(KAMINO_VAULTS).map((vault) => vault.address)),
});

export type VaultAction = "deposit" | "withdraw";

/**
 * The phone's own record of what the user asked. `atomic` for a deposit is the USDC typed;
 * a withdraw holds the dollars typed (or `all`), never a share count from the server.
 */
export type VaultRequest =
  | {
      action: "deposit";
      owner: string;
      vault: string;
      atomic: string;
      /** True only after the user ticked the withdrawal-queue warning; required for a vault with `queueWarning`. */
      queueAcknowledged?: boolean;
    }
  | { action: "withdraw"; owner: string; vault: string; amountUsd: number | null; all: boolean };

type VaultBase = {
  ok: boolean;
  reason: string | null;
  owner: string | null;
  vault: string | null;
  groups: TradeGroup[];
  /** Dollar value moved (USDC is counted 1:1). */
  valueUsd: number | null;
  capUsd: number;
  preparedAt: string;
  source: string | null;
};

export type VaultDepositPreparation = VaultBase & {
  action: "deposit";
  /** USDC going in, atomic (6 decimals). */
  atomic: string | null;
  /** Rent for the share account a first deposit creates, in lamports (0 when it exists). */
  rentLamports: number;
  /** Plunko's Kora pays the fee and the share account's rent: the saver's SOL is not needed. */
  relayPaid?: true;
  /**
   * The total one saver may hold across both vaults (KOBBY_VAULT_TOTAL_MAX_USD), in dollars.
   * Added 14 Dec 2026; an older server leaves it out.
   */
  totalCapUsd?: number;
  /**
   * How much more could go in before this deposit, in dollars rounded down to the cent: the total
   * minus what the saver's shares in both vaults are worth. Null when the position could not be
   * read (the deposit is then refused); absent from an older server or a refusal before the read.
   */
  roomUsd?: number | null;
};

export type VaultWithdrawPreparation = VaultBase & {
  action: "withdraw";
  /** Shares burnt, atomic (6 decimals): exactly what the kvault instruction carries. */
  shares: string | null;
  /** USDC expected back at the tokens-per-share read, atomic. */
  expectedAtomic: string | null;
  tokensPerShare: string | null;
  all: boolean;
  /** Rent for the USDC account a withdraw creates when the wallet has none, in lamports (0 when it exists). */
  rentLamports: number;
  /** Plunko's Kora pays the fee: the saver's SOL is not needed. */
  relayPaid?: true;
  /**
   * Plunko's fee on earnings (shared/earnings-fee.ts): one USDC transfer from the saver's USDC
   * account to the treasury's, in the same transaction, after the vault withdraw. Absent or null:
   * nothing is charged (no gain, earnings unreadable, or no treasury configured).
   */
  plunkoFee?: PlunkoFee | null;
};

/** The earnings fee a withdrawal carries, exactly as the transfer instruction carries it. */
export type PlunkoFee = {
  /** USDC base units moved to the treasury. Always above zero when present. */
  atomic: string;
  /** The percentage of earnings it was computed with (PLUNKO_EARNINGS_FEE_PCT). */
  pct: number;
  /** The treasury's wallet; the transfer goes to its USDC account. */
  treasury: string;
  /** The treasury's USDC account (the transfer's destination). */
  treasuryAta: string;
  /** The gain on the whole position the fee was computed from, atomic. */
  gainAtomic: string;
};

export type VaultPreparation = VaultDepositPreparation | VaultWithdrawPreparation;

export type VaultInstant =
  | {
      ok: true;
      part: VaultPart;
      vault: string;
      /** What could leave right now: idle cash plus each reserve's unlent cash, capped at the vault's supply there. */
      instantUsd: number;
      instantPct: number;
      tvlUsd: number;
      idleUsd: number;
      queuedUsd: number;
      /** Kamino's own timestamp on the allocations. */
      asOf: string;
      /** When Plunko read it. */
      readAt: string;
      stale: boolean;
      source: "Kamino API";
    }
  | { ok: false; reason: string };

/** Kamino's own yearly rates for one vault, as percents (4.38 = 4.38% a year). Past rates, never a promise. */
export type VaultRate = { todayPct: number; last90dPct: number };

export type VaultRates =
  | { ok: true; parts: Record<VaultPart, VaultRate>; readAt: string; stale: boolean; source: "Kamino API" }
  | { ok: false; reason: string };

export type VaultPosition =
  | { ok: true; part: VaultPart; vault: string; owner: string; shares: string; usdcAtomic: string; valueUsd: number; tokensPerShare: string; readAt: string }
  | { ok: false; reason: string };

// ------------------------------------------------------------------- exact share arithmetic

/** A positive decimal string as numerator / 10^scale. Throws on anything else. */
export function parseDecimal(value: string): { numerator: bigint; scale: bigint } {
  if (typeof value !== "string" || !/^\d{1,20}(\.\d{1,30})?$/.test(value.trim())) throw new Error("Not a decimal Plunko can read.");
  const [whole, fraction = ""] = value.trim().split(".");
  return { numerator: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length) };
}

/** Shares for a USDC amount at `tokensPerShare`, rounded DOWN so the user never burns more than asked. */
export function sharesForUsdc(usdcAtomic: bigint, tokensPerShare: string): bigint {
  const { numerator, scale } = parseDecimal(tokensPerShare);
  if (numerator <= 0n) throw new Error("The vault's share price is zero.");
  return (usdcAtomic * scale) / numerator;
}

/** USDC for a share amount at `tokensPerShare`, rounded down. Same decimals on both sides (6). */
export function usdcForShares(shares: bigint, tokensPerShare: string): bigint {
  const { numerator, scale } = parseDecimal(tokensPerShare);
  return (shares * numerator) / scale;
}

// ------------------------------------------------------------------- what the screens share

/** The server's kill-switch refusal (KOBBY_VAULT_ENABLED off). The app recognises it by these words. */
export const VAULT_OFF_REASON = "Saving in the vault from the app is switched off right now. Nothing was prepared.";

/**
 * Rent a first deposit pays for the share account, used for estimates before the server has
 * prepared anything. The share account is a plain token account, so this is the same 165-byte
 * rent; the preparation's own `rentLamports` (read from the simulation) replaces it.
 */
/** The higher-yield vault's own switch (KOBBY_VAULT_HIGHER_ENABLED off). Same first words, so `isVaultOff` reads it. */
export const VAULT_HIGHER_OFF_REASON = "Saving in the vault from the app is switched off right now for the higher-yield vault. Nothing was prepared.";

/** A higher-yield deposit asked for without the user's tick on the queue warning. */
export const QUEUE_ACK_MISSING = "You haven't confirmed the withdrawal-queue warning for the higher-yield vault. Nothing was sent.";

/**
 * The total-cap refusals (server/services/vault.ts vaultDepositPrepare). The server writes them in
 * English; the app recognises them by these words (parseVaultTotalReason) and says them in the
 * screen's language with the same amounts.
 */
export const VAULT_POSITION_UNREAD =
  "Plunko couldn't read how much you already have saved, so it can't check the limit while Plunko is new. Nothing was prepared.";

const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;

/** Dollars in a refusal: rounded DOWN to the cent, with thousands commas ("$1,234.50"). */
export function refusalDollars(usd: number): string {
  const cents = Number.isFinite(usd) && usd > 0 ? Math.floor(Math.round(usd * 1e6) / 1e4) : 0;
  const whole = Math.floor(cents / 100).toString().replace(THOUSANDS, ",");
  return `$${whole}.${String(cents % 100).padStart(2, "0")}`;
}

/** Over the total, with room left: says how much more can go in. */
export function vaultTotalRoomReason(roomUsd: number, capUsd: number): string {
  return `You can add up to ${refusalDollars(roomUsd)} more while Plunko is new: savings are limited to ${refusalDollars(capUsd)} in total. Nothing was prepared.`;
}

/** Over the total with no room left (less than a cent). */
export function vaultTotalFullReason(capUsd: number): string {
  return `Your savings have reached the ${refusalDollars(capUsd)} limit while Plunko is new, so nothing more can go in yet. Nothing was prepared.`;
}

const ROOM_PATTERN = /^You can add up to \$([\d,]+\.\d{2}) more while Plunko is new: savings are limited to \$([\d,]+\.\d{2}) in total\. Nothing was prepared\.$/;
const FULL_PATTERN = /^Your savings have reached the \$([\d,]+\.\d{2}) limit while Plunko is new, so nothing more can go in yet\. Nothing was prepared\.$/;
const parseDollars = (text: string) => Number(text.replace(/,/g, ""));

/** The amounts in a total-cap refusal, or null when the reason is not one. */
export function parseVaultTotalReason(
  reason: string | null | undefined,
): { kind: "room"; roomUsd: number; capUsd: number } | { kind: "full"; capUsd: number } | null {
  const text = (reason ?? "").trim();
  const room = ROOM_PATTERN.exec(text);
  if (room) return { kind: "room", roomUsd: parseDollars(room[1]), capUsd: parseDollars(room[2]) };
  const full = FULL_PATTERN.exec(text);
  if (full) return { kind: "full", capUsd: parseDollars(full[1]) };
  return null;
}

/**
 * The savings total a screen holds amounts to: the server's (kobby.tradeStatus vaultTotalMaxUsd)
 * when it is a number in (0, VAULT_TOTAL_CEILING_USD], else the compiled default. Only for what a
 * screen suggests and accepts in its field; the server enforces its own value either way.
 */
export function vaultTotalCap(serverValue: unknown): number {
  return typeof serverValue === "number" && Number.isFinite(serverValue) && serverValue > 0 && serverValue <= VAULT_TOTAL_CEILING_USD
    ? serverValue
    : VAULT_TOTAL_DEFAULT_USD;
}

/**
 * How much more a saver can put in, from the cap and BOTH vault positions (kobby.vaultPosition),
 * rounded down to the cent and never below zero. Null while either position is unread: a screen
 * then falls back to the cap, and the server, which reads both itself, has the last word.
 */
export function vaultRoomUsd(capUsd: number, positions: readonly ({ ok: boolean; valueUsd?: number } | null | undefined)[]): number | null {
  if (!Number.isFinite(capUsd) || capUsd <= 0) return null;
  let held = 0;
  for (const position of positions) {
    if (!position?.ok || typeof position.valueUsd !== "number" || !Number.isFinite(position.valueUsd) || position.valueUsd < 0) return null;
    held += position.valueUsd;
  }
  return Math.max(0, Math.floor(Math.round((capUsd - held) * 1e6) / 1e4) / 100);
}

function shortUsd(value: number, t?: Tr): string {
  const abs = Math.abs(value);
  if (!t) {
    if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
    if (abs >= 1e4) return `$${(value / 1e3).toFixed(1)}k`;
    return `$${value.toFixed(abs >= 100 ? 0 : 2)}`;
  }
  // "US$ 1,2 mi" / "US$ 22,6 M": the catalog's short units, the language's decimal mark.
  const symbol = t.locale === "en" ? "$" : "US$ ";
  const units = t.copy.review.vault.units;
  if (abs >= 1e6) return `${symbol}${formatNumber(value / 1e6, t.locale, { decimals: 1 })}${units.million}`;
  if (abs >= 1e4) return `${symbol}${formatNumber(value / 1e3, t.locale, { decimals: 1 })}${units.thousand}`;
  return `${symbol}${formatNumber(value, t.locale, { decimals: abs >= 100 ? 0 : 2 })}`;
}

/** Below this free share of a vault (1%), the copy says "almost nothing can come out instantly". */
export const INSTANT_SCARCE_PCT = 0.01;

/**
 * The lowest reading Plunko has measured for the higher-yield vault: about $942 free of $22.6M
 * on 9 Dec 2026. Hours later the same day about $1.2M was free, so a roomier reading is always
 * shown next to this one: the figure moves fast and can be close to nothing.
 */
export const HIGHER_LOW_READING = "about $942 of $22.6M on 9 Dec 2026";

/** What a withdrawal waits for when the vault's cash is gone. One wording everywhere. */
export const QUEUE_WAITS = "a withdrawal waits until borrowers repay or new deposits arrive";

/**
 * The vault sentences in English (collected as en.review.vault). The reason constants in this
 * file stay as they are: the server and the guard compare them, so they never change language.
 */
export const VAULT_LINES = {
  lentOut: "Almost all of this vault is lent out.",
  scarce: `Almost nothing can come out instantly, so ${QUEUE_WAITS}.`,
  canFall: (low: string) => `That can fall to almost nothing (${low}), and then ${QUEUE_WAITS}.`,
  now: (instant: string, tvl: string) => `Right now about ${instant} of this vault's ${tvl} can come out instantly.`,
  tail: "Kamino gives no usual wait time.",
  lowReading: HIGHER_LOW_READING,
  units: { million: "M", thousand: "k" },
  nothingSent: "Nothing was sent.",
  prepareFallback: "Plunko couldn't prepare this.",
  depositsOff: "Vault deposits are switched off right now.",
  withdrawalsOff: "Vault withdrawals are switched off right now.",
  higherDepositsOff: "Higher-yield vault deposits are switched off right now.",
  higherWithdrawalsOff: "Higher-yield vault withdrawals are switched off right now.",
  /** A deposit over the saver's total, with the room left and the total ("$120.00", "$500.00"). */
  totalRoom: (room: string, cap: string) => `You can add up to ${room} more while Plunko is new: savings are limited to ${cap} in total.`,
  /** A deposit with no room left under the total. */
  totalFull: (cap: string) => `Your savings have reached the ${cap} limit while Plunko is new, so nothing more can go in yet.`,
} as const;

/**
 * The warning a user must tick before a higher-yield deposit is prepared. `instantUsd` and
 * `tvlUsd` are the live Kamino reading when there is one.
 */
export function queueWarningLine(reading?: { instantUsd: number; tvlUsd: number } | null, t?: Tr): string {
  const words = t?.copy.review.vault ?? VAULT_LINES;
  if (!reading || !Number.isFinite(reading.instantUsd) || !Number.isFinite(reading.tvlUsd) || !(reading.tvlUsd > 0)) {
    return `${words.lentOut} ${words.scarce} ${words.tail}`;
  }
  const now = words.now(shortUsd(reading.instantUsd, t), shortUsd(reading.tvlUsd, t));
  if (reading.instantUsd / reading.tvlUsd < INSTANT_SCARCE_PCT) {
    return `${now} ${words.scarce} ${words.tail}`;
  }
  return `${now} ${words.canFall(words.lowReading)} ${words.tail}`;
}

/** Check's own tick, before Sign is reached, for a plan with a higher part. Sign still asks with QUEUE_ACK_LABEL. */
export const QUEUE_ACCEPT_LABEL = "I accept that the higher part can wait in a queue when I withdraw.";
export const QUEUE_ACCEPT_REASON = "Tick the box above to continue.";

export const QUEUE_ACK_LABEL = "I understand my withdrawal from this vault can wait in a queue.";

export const SHARE_ACCOUNT_RENT_LAMPORTS = TOKEN_ACCOUNT_RENT_LAMPORTS;

export function isVaultOff(reason: string | null | undefined): boolean {
  return typeof reason === "string" && reason.startsWith(VAULT_OFF_REASON.split(".")[0]);
}

/**
 * The words a screen shows for a refused preparation: the kill switch plainly, anything else in
 * the server's own words. Either way the refusal came before the wallet was asked, so it always
 * ends with "Nothing was sent." (once, whatever ending the server's reason carried). With `t`, a
 * reason the catalog knows is translated; one it doesn't reads as the plain fallback, and
 * vaultRefusal keeps the server's own words for Details.
 */
export function vaultRefusalLine(action: VaultAction, reason: string | null | undefined, t?: Tr): string {
  return vaultRefusal(action, reason, t).line;
}

const TRAILING_NOTHING = /\s*Nothing was (?:prepared|sent|signed or sent|signed)\.\s*$/;

/** vaultRefusalLine with the server's own reason kept for Details when it was not translated. */
export function vaultRefusal(action: VaultAction, reason: string | null | undefined, t?: Tr): { line: string; details: string | null } {
  const words = t?.copy.review.vault ?? VAULT_LINES;
  const deposit = action === "deposit";
  const sentence = (body: string) => (t ? `${body.replace(TRAILING_NOTHING, "").trim()} ${words.nothingSent}` : nothingSentLine(body));
  if (reason === VAULT_HIGHER_OFF_REASON) return { line: sentence(deposit ? words.higherDepositsOff : words.higherWithdrawalsOff), details: null };
  if (isVaultOff(reason)) return { line: sentence(deposit ? words.depositsOff : words.withdrawalsOff), details: null };
  if (!t || t.locale === "en") return { line: nothingSentLine(reason), details: null };
  const raw = (reason ?? "").trim();
  const total = deposit ? parseVaultTotalReason(raw) : null;
  if (total) {
    const money = (usd: number) => formatMoney(usd, "USD", t.locale, { decimals: 2 });
    return { line: sentence(total.kind === "room" ? words.totalRoom(money(total.roomUsd), money(total.capUsd)) : words.totalFull(money(total.capUsd))), details: null };
  }
  const known = VAULT_REASON_IDS.get(raw);
  if (known) return { line: t.copy.review.vaultReasons[known], details: null };
  return { line: sentence(words.prepareFallback), details: raw || null };
}

export type DepositsState = "on" | "off" | "checking" | "unknown";

/**
 * Whether vault deposits are on, from kobby.vaultInstant's `enabled`. It fails closed: a query
 * that is still loading or failed is never read as "on", so the Sign banner shows either way.
 */
export function depositsState(query: { isPending: boolean; isError: boolean; data?: { enabled?: boolean } | null }): DepositsState {
  if (query.data?.enabled === true) return "on";
  if (query.data?.enabled === false) return "off";
  if (query.isPending && !query.isError) return "checking";
  return "unknown";
}

/**
 * The Sign screen's one banner about deposits. Swaps on Sign are real and still move money, so
 * no line here says or hints that the user is practising.
 */
export const DEPOSITS_BANNER: Readonly<Record<Exclude<DepositsState, "on">, { title: string; body: string }>> = Object.freeze({
  off: {
    title: "Vault deposits are switched off right now",
    body: "Your plan is kept and nothing was sent. Keep the steady part as USDC in your own wallet until deposits are back on. Swaps on this screen are still real and still need your signature.",
  },
  checking: {
    title: "Checking whether vault deposits are on…",
    body: "Swaps on this screen are real and need your signature either way.",
  },
  unknown: {
    title: "Plunko can't confirm vault deposits are on",
    body: "Plunko will not guess. If deposits are off, Plunko stops the deposit before your wallet opens, and nothing is sent. Swaps on this screen are still real and still need your signature.",
  },
});

/** The banner for one vault part: the steady copy above, or the same facts worded for the higher-yield vault. */
export function depositsBanner(state: Exclude<DepositsState, "on">, part: VaultPart = "steady", t?: Tr): { title: string; body: string } {
  if (t) return t.copy.review.banner[part][state];
  if (part === "steady") return DEPOSITS_BANNER[state];
  const base = DEPOSITS_BANNER[state];
  return {
    title: /^Vault deposits/.test(base.title) ? base.title.replace("Vault deposits", "Higher-yield vault deposits") : base.title.replace("vault deposits", "higher-yield vault deposits"),
    body: base.body.replace("Keep the steady part as USDC", "Keep the higher-yield part as USDC"),
  };
}

/** The steady part's own line when deposits are off: short, because the banner above says the rest. */
export const DEPOSITS_OFF_INLINE = "Deposits are off right now (see the note at the top). Keep this part as USDC in your own wallet.";

/** The vault reasons the server sends in English, by id (collected as en.review.vaultReasons). */
export const VAULT_REASONS = {
  relayNoUsdcAccount: RELAY_NO_USDC_ACCOUNT,
  relayUnavailable: RELAY_UNAVAILABLE,
  queueAckMissing: QUEUE_ACK_MISSING,
  off: VAULT_OFF_REASON,
  higherOff: VAULT_HIGHER_OFF_REASON,
  positionUnread: VAULT_POSITION_UNREAD,
} as const;

/** The vault's own words on the screens that show them (collected as en.review.vaultScreen). */
export const VAULT_SCREEN_COPY = {
  queueAcceptLabel: QUEUE_ACCEPT_LABEL,
  queueAcceptReason: QUEUE_ACCEPT_REASON,
  queueAckLabel: QUEUE_ACK_LABEL,
  depositsOffInline: DEPOSITS_OFF_INLINE,
} as const;

/** Both parts' deposit banners in English (collected as en.review.banner). */
export const DEPOSITS_BANNERS = {
  steady: { off: depositsBanner("off"), checking: depositsBanner("checking"), unknown: depositsBanner("unknown") },
  higher: { off: depositsBanner("off", "higher"), checking: depositsBanner("checking", "higher"), unknown: depositsBanner("unknown", "higher") },
} as const;

const VAULT_REASON_IDS: ReadonlyMap<string, keyof typeof VAULT_REASONS> = new Map(
  (Object.entries(VAULT_REASONS) as [keyof typeof VAULT_REASONS, string][]).map(([id, text]) => [text, id]),
);

/** Atomic USDC (6 decimals) for typed dollars: the same rounding as the server's toAtomic. */
export function usdcAtomic(amountUsd: number): bigint {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return 0n;
  return BigInt(Math.floor(amountUsd * 1e6 + 1e-6));
}

export type VaultDepositAsk = {
  request: VaultRequest & { action: "deposit" };
  input: { owner: string; part: VaultPart; amountUsdc: number; queueAcknowledged?: true };
};
export type VaultWithdrawAsk = {
  request: VaultRequest & { action: "withdraw" };
  input: { owner: string; part: VaultPart; amountUsdc: number } | { owner: string; part: VaultPart; all: true };
};

/**
 * The device's record of a deposit and the prepare mutation's input, built together so the
 * atomic amount the phone check holds the server to is the one the server was asked for.
 * Null when the amount is not above zero or over `capUsd`, which defaults to the hard ceiling: the
 * saver's live total is the server's to check.
 */
export function vaultDepositAsk(
  owner: string,
  amountUsd: number,
  part: VaultPart = "steady",
  capUsd: number = VAULT_TOTAL_CEILING_USD,
  opts: { queueAcknowledged?: boolean } = {},
): VaultDepositAsk | null {
  const atomic = usdcAtomic(amountUsd);
  if (atomic <= 0n || amountUsd > capUsd) return null;
  const vault = KAMINO_VAULTS[part];
  // A vault with a queue warning is never asked for without the user's own tick.
  if (vault.queueWarning && opts.queueAcknowledged !== true) return null;
  const acknowledged = vault.queueWarning ? ({ queueAcknowledged: true } as const) : {};
  return {
    request: { action: "deposit", owner, vault: vault.address, atomic: atomic.toString(), ...acknowledged },
    input: { owner, part, amountUsdc: Number(atomic) / 1e6, ...acknowledged },
  };
}

/** A withdraw of typed dollars, or of everything. No cap: money coming out is never capped. */
export function vaultWithdrawAsk(owner: string, choice: { all: true } | { amountUsd: number }, part: VaultPart = "steady"): VaultWithdrawAsk | null {
  const vault = KAMINO_VAULTS[part];
  if ("all" in choice) {
    return { request: { action: "withdraw", owner, vault: vault.address, amountUsd: null, all: true }, input: { owner, part, all: true } };
  }
  const atomic = usdcAtomic(choice.amountUsd);
  if (atomic <= 0n) return null;
  const amountUsd = Number(atomic) / 1e6;
  return { request: { action: "withdraw", owner, vault: vault.address, amountUsd, all: false }, input: { owner, part, amountUsdc: amountUsd } };
}

/** Shares a deposit should mint at a share price read earlier; null when the price is unknown or unreadable. */
export function expectedShares(atomic: bigint, tokensPerShare: string | null | undefined): bigint | null {
  if (!tokensPerShare) return null;
  try {
    return sharesForUsdc(atomic, tokensPerShare);
  } catch {
    return null;
  }
}

/** "9.350241" from 9350241 atomic shares (6 decimals). */
export function formatShares(shares: bigint): string {
  const text = shares.toString().padStart(7, "0");
  return `${text.slice(0, -6)}.${text.slice(-6)}`;
}
