import type { SerializedInstruction } from "../../shared/portfolio";
import { overCap, VAULT_TOTAL_CEILING_USD } from "../../shared/trade";
import {
  FARMS_PROGRAM_ID,
  KLEND_PROGRAM_ID,
  KVAULT_DATA_LENGTH,
  KVAULT_DEPOSIT_DISCRIMINATOR,
  KVAULT_DEPOSIT_LAYOUT,
  KVAULT_PROGRAM_ID,
  KVAULT_WITHDRAW_DISCRIMINATOR,
  KVAULT_WITHDRAW_LAYOUT,
  KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR,
  KVAULT_WITHDRAW_RESERVE_LAYOUT,
  U64_MAX,
  vaultByAddress,
  type KaminoVault,
  type VaultAction,
  type VaultPolicy,
} from "../../shared/vault";
import { ASSOCIATED_TOKEN_PROGRAM_ID, COMPUTE_BUDGET_PROGRAM_ID, SYSTEM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./claim-guard";
import {
  checkCompute,
  checkPriorityFee,
  checkSigners,
  checkSizes,
  decode,
  keyAt,
  ownerAta,
  Refusal,
  refuse,
  u64,
  type Budget,
  type TradeGuardResult,
} from "./trade-guard";

/**
 * Fail-closed check for a Kamino vault deposit or withdraw. The server runs it before it
 * returns anything; the phone runs it (lib/wallet/vault-phone.ts) on the instructions it
 * decompiled from its OWN compile, with its own bundled policy.
 *
 * One transaction, and inside it only:
 * - Compute Budget (limit and price, the trade guard's caps);
 * - at most one Associated Token Account `createIdempotent`, paid by and for the wallet, for
 *   the share mint on a deposit and the USDC mint on a withdraw;
 * - exactly one kvault instruction: a pinned discriminator (deposit, withdraw_from_available, or
 *   for a vault that allows it `withdraw` with its reserve leg), 16 bytes of data, the wallet as
 *   account 0 and the only signer, a vault from the policy as account 1, the vault's own token
 *   vault, mints and authority, and the wallet's own two token accounts.
 * - on a withdraw that carries Plunko's earnings fee (`fee`), exactly one Token `TransferChecked`
 *   of exactly that amount of USDC from the wallet's own USDC account to the treasury's, signed by
 *   the wallet, after the kvault instruction. Without `fee`, no token instruction at all.
 * A vault may also pin a size ceiling below Solana's (the higher-yield vault: 1,200 bytes).
 * Everything else is refused: Kamino Lend or Farms at top level, the System program, any other
 * Token instruction (a Token CloseAccount included), a second kvault instruction, any other program, a lookup
 * table other than the vault's own, an amount of zero or u64::MAX.
 */

export type VaultGuardInput = {
  action: VaultAction;
  owner: string;
  vault: string;
  /** USDC atomic on a deposit, shares atomic on a withdraw: what the kvault u64 must equal. */
  amount: string;
  groups: SerializedInstruction[][];
  transactionBytes: number[];
  /** The lookup tables each group is compiled with (the server names none). */
  lookupTables?: string[][];
  /**
   * Plunko's earnings fee on a withdraw (shared/earnings-fee.ts): the ONE token instruction the
   * guard admits. Absent or null: no token instruction at all, as before.
   */
  fee?: VaultFeeExpectation | null;
};

/** What the one fee transfer must be: this amount, to this treasury's USDC account. */
export type VaultFeeExpectation = { atomic: string; treasury: string };

const ATA_CREATE_IDEMPOTENT = 1;
const TOKEN_TRANSFER_CHECKED = 12;

function startsWith(data: Uint8Array, prefix: readonly number[]): boolean {
  return data.length >= prefix.length && prefix.every((byte, index) => data[index] === byte);
}

function programName(programId: string): string {
  const names: Record<string, string> = {
    [KVAULT_PROGRAM_ID]: "Kamino Vault",
    [KLEND_PROGRAM_ID]: "Kamino Lend",
    [FARMS_PROGRAM_ID]: "Kamino Farms",
    [TOKEN_PROGRAM_ID]: "SPL Token",
    [TOKEN_2022_PROGRAM_ID]: "Token-2022",
    [SYSTEM_PROGRAM_ID]: "System",
  };
  return names[programId] ?? programId;
}

function checkPolicy(policy: VaultPolicy, vault: string): KaminoVault {
  if (!policy || !Number.isFinite(policy.capUsd) || policy.capUsd <= 0) refuse("Plunko has no spending limit to check against.");
  if (!Array.isArray(policy.vaults) || !policy.vaults.includes(vault)) refuse("This vault is not one Plunko saves in.");
  const pinned = vaultByAddress(vault);
  if (!pinned) refuse("This vault is not one Plunko saves in.");
  return pinned;
}

function parseAmount(value: string): bigint {
  if (typeof value !== "string" || !/^\d{1,20}$/.test(value)) refuse("The amount is not a whole number Plunko can check.");
  const amount = BigInt(value);
  if (amount <= 0n) refuse("The amount must be above zero.");
  if (amount >= U64_MAX) refuse("The withdrawal asks for 'everything' instead of an exact amount.");
  return amount;
}

function checkTables(input: VaultGuardInput, vault: KaminoVault) {
  if (input.lookupTables === undefined) return;
  if (!Array.isArray(input.lookupTables) || input.lookupTables.length !== input.groups.length) {
    refuse("Plunko doesn't know which lookup tables this transaction uses.");
  }
  for (const tables of input.lookupTables) {
    if (!Array.isArray(tables) || tables.some((table) => table !== vault.lookupTable) || tables.length > 1) {
      refuse("The transaction names a lookup table that isn't the vault's own.");
    }
  }
}

async function checkAta(instruction: SerializedInstruction, data: Uint8Array, owner: string, mint: string) {
  if (data.length !== 1 || data[0] !== ATA_CREATE_IDEMPOTENT) {
    refuse("A token-account instruction does something other than create your token account.");
  }
  if (keyAt(instruction, 0) !== owner || keyAt(instruction, 2) !== owner) {
    refuse("A token-account instruction creates an account for a wallet that isn't yours.");
  }
  if (keyAt(instruction, 3) !== mint) refuse("A token-account instruction creates an account for a token this action doesn't use.");
  if (keyAt(instruction, 4) !== SYSTEM_PROGRAM_ID || keyAt(instruction, 5) !== TOKEN_PROGRAM_ID) {
    refuse("A token-account instruction names the wrong program.");
  }
  if (keyAt(instruction, 1) !== (await ownerAta(owner, mint))) {
    refuse("A token-account instruction creates an account that isn't your wallet's own.");
  }
}

async function checkKvault(instruction: SerializedInstruction, data: Uint8Array, input: VaultGuardInput, vault: KaminoVault, amount: bigint) {
  const deposit = input.action === "deposit";
  if (data.length !== KVAULT_DATA_LENGTH) refuse("The vault instruction carries data Plunko doesn't expect.");
  // A withdraw is `withdraw_from_available`, or, only for a vault that allows it, `withdraw` with its reserve leg.
  const reserveLeg = !deposit && startsWith(data, KVAULT_WITHDRAW_RESERVE_DISCRIMINATOR);
  if (reserveLeg && !vault.reserveWithdraw) refuse("The vault instruction withdraws through a lending reserve, which Plunko doesn't sign for this vault.");
  if (!reserveLeg && !startsWith(data, deposit ? KVAULT_DEPOSIT_DISCRIMINATOR : KVAULT_WITHDRAW_DISCRIMINATOR)) {
    refuse(deposit ? "The vault instruction is not a deposit." : "The vault instruction is not a withdrawal.");
  }
  const layout = deposit ? KVAULT_DEPOSIT_LAYOUT : reserveLeg ? KVAULT_WITHDRAW_RESERVE_LAYOUT : KVAULT_WITHDRAW_LAYOUT;
  if (instruction.keys.length < layout.minAccounts) refuse("The vault instruction is missing an account Plunko expects.");
  if (reserveLeg && keyAt(instruction, KVAULT_WITHDRAW_RESERVE_LAYOUT.reserveLegVault) !== vault.address) {
    refuse("The vault instruction's reserve step names a different vault than the one you chose.");
  }
  const user = instruction.keys[layout.user];
  if (!user || user.pubkey !== input.owner || !user.isSigner) refuse("The vault instruction is not signed by your wallet.");
  if (keyAt(instruction, layout.vault) !== vault.address) refuse("The vault instruction names a different vault than the one you chose.");
  if (keyAt(instruction, layout.tokenVault) !== vault.tokenVault || keyAt(instruction, layout.baseVaultAuthority) !== vault.baseVaultAuthority) {
    refuse("The vault instruction names a token vault that isn't this vault's own.");
  }
  if (keyAt(instruction, layout.tokenMint) !== vault.tokenMint || keyAt(instruction, layout.sharesMint) !== vault.sharesMint) {
    refuse("The vault instruction names a different token or share mint.");
  }
  if (keyAt(instruction, layout.userTokenAta) !== (await ownerAta(input.owner, vault.tokenMint))) {
    refuse("The vault instruction uses a USDC account that isn't your wallet's own.");
  }
  if (keyAt(instruction, layout.userSharesAta) !== (await ownerAta(input.owner, vault.sharesMint))) {
    refuse("The vault instruction uses a share account that isn't your wallet's own.");
  }
  if (
    keyAt(instruction, layout.klendProgram) !== KLEND_PROGRAM_ID ||
    keyAt(instruction, layout.tokenProgram) !== TOKEN_PROGRAM_ID ||
    keyAt(instruction, layout.sharesTokenProgram) !== TOKEN_PROGRAM_ID
  ) {
    refuse("The vault instruction names a program Plunko doesn't expect.");
  }
  // The wallet appears once, as the signing user; anywhere else it could be handed to a CPI.
  instruction.keys.forEach((key, index) => {
    if (index !== layout.user && key.pubkey === input.owner) refuse("The vault instruction names your wallet in a second place.");
  });
  const carried = u64(data, 8);
  if (carried === U64_MAX) refuse("The withdrawal asks for 'everything' instead of an exact amount.");
  if (carried !== amount) {
    refuse(deposit ? "The deposit amount is not the amount you asked for." : "The withdrawal burns a different number of shares than prepared.");
  }
}

function parseFee(input: VaultGuardInput): { atomic: bigint; treasury: string } | null {
  const fee = input.fee;
  if (fee === undefined || fee === null) return null;
  if (input.action !== "withdraw") refuse("Plunko charges its earnings fee only when you take money out.");
  if (typeof fee.atomic !== "string" || !/^\d{1,20}$/.test(fee.atomic)) refuse("The Plunko fee is not a whole number Plunko can check.");
  const atomic = BigInt(fee.atomic);
  if (atomic <= 0n || atomic >= U64_MAX) refuse("The Plunko fee is not an amount Plunko can check.");
  if (typeof fee.treasury !== "string" || fee.treasury.length < 32 || fee.treasury === input.owner) refuse("The Plunko fee goes to an account that isn't Plunko's.");
  return { atomic, treasury: fee.treasury };
}

/**
 * The earnings fee: a Token `TransferChecked` of exactly the shown amount of the vault's token
 * (USDC), from the wallet's own USDC account, signed by the wallet, to the treasury's USDC
 * account, and only after the vault withdraw put that USDC there.
 */
async function checkFeeTransfer(instruction: SerializedInstruction, data: Uint8Array, owner: string, vault: KaminoVault, fee: { atomic: bigint; treasury: string }) {
  if (instruction.programId !== TOKEN_PROGRAM_ID) refuse("The Plunko fee uses a token program Plunko doesn't expect.");
  if (data.length !== 10 || data[0] !== TOKEN_TRANSFER_CHECKED) refuse("A token instruction does something other than pay the Plunko fee.");
  if (data[9] !== vault.decimals) refuse("The Plunko fee transfer names the wrong number of decimals.");
  if (u64(data, 1) !== fee.atomic) refuse("The Plunko fee in the transaction is not the fee you were shown.");
  if (instruction.keys.length !== 4) refuse("The Plunko fee transfer names accounts Plunko doesn't expect.");
  if (keyAt(instruction, 0) !== (await ownerAta(owner, vault.tokenMint))) refuse("The Plunko fee is paid from an account that isn't your wallet's own.");
  if (keyAt(instruction, 1) !== vault.tokenMint) refuse("The Plunko fee is paid in a token this action doesn't use.");
  if (keyAt(instruction, 2) !== (await ownerAta(fee.treasury, vault.tokenMint))) refuse("The Plunko fee goes to an account that isn't Plunko's.");
  const authority = instruction.keys[3];
  if (!authority || authority.pubkey !== owner || !authority.isSigner) refuse("The Plunko fee transfer is not signed by your wallet.");
}

/**
 * The one entry point, for the server and the phone alike. `policy` is the caller's own
 * (PHONE_VAULT_POLICY on the phone, KOBBY_VAULT_POLICY with the env cap on the server).
 */
export async function guardVault(input: VaultGuardInput, policy: VaultPolicy): Promise<TradeGuardResult> {
  try {
    const vault = checkPolicy(policy, input.vault);
    const amount = parseAmount(input.amount);
    if (input.action !== "deposit" && input.action !== "withdraw") refuse("Plunko doesn't know this vault action.");
    if (!Array.isArray(input.groups) || input.groups.length !== 1) refuse("A vault deposit or withdrawal is one transaction.");
    const group = input.groups[0];
    if (!Array.isArray(group) || group.length === 0 || group.length > 6) refuse(`A transaction has ${group?.length ?? 0} instructions; Plunko allows 1 to 6 here.`);
    checkSizes(input.groups, input.transactionBytes);
    const ceiling = vault.maxBytes;
    if (ceiling !== undefined && input.transactionBytes.some((size) => size > ceiling)) {
      refuse(`The transaction is larger than Plunko expects for this vault (${Math.max(...input.transactionBytes)} bytes; at most ${ceiling}).`);
    }
    checkTables(input, vault);
    const fee = parseFee(input);
    // USDC is 1:1 to dollars, so the cap needs no price read. The guard holds one deposit to the
    // policy's cap and never above the compiled ceiling, whatever policy it is handed. The saver's
    // TOTAL across both vaults needs a live read, so the server checks that one.
    const depositCap = Math.min(policy.capUsd, VAULT_TOTAL_CEILING_USD);
    if (input.action === "deposit" && overCap(Number(amount) / 10 ** vault.decimals, depositCap)) {
      refuse(`Plunko deposits at most $${depositCap.toFixed(2)} at once.`);
    }
    checkSigners(input.groups[0], new Set([input.owner]));
    const ataMint = input.action === "deposit" ? vault.sharesMint : vault.tokenMint;
    const budget: Budget = { units: null, microLamports: null };
    let kvaults = 0;
    let atas = 0;
    let fees = 0;
    for (const instruction of group) {
      const data = decode(instruction.data);
      switch (instruction.programId) {
        case COMPUTE_BUDGET_PROGRAM_ID:
          if (instruction.keys.length) refuse("A compute-budget instruction names accounts.");
          checkCompute(data, budget);
          break;
        case ASSOCIATED_TOKEN_PROGRAM_ID:
          atas += 1;
          if (atas > 1) refuse("The transaction creates more than one token account.");
          await checkAta(instruction, data, input.owner, ataMint);
          break;
        case KVAULT_PROGRAM_ID:
          kvaults += 1;
          if (kvaults > 1) refuse("The transaction has more than one vault instruction.");
          await checkKvault(instruction, data, input, vault, amount);
          break;
        case FARMS_PROGRAM_ID:
          refuse("The transaction stakes or unstakes vault shares in a Kamino farm. Plunko only handles shares held in your wallet.");
          break;
        case TOKEN_PROGRAM_ID:
        case TOKEN_2022_PROGRAM_ID:
          if (!fee) refuse("The transaction carries a token instruction (a transfer or an account close) that a vault action doesn't need.");
          fees += 1;
          if (fees > 1) refuse("The transaction pays the Plunko fee more than once.");
          if (kvaults !== 1) refuse("The Plunko fee is paid before the vault withdraw.");
          await checkFeeTransfer(instruction, data, input.owner, vault, fee!);
          break;
        default:
          refuse(`The vault ${input.action} calls a program Plunko doesn't expect (${programName(instruction.programId)}).`);
      }
    }
    checkPriorityFee(budget);
    if (kvaults !== 1) refuse(`The transaction has no vault ${input.action} instruction.`);
    if (fee && fees !== 1) refuse("The transaction is missing the Plunko fee you were shown.");
    return { ok: true };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    return { ok: false, reason: "Plunko couldn't check this transaction, so it won't ask your wallet to sign it." };
  }
}
