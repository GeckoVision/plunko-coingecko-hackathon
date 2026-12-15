// The fee relay: a saver who signed in with email, Google or Apple has a Coinbase CDP wallet and
// no SOL, so our Kora pays the network fee. Kora's API key lives in the server's environment and
// never reaches the phone: anyone holding it could make Kora pay their fees.
//
// The order is the one proven on mainnet on 11 Dec 2026 (tx 5hEZFwH4...JFcMztFJHeQC):
//   1. the phone builds the transaction with Kora's address as fee payer;
//   2. THIS route checks who is asking and what they ask, then Kora signs as fee payer. Kora adds
//      a balance assertion (Lighthouse) that changes the bytes, which is why Kora signs first;
//   3. the phone has CDP sign as the saver, then sends.
//
// Wallet apps (Seeker wallet, Phantom, Solflare) go through the same route since 11 Dec 2026
// (founder: Plunko pays their fee too). They have no CDP token, so the caller check is replaced by
// three limits: the transaction has exactly two signers (Kora, then the saver), a server switch
// (RELAY_WALLET_APPS=off turns it off) and a daily budget in the store for wallet-app signatures
// and for the one share-account rent, so fresh keys cannot drain Kora. Without the store, wallet
// apps get no relay at all (fail closed) and the phone falls back to the wallet paying its own fee.
//
// What the route refuses, before Kora sees anything:
//   - a caller CDP does not vouch for: the phone sends the saver's CDP access token and the server
//     validates it with CDP's own API (our secret API key), so a stranger cannot spend Kora's SOL;
//     a wallet-app request instead passes the switch, the two-signer rule and the daily budget;
//   - a transaction whose fee payer is not Kora, or that no account of THIS saver signs;
//   - anything over Solana's size limit.
// Which programs Kora will pay for is the Kora node's own allowlist (its kora.toml), not this file.
import { VersionedTransaction } from "@solana/web3.js";

import { serverErrorEnglish } from "../../shared/server-errors";
import { UserFacingError } from "../_core/errors";
import { ownerAta } from "../../lib/wallet/trade-guard";
import { ASSOCIATED_TOKEN_PROGRAM, VAULT_SHARE_MINTS } from "../../shared/relay-rent";
import { SYSTEM_PROGRAM } from "../../shared/send";
import { defaultKvDeps, kvCall, kvReady } from "./kv";

/** Solana's packet limit. A larger transaction cannot land, so there is nothing to ask Kora. */
const MAX_TRANSACTION_BYTES = 1232;

/** The four server variables the relay reads; `process.env` fits as is. */
export type RelayEnv = Partial<Record<"KORA_RPC_URL" | "KORA_API_KEY" | "CDP_API_KEY_ID" | "CDP_API_KEY_SECRET" | "RELAY_WALLET_APPS", string>> &
  Record<string, string | undefined>;

export type RelayDeps = {
  env: RelayEnv;
  /** CDP's verdict on an access token: the saver's Solana addresses, or a throw. */
  validateAccessToken: (accessToken: string) => Promise<{ solanaAccounts: string[] }>;
  /** One JSON-RPC call to Kora. The implementation adds the API key; callers never see it. */
  kora: (method: string, params: Record<string, unknown>) => Promise<unknown>;
  /**
   * The once-per-saver record of the share-account rent Plunko paid (founder, 11 Dec 2026).
   * `reserve` returns false when this saver already had it; `release` undoes a reservation when
   * Kora did not sign; `refresh` re-records it (no "only if absent") after the chain showed the
   * earlier sponsorship never landed. Absent: Plunko pays no rent at all (fail closed).
   */
  rentLedger?: {
    reserve: (saver: string) => Promise<boolean>;
    release: (saver: string) => Promise<void>;
    refresh: (saver: string) => Promise<void>;
  };
  /**
   * Whether an account has ANY history on chain (one signature is enough, even if it was closed
   * since). The rent ledger records a reservation before Kora signs, so a signed transaction that
   * never landed (expired blockhash, the saver backed out) leaves the record although Kora paid
   * nothing; this lets the relay tell that apart from a share account that was really opened.
   * Absent or throwing: the record stands (fail closed).
   */
  accountEverExisted?: (address: string) => Promise<boolean>;
  /**
   * Whether an account exists on chain NOW (getAccountInfo). Kamino's deposit builder adds the
   * share-account CreateIdempotent on every deposit; when the account already exists that create
   * opens nothing and Kora pays no rent, so it is not a sponsorship. Absent or throwing: the
   * create is treated as a sponsorship and the rent rules apply (fail closed).
   */
  accountExists?: (address: string) => Promise<boolean>;
  /**
   * The daily budget for wallet-app requests, which carry no CDP token: `take` counts one and
   * returns false once today's cap is reached. Absent: wallet apps get no relay (fail closed).
   */
  walletAppBudget?: { take: (kind: WalletAppSpend) => Promise<boolean> };
};

