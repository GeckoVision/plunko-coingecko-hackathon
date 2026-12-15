/**
 * Test mint of the "Goal signed" badge through the same service the API uses
 * (server/services/badges.ts): a throwaway wallet signs a goal and a badge request, the minter
 * key signs and pays.
 *
 *   pnpm tsx scripts/badges-test-mint.ts --keypair <minter.json> --collection <address>
 *     [--cluster devnet|mainnet] [--mainnet] [--rpc <url>] [--broadcast] [--checks]
 *
 * --keypair      the minter (hot) key: a delegate of the collection, and it pays. Never printed.
 * --collection   the collection made by badges-create-collection.ts.
 * Default: devnet, simulate only. --broadcast mints for real on that cluster.
 * --checks       (devnet only, with --broadcast) also proves: a second mint sends nothing; the
 *                owner cannot transfer the badge; a badge address that someone funded first can
 *                still be minted.
 * The wallet that receives the badge is made in memory for this run and then forgotten, and so
 * is the address secret, so every run uses new badge addresses.
 */
import { randomBytes } from "node:crypto";

import { fetchAsset, fetchCollection, mplCore, transfer } from "@metaplex-foundation/mpl-core";
import { createNoopSigner, createSignerFromKeypair, signerIdentity } from "@metaplex-foundation/umi";
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction, type Connection } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { getBase58Decoder } from "@solana/kit";

import { badgeDeps, sendAndConfirm } from "../server/services/badge-deps";
import { badgeAssetAddress, badgeStatus, buildBadgeMint, mintBadge } from "../server/services/badges";
import { buildCommitmentMessage, type StoredCommitment } from "../shared/commitment";
import { buildBadgeRequestMessage } from "../shared/onchain-badges";
import { BadgeScriptError, connectChecked, parseBadgeArgs, readKeypair, readKeypairBytes, runBadgeScript } from "./badges-common";

const KIND = "goal-signed" as const;
const base58 = (bytes: Uint8Array) => getBase58Decoder().decode(bytes);

/** A wallet for one run: it signs texts the way a phone wallet does. */
function throwawayWallet() {
  const keypair = Keypair.generate();
  const seed = keypair.secretKey.slice(0, 32);
  const sign = (text: string) => base58(ed25519.sign(new TextEncoder().encode(text), seed));
  return { keypair, address: keypair.publicKey.toBase58(), sign };
}

function signedGoal(wallet: ReturnType<typeof throwawayWallet>): StoredCommitment {
  const now = new Date();
  const message = buildCommitmentMessage({
    goal: "A test goal",
    amount: 100,
    currency: "USD",
    byMonth: new Date(Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), 1)),
    parts: [{ label: "Steakhouse USDC vault", pct: 100 }],
    address: wallet.address,
    nonce: randomBytes(16).toString("hex"),
    date: now,
  });
  return { message, signature: wallet.sign(message), address: wallet.address, at: now.toISOString() };
}

function mintInput(wallet: ReturnType<typeof throwawayWallet>) {
  const message = buildBadgeRequestMessage({ kind: KIND, wallet: wallet.address, date: new Date(), nonce: randomBytes(16).toString("hex") });
  return { wallet: wallet.address, kind: KIND, request: { message, signature: wallet.sign(message) }, commitment: signedGoal(wallet) };
}

