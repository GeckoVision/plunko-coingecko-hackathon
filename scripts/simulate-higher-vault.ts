/**
 * Read-only check of the higher-yield vault path against mainnet: prepares one deposit and one
 * withdraw through the same server code the app calls (Kamino KTX build, the vault guard, an
 * UNSIGNED simulateTransaction with sigVerify false) and prints what the simulation moved.
 * Nothing is signed and nothing is sent; no key is read.
 *
 *   pnpm tsx scripts/simulate-higher-vault.ts <wallet with USDC and SOL> [wallet holding RWA USDC shares]
 *
 * Without the second wallet it looks for a recent depositor of the vault that still holds shares.
 * Uses SOLANA_RPC_URL, or the public mainnet RPC (slow and rate-limited: run it again on a 429).
 */
import { PublicKey } from "@solana/web3.js";

import { ownerAta } from "../lib/wallet/trade-guard";
import { getConnection } from "../server/services/solana";
import { defaultVaultDeps, vaultDepositPrepare, vaultWithdrawPrepare, type VaultDeps } from "../server/services/vault";
import { readShareBalance, readVaultInstant } from "../server/services/vault-liquidity";
import { HIGHER_VAULT } from "../shared/vault";

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function findHolder(): Promise<string | null> {
  const connection = getConnection();
  const signatures = await connection.getSignaturesForAddress(new PublicKey(HIGHER_VAULT.address), { limit: 40 });
  const seen = new Set<string>();
  for (const entry of signatures) {
    if (entry.err) continue;
    await pause(700);
    // A transaction this client cannot decode is skipped, not fatal.
    const tx = await connection.getTransaction(entry.signature, { maxSupportedTransactionVersion: 0 }).catch(() => null);
    const payer = tx?.transaction.message.staticAccountKeys[0]?.toBase58();
    if (!payer || seen.has(payer)) continue;
    seen.add(payer);
    await pause(700);
    if ((await readShareBalance(connection, payer, HIGHER_VAULT)) >= 2_000_000n) return payer;
  }
  return null;
}

function report(label: string, prepared: Awaited<ReturnType<typeof vaultDepositPrepare>> | Awaited<ReturnType<typeof vaultWithdrawPrepare>>) {
  const group = prepared.groups[0];
  console.log(`\n${label}: ${prepared.ok ? "OK" : "REFUSED"}`);
  if (prepared.reason) console.log(`  reason: ${prepared.reason}`);
  if (group) {
    console.log(`  bytes: ${group.sizeBytes} (ceiling ${HIGHER_VAULT.maxBytes}), lookup tables: ${JSON.stringify(group.addressLookupTableAddresses)}`);
    console.log(`  simulation ok: ${group.simulation?.ok}, compute units: ${group.simulation?.unitsConsumed}, error: ${group.simulation?.error ?? "none"}`);
    console.log(`  programs: ${group.instructions.map((ix) => short(ix.programId)).join(", ")}`);
  }
  if (prepared.action === "withdraw") console.log(`  shares: ${prepared.shares}, USDC expected: ${prepared.expectedAtomic}, tokens per share: ${prepared.tokensPerShare}`);
  if (prepared.action === "deposit") console.log(`  USDC in: ${prepared.atomic}, rent: ${prepared.rentLamports} lamports`);
}

async function main() {
  const [depositor, holderArg] = process.argv.slice(2);
  if (!depositor) throw new Error("Give a wallet that holds USDC and SOL as the first argument.");
  const deps: VaultDeps = { ...defaultVaultDeps(), env: { KOBBY_VAULT_ENABLED: "on", KOBBY_VAULT_HIGHER_ENABLED: "on" } };
  const instant = await readVaultInstant({ fetch: deps.fetch, now: Date.now }, "higher");
  console.log(`instant now: $${instant.instantUsd.toFixed(2)} of $${instant.tvlUsd.toFixed(0)} (${(instant.instantPct * 100).toFixed(3)}%), as of ${instant.asOf}`);

  report(`deposit $1 for ${short(depositor)}`, await vaultDepositPrepare({ owner: depositor, amountUsdc: 1, part: "higher", queueAcknowledged: true }, deps));
  report(`deposit $1 without the acknowledgement`, await vaultDepositPrepare({ owner: depositor, amountUsdc: 1, part: "higher" }, deps));

  await pause(1_500);
  const holder = holderArg ?? (await findHolder());
  if (!holder) {
    console.log("\nwithdraw: no recent depositor still holding shares was found; pass one as the second argument.");
    return;
  }
  console.log(`\nshare account of ${short(holder)}: ${short(await ownerAta(holder, HIGHER_VAULT.sharesMint))}`);
  await pause(1_500);
  report(`withdraw $1 for ${short(holder)}`, await vaultWithdrawPrepare({ owner: holder, amountUsdc: 1, part: "higher" }, deps));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