export type WalletAppSpend = "sign" | "rent";
/** Default daily caps for wallet-app requests: ~200 fees and 10 share accounts (~0.02 SOL) a day. */
export const WALLET_APP_DAILY_CAP: Record<WalletAppSpend, number> = { sign: 200, rent: 10 };
export const WALLET_APPS_OFF = serverErrorEnglish("walletAppsOff");
export const WALLET_APPS_BUDGET = serverErrorEnglish("walletAppsBudget");
export const WALLET_APPS_RENT_BUDGET = serverErrorEnglish("walletAppsRentBudget");
export const WALLET_APPS_TWO_SIGNERS = serverErrorEnglish("walletAppsTwoSigners");

const LIGHTHOUSE = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
const ATA_CREATE_IDEMPOTENT = 1;
export const RENT_REFUSED = serverErrorEnglish("relayRentRefused");
/** Kora pays fees only: a System instruction naming its account (a transfer FROM it, an assign) is refused. */
export const KORA_SOL_REFUSED = serverErrorEnglish("relaySolRefused");
export const RENT_ALREADY = serverErrorEnglish("relayRentAlready");

/**
 * Which instruction makes Kora put up money beyond the fee. Kora's address is the fee payer, so it
 * is static key 0; any instruction that names key 0 can make Kora pay (a create's payer, a CPI that
 * debits a signer). Allowed: none, or ONE CreateIdempotent of this saver's vault share account.
 * Lighthouse's balance assertion (Kora's own) reads key 0 and moves nothing.
 */
export async function koraFundedShare(transaction: VersionedTransaction, saver: string): Promise<{ mint: string; account: string; index: number } | null> {
  const message = transaction.message;
  const keys = message.staticAccountKeys.map((key) => key.toBase58());
  let funded: { mint: string; account: string; index: number } | null = null;
  for (const [index, instruction] of message.compiledInstructions.entries()) {
    if (!instruction.accountKeyIndexes.includes(0)) continue;
    const program = keys[instruction.programIdIndex];
    if (program === LIGHTHOUSE) continue;
    if (program === SYSTEM_PROGRAM) throw new UserFacingError("relaySolRefused");
    const at = (index: number) => {
      const keyIndex = instruction.accountKeyIndexes[index];
      return keyIndex !== undefined && keyIndex < keys.length ? keys[keyIndex] : null;
    };
    const share =
      program === ASSOCIATED_TOKEN_PROGRAM &&
      instruction.data.length === 1 &&
      instruction.data[0] === ATA_CREATE_IDEMPOTENT &&
      instruction.accountKeyIndexes.length === 6 &&
      instruction.accountKeyIndexes.indexOf(0) === 0 &&
      instruction.accountKeyIndexes.lastIndexOf(0) === 0 &&
      at(2) === saver &&
      VAULT_SHARE_MINTS.includes(at(3) ?? "");
    if (!share || funded) throw new UserFacingError("relayRentRefused");
    const mint = at(3)!;
    const account = await ownerAta(saver, mint);
    if (at(1) !== account) throw new UserFacingError("relayRentRefused");
    funded = { mint, account, index };
  }
  return funded;
}

/** A sign-in (CDP) wallet sends its access token; a wallet app says so and carries no token. */
export type RelaySignInput = { transaction: string; accessToken: string } | { transaction: string; walletApp: true };
export type RelaySignResult = { transaction: string; feePayer: string };

/** Every variable is set: the relay can run. Values are never returned or logged. */
export function relayReady(env: RelayEnv): boolean {
  return Boolean(env.KORA_RPC_URL?.trim() && env.KORA_API_KEY?.trim() && env.CDP_API_KEY_ID?.trim() && env.CDP_API_KEY_SECRET?.trim());
}

/** Wallet apps may use the relay: the relay runs and RELAY_WALLET_APPS is not "off". */
export function walletAppsRelayOn(env: RelayEnv): boolean {
  return relayReady(env) && env.RELAY_WALLET_APPS?.trim().toLowerCase() !== "off";
}

/** Kora's fee-payer address, which the phone puts in the transaction before asking. */
export async function relayFeePayer(deps: RelayDeps): Promise<string> {
  if (!relayReady(deps.env)) throw new UserFacingError("relayOff");
  const reply = (await deps.kora("getPayerSigner", {})) as { signer_address?: unknown } | null;
  const address = reply?.signer_address;
  if (typeof address !== "string" || address.length < 32) throw new UserFacingError("relayNoPayer");
  return address;
}