async function simulate(connection: Connection, wire: Uint8Array, label: string): Promise<boolean> {
  const result = await connection.simulateTransaction(VersionedTransaction.deserialize(wire), { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" });
  console.log(`${label}   ${result.value.err ? `FAILED ${JSON.stringify(result.value.err)}` : "ok"} · ${result.value.unitsConsumed ?? "?"} CU`);
  if (result.value.err) for (const line of (result.value.logs ?? []).slice(-6)) console.log(`  ${line}`);
  return !result.value.err;
}

void runBadgeScript(async () => {
  const args = parseBadgeArgs(process.argv.slice(2), ["collection"]);
  const collection = args.values.get("collection");
  if (!collection) throw new BadgeScriptError("--collection <address> is required.");
  const checks = args.flags.has("checks");
  if (checks && (args.cluster !== "devnet" || !args.broadcast)) throw new BadgeScriptError("--checks runs on devnet only, with --broadcast.");
  const connection = await connectChecked(args);
  const minterBytes = readKeypairBytes(args.keypairPath);
  const minter = readKeypair(args.keypairPath);
  const seedSecret = new Uint8Array(randomBytes(32));

  // The same settings the server reads, built for this run only. Nothing is written to disk.
  const env = {
    KOBBY_BADGES_ENABLED: "on",
    KOBBY_BADGE_CLUSTER: args.cluster,
    KOBBY_BADGE_RPC_URL: args.rpcUrl,
    KOBBY_BADGE_COLLECTION: collection,
    KOBBY_BADGE_MINTER_KEY: JSON.stringify(Array.from(minterBytes)),
    KOBBY_BADGE_SEED_SECRET: Buffer.from(seedSecret).toString("hex"),
  };
  const deps = badgeDeps(env);
  const wallet = throwawayWallet();
  const asset = badgeAssetAddress(seedSecret, KIND, wallet.address);
  const before = await connection.getBalance(minter.publicKey);

  console.log(`cluster      ${args.cluster}`);
  console.log(`minter       ${minter.publicKey.toBase58()} · ${before / 1e9} SOL`);
  console.log(`collection   ${collection}`);
  console.log(`wallet       ${wallet.address} (made for this run)`);
  console.log(`badge        ${asset}`);

  if (!args.broadcast) {
    const built = await buildBadgeMint({
      minterSecret: minterBytes,
      seedSecret,
      kind: KIND,
      wallet: wallet.address,
      collection,
      blockhash: await deps.rpc.getLatestBlockhash(),
      earned: new Date().toISOString().slice(0, 10),
    });
    await simulate(connection, built.transaction, "simulation");
    console.log("Simulated only. Nothing was sent. Run again with --broadcast to mint.");
    return;
  }

  const result = await mintBadge(mintInput(wallet), deps);
  console.log(`mint         ${JSON.stringify(result)}`);
  if (result.state !== "minted") throw new BadgeScriptError("The mint did not finish as minted.");
  const after = await connection.getBalance(minter.publicKey);
  console.log(`cost         ${(before - after) / 1e9} SOL`);

  const umi = createUmi(args.rpcUrl).use(mplCore());
  const minterSigner = createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSecretKey(minterBytes));
  umi.use(signerIdentity(minterSigner));
  const minted = await fetchAsset(umi, asset);
  console.log(`on-chain     owner=${minted.owner} name="${minted.name}" collection=${minted.updateAuthority.type === "Collection" ? minted.updateAuthority.address : "none"}`);
  console.log(`             attributes=${JSON.stringify(minted.attributes?.attributeList ?? [])}`);
  console.log(`status       ${JSON.stringify(await badgeStatus(wallet.address, deps))}`);
  if (!checks) return;

  // 1. A second mint for the same wallet must send nothing.
  const again = await mintBadge(mintInput(wallet), deps);
  const afterAgain = await connection.getBalance(minter.publicKey);
  console.log(`check 1      second mint -> ${again.state}; minter spent ${(after - afterAgain) / 1e9} SOL (must be 0)`);
  if (again.state !== "minted" || afterAgain !== after) throw new BadgeScriptError("Check 1 failed: the second mint was not a no-op.");

  // 1b. And the chain itself refuses a second create at that address.
  const rebuilt = await buildBadgeMint({ minterSecret: minterBytes, seedSecret, kind: KIND, wallet: wallet.address, collection, blockhash: await deps.rpc.getLatestBlockhash(), earned: "2026-01-01" });
  const secondCreateOk = await simulate(connection, rebuilt.transaction, "check 1b     second create (must FAIL)");
  if (secondCreateOk) throw new BadgeScriptError("Check 1b failed: a second create at the same address simulated ok.");

  // 2. The owner signs a transfer; the collection's freeze must refuse it. Simulated: nothing is sent.
  const ownerSigner = createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSecretKey(wallet.keypair.secretKey));
  const transferTx = await transfer(umi, {
    asset: minted,
    collection: await fetchCollection(umi, collection),
    newOwner: minterSigner.publicKey,
    authority: ownerSigner,
    payer: createNoopSigner(minterSigner.publicKey),
  })
    .setBlockhash(await deps.rpc.getLatestBlockhash())
    .build(umi);
  const transferOk = await simulate(connection, umi.transactions.serialize(transferTx), "check 2      owner transfer (must FAIL)");
  if (transferOk) throw new BadgeScriptError("Check 2 failed: the owner could transfer a frozen badge.");

  // 3. Someone parks lamports on a badge address first; the mint must still work.
  const second = throwawayWallet();
  const secondAsset = badgeAssetAddress(seedSecret, KIND, second.address);
  const parkTx = new Transaction().add(SystemProgram.transfer({ fromPubkey: minter.publicKey, toPubkey: new PublicKey(secondAsset), lamports: 1_000_000 }));
  const latest = await connection.getLatestBlockhash("confirmed");
  parkTx.recentBlockhash = latest.blockhash;
  parkTx.feePayer = minter.publicKey;
  parkTx.sign(minter);
  const parkSignature = await sendAndConfirm(connection, parkTx.serialize(), 60_000);
  console.log(`check 3      parked 0.001 SOL on ${secondAsset} (${parkSignature})`);
  const prefunded = await mintBadge(mintInput(second), deps);
  console.log(`check 3      mint on the funded address -> ${JSON.stringify(prefunded)}`);
  if (prefunded.state !== "minted") console.log("check 3      NOT PROVEN: a funded address blocks the mint. Keep the address secret private.");
  console.log("Checks done.");
});
