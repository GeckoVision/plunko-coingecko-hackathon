/**
 * Create the "Plunko AI badges" collection (Metaplex Core). Run once per cluster.
 *
 *   pnpm tsx scripts/badges-create-collection.ts --keypair <authority.json> --minter <minter address>
 *     [--cluster devnet|mainnet] [--mainnet] [--rpc <url>] [--broadcast]
 *
 * --keypair   the collection's update authority; it also pays (about 0.002 SOL). On mainnet this
 *             is the founder's cold wallet. The file is read and never printed.
 * --minter    the server's hot key ADDRESS. It becomes an additional delegate in the collection's
 *             UpdateDelegate plugin, so it can mint into the collection and can be removed later.
 * Default: devnet, simulate only. --broadcast sends. Mainnet needs --cluster mainnet AND --mainnet.
 *
 * The collection carries PermanentFreezeDelegate { frozen: true }, so every badge in it can't be
 * sent or sold. That plugin can only be added at creation. No Royalties plugin.
 */
import { createCollection, mplCore } from "@metaplex-foundation/mpl-core";
import { createSignerFromKeypair, generateSigner, publicKey, signerIdentity } from "@metaplex-foundation/umi";
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { VersionedTransaction } from "@solana/web3.js";

import { sendAndConfirm } from "../server/services/badge-deps";
import { BADGE_COLLECTION_NAME, badgeUri } from "../shared/onchain-badges";
import { BadgeScriptError, connectChecked, parseBadgeArgs, readKeypairBytes, runBadgeScript } from "./badges-common";

void runBadgeScript(async () => {
  const args = parseBadgeArgs(process.argv.slice(2), ["minter"]);
  const minterText = args.values.get("minter");
  if (!minterText) throw new BadgeScriptError("--minter <address> is required: the server key that will mint.");
  const connection = await connectChecked(args);

  const umi = createUmi(args.rpcUrl).use(mplCore());
  const authority = createSignerFromKeypair(umi, umi.eddsa.createKeypairFromSecretKey(readKeypairBytes(args.keypairPath)));
  umi.use(signerIdentity(authority));
  const minter = publicKey(minterText);
  if (minter === authority.publicKey) throw new BadgeScriptError("The minter must be a different key from the collection authority.");
  const collection = generateSigner(umi);

  const latest = await connection.getLatestBlockhash("confirmed");
  const transaction = await createCollection(umi, {
    collection,
    name: BADGE_COLLECTION_NAME,
    uri: badgeUri("collection"),
    plugins: [
      { type: "PermanentFreezeDelegate", frozen: true, authority: { type: "UpdateAuthority" } },
      { type: "UpdateDelegate", additionalDelegates: [minter], authority: { type: "UpdateAuthority" } },
    ],
  })
    .setBlockhash(latest)
    .buildAndSign(umi);
  const wire = umi.transactions.serialize(transaction);

  console.log(`cluster      ${args.cluster}`);
  console.log(`authority    ${authority.publicKey}`);
  console.log(`minter       ${minter} (additional delegate)`);
  console.log(`collection   ${collection.publicKey}`);
  console.log(`uri          ${badgeUri("collection")}`);

  const simulation = await connection.simulateTransaction(VersionedTransaction.deserialize(wire), { sigVerify: true, commitment: "confirmed" });
  console.log(`simulation   ${simulation.value.err ? `FAILED ${JSON.stringify(simulation.value.err)}` : "ok"} · ${simulation.value.unitsConsumed ?? "?"} CU`);
  if (simulation.value.err) {
    for (const line of simulation.value.logs ?? []) console.log(`  ${line}`);
    throw new BadgeScriptError("The simulation failed. Nothing was sent.");
  }
  if (!args.broadcast) {
    console.log("Simulated only. Nothing was sent. Run again with --broadcast to create it (the collection address will be a new one).");
    return;
  }
  const signature = await sendAndConfirm(connection, wire, 60_000);
  console.log(`sent         ${signature}`);
  console.log(`Set on the server:  KOBBY_BADGE_COLLECTION=${collection.publicKey}`);
});