function decode(base64: string): VersionedTransaction {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(base64, "base64");
  } catch {
    throw new UserFacingError("relayTxUnreadable");
  }
  if (bytes.length === 0 || bytes.length > MAX_TRANSACTION_BYTES) throw new UserFacingError("relayTxTooLarge");
  try {
    return VersionedTransaction.deserialize(bytes);
  } catch {
    throw new UserFacingError("relayTxUnreadable");
  }
}

/**
 * Check the caller and the transaction, then have Kora sign it as fee payer. Returns Kora's
 * signed bytes for the saver to sign next. Kora's per-wallet limit counts against the saver
 * (`user_id`), read from the bytes, never taken from the caller.
 */
export async function relaySign(input: RelaySignInput, deps: RelayDeps): Promise<RelaySignResult> {
  if (!relayReady(deps.env)) throw new UserFacingError("relayOff");
  const transaction = decode(input.transaction);
  const walletApp = "walletApp" in input && input.walletApp === true;

  let accounts: string[] = [];
  if (walletApp) {
    if (!walletAppsRelayOn(deps.env) || !deps.walletAppBudget) throw new UserFacingError("walletAppsOff");
  } else {
    try {
      accounts = (await deps.validateAccessToken((input as { accessToken: string }).accessToken)).solanaAccounts;
    } catch {
      throw new UserFacingError("relaySignInExpired");
    }
  }

  const feePayer = await relayFeePayer(deps);
  const keys = transaction.message.staticAccountKeys.map((key) => key.toBase58());
  if (keys[0] !== feePayer) throw new UserFacingError("relayWrongPayer");

  const signers = keys.slice(1, transaction.message.header.numRequiredSignatures);
  let saver: string | undefined;
  if (walletApp) {
    // No token names the saver, so the bytes must: exactly one signer besides Kora.
    if (signers.length !== 1) throw new UserFacingError("walletAppsTwoSigners");
    saver = signers[0];
  } else {
    saver = signers.find((key) => accounts.includes(key));
    if (!saver) throw new UserFacingError("relayNotSigned");
  }

  // Rent: only the saver's first vault share account, once, reserved before Kora signs so two
  // requests at once cannot both get it; the reservation is undone when Kora does not sign.
  // Every policy check runs before a wallet-app budget is spent.
  const funded = await koraFundedShare(transaction, saver);
  // A repeat deposit: the share account is already open, so the create costs Kora nothing.
  const share = funded && (await shareAlreadyOpen(transaction, funded, deps)) ? null : funded;
  if (share && !deps.rentLedger) throw new UserFacingError("relayRentRefused");
  if (walletApp) {
    if (share && !(await deps.walletAppBudget!.take("rent"))) throw new UserFacingError("walletAppsRentBudget");
    if (!(await deps.walletAppBudget!.take("sign"))) throw new UserFacingError("walletAppsBudget");
  }
  if (share && !(await deps.rentLedger!.reserve(saver))) {
    if (!(await rentNeverLanded(saver, share.mint, deps))) throw new UserFacingError("relayRentAlready");
    await deps.rentLedger!.refresh(saver);
  }
  let signed: unknown;
  try {
    const reply = (await deps.kora("signTransaction", { transaction: input.transaction, signer_key: feePayer, user_id: saver })) as {
      signed_transaction?: unknown;
    } | null;
    signed = reply?.signed_transaction;
    if (typeof signed !== "string") throw new UserFacingError("relayNoSignature");
  } catch (caught) {
    if (share) await deps.rentLedger!.release(saver).catch(() => undefined);
    throw caught;
  }

  // Kora may add its balance assertion, but it must not change who pays or who signs.
  const back = decode(signed);
  const backKeys = back.message.staticAccountKeys.map((key) => key.toBase58());
  if (backKeys[0] !== feePayer || !backKeys.slice(1, back.message.header.numRequiredSignatures).includes(saver)) {
    throw new UserFacingError("relayDifferentTx");
  }
  return { transaction: signed, feePayer };
}

/**
 * The share account the create names is open on chain now, and nothing earlier in this transaction
 * can close it first (a CloseAccount ahead of the create would make Kora pay the rent again). Any
 * instruction before the create that names the account, or names an account through a lookup
 * table (which this check cannot read), keeps the sponsorship rules. A failed or missing lookup
 * keeps them too.
 */
async function shareAlreadyOpen(transaction: VersionedTransaction, funded: { account: string; index: number }, deps: RelayDeps): Promise<boolean> {
  if (!deps.accountExists) return false;
  const message = transaction.message;
  const keys = message.staticAccountKeys.map((key) => key.toBase58());
  for (const instruction of message.compiledInstructions.slice(0, funded.index)) {
    if (instruction.accountKeyIndexes.some((keyIndex) => keyIndex >= keys.length || keys[keyIndex] === funded.account)) return false;
  }
  try {
    return (await deps.accountExists(funded.account)) === true;
  } catch {
    return false;
  }
}

/**
 * The ledger says this saver had the rent, but did it land? Only a share account with no history
 * at all proves the earlier sponsorship never landed. Any history (opened, even if closed since to
 * reclaim the rent) or a failed lookup keeps the refusal.
 */
async function rentNeverLanded(saver: string, mint: string, deps: RelayDeps): Promise<boolean> {
  if (!deps.accountEverExisted) return false;
  try {
    return (await deps.accountEverExisted(await ownerAta(saver, mint))) === false;
  } catch {
    return false;
  }
}

/** Production wiring: CDP's server SDK for tokens, Kora over HTTPS with the key from the env. */
export function defaultRelayDeps(env: RelayEnv = process.env): RelayDeps {
  const kv = defaultKvDeps();
  const rentKey = (saver: string) => `plunko:relay-rent:${saver}`;
  const cap = (kind: WalletAppSpend) => {
    const text = env[kind === "sign" ? "RELAY_WALLET_SIGNS_PER_DAY" : "RELAY_WALLET_RENTS_PER_DAY"]?.trim();
    const raw = text ? Number(text) : Number.NaN;
    // Unset or blank: the default. "0" stops that spend for wallet apps.
    return Number.isInteger(raw) && raw >= 0 ? raw : WALLET_APP_DAILY_CAP[kind];
  };
  return {
    env,
    walletAppBudget: kvReady(kv.env)
      ? {
          take: async (kind) => {
            const key = `plunko:relay-wallet:${kind}:${new Date().toISOString().slice(0, 10)}`;
            const count = Number(await kvCall(kv, ["INCR", key]));
            if (count === 1) await kvCall(kv, ["EXPIRE", key, 2 * 24 * 60 * 60]);
            return Number.isFinite(count) && count <= cap(kind);
          },
        }
      : undefined,
    rentLedger: kvReady(kv.env)
      ? {
          reserve: async (saver) => (await kvCall(kv, ["SET", rentKey(saver), new Date().toISOString(), "NX"])) === "OK",
          release: async (saver) => {
            await kvCall(kv, ["DEL", rentKey(saver)]);
          },
          refresh: async (saver) => {
            await kvCall(kv, ["SET", rentKey(saver), new Date().toISOString()]);
          },
        }
      : undefined,
    accountEverExisted: async (address) => {
      const response = await fetch(env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [address, { limit: 1 }] }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await response.json().catch(() => null)) as { result?: unknown; error?: unknown } | null;
      // Anything but a clean list is an unknown, and an unknown must keep the refusal.
      if (!response.ok || !body || body.error || !Array.isArray(body.result)) throw new Error("signature lookup failed");
      return body.result.length > 0;
    },
    accountExists: async (address) => {
      const response = await fetch(env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [address, { encoding: "base64", commitment: "confirmed" }] }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await response.json().catch(() => null)) as { result?: { value?: unknown } | null; error?: unknown } | null;
      // Only a clean answer counts; anything else is an unknown, and an unknown keeps the rent rules.
      if (!response.ok || !body || body.error || !body.result || typeof body.result !== "object" || !("value" in body.result)) {
        throw new Error("account lookup failed");
      }
      return body.result.value !== null;
    },
    validateAccessToken: async (accessToken) => {
      const { CdpClient } = await import("@coinbase/cdp-sdk");
      const cdp = new CdpClient({ apiKeyId: env.CDP_API_KEY_ID, apiKeySecret: env.CDP_API_KEY_SECRET });
      const user = await cdp.endUser.validateAccessToken({ accessToken });
      const fromObjects = (user.solanaAccountObjects ?? []).map((account) => account.address);
      return { solanaAccounts: fromObjects.length > 0 ? fromObjects : (user.solanaAccounts ?? []) };
    },
    kora: async (method, params) => {
      const response = await fetch(env.KORA_RPC_URL!.trim(), {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": env.KORA_API_KEY!.trim() },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await response.json().catch(() => null)) as { result?: unknown; error?: { message?: unknown } } | null;
      if (!response.ok || !body || body.error) {
        // Kora's own message names the rule it applied; the key is in a header, never in here.
        const reason = typeof body?.error?.message === "string" ? body.error.message.slice(0, 200) : `HTTP ${response.status}`;
        throw new UserFacingError("relayRefused", { reason });
      }
      return body.result;
    },
  };
}
