/**
 * Simulate the whole badge life on a cluster without funds and without sending anything: the
 * node runs each case with `sigVerify: false`, so no key signs and no transaction exists
 * afterwards. Each case is one transaction that makes the collection and then mints into it
 * with the exact `create` instruction the server builds (server/services/badges.ts).
 *
 *   pnpm tsx scripts/badges-simulate.ts --payer <any funded address on that cluster>
 *     [--cluster devnet|mainnet] [--mainnet] [--rpc <url>]
 *
 * --payer is an address only: it "pays" inside the simulation and never signs. The authority,
 * the minter and the wallet are made in memory and forgotten.
 *
 * Cases: A mint as the collection's delegate (must pass) · B no delegate plugin (must fail) ·
 * C the owner transfers the badge (must fail: frozen; C' is the same transfer with no freeze, which
 * must pass, so the refusal is the freeze and nothing else) · D a second create at the same address
 * (must fail) · E lamports parked on the badge address first (reported, either way).
 */
import { randomBytes } from "node:crypto";

import { createCollection, mplCore, transfer } from "@metaplex-foundation/mpl-core";
import { createNoopSigner, generateSigner, publicKey, signerIdentity, type TransactionBuilder } from "@metaplex-foundation/umi";
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction, type Connection } from "@solana/web3.js";

import { buildBadgeMint } from "../server/services/badges";
import { BADGE_COLLECTION_NAME, badgeUri } from "../shared/onchain-badges";
import { BadgeScriptError, connectChecked, parseBadgeArgs, runBadgeScript } from "./badges-common";

const KIND = "goal-signed" as const;

/** Umi builder items as web3.js instructions. */
function instructionsOf(builder: TransactionBuilder): TransactionInstruction[] {
  return builder.getInstructions().map(
    (instruction) =>
      new TransactionInstruction({
        programId: new PublicKey(instruction.programId),
        keys: instruction.keys.map((key) => ({ pubkey: new PublicKey(key.pubkey), isSigner: key.isSigner, isWritable: key.isWritable })),
        data: Buffer.from(instruction.data),
      }),
  );
}

async function run(connection: Connection, label: string, expect: "pass" | "fail" | "report", payer: PublicKey, instructions: TransactionInstruction[], watch: string[] = []): Promise<boolean> {
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message();
  const result = await connection.simulateTransaction(new VersionedTransaction(message), {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
    accounts: { encoding: "base64", addresses: watch },
  });
  const passed = result.value.err === null;
  const verdict = expect === "report" ? (passed ? "passes" : "fails") : passed === (expect === "pass") ? "as expected" : "NOT AS EXPECTED";
  console.log(`${label}: ${passed ? "ok" : `refused ${JSON.stringify(result.value.err)}`} · ${result.value.unitsConsumed ?? "?"} CU · ${verdict}`);
  const logs = result.value.logs ?? [];
  if (!passed) for (const line of logs.filter((entry) => /Error|error|failed|Invalid|frozen|already/i.test(entry)).slice(0, 4)) console.log(`    ${line}`);
  watch.forEach((address, index) => {
    const account = result.value.accounts?.[index];
    if (account) console.log(`    ${address}: ${account.lamports} lamports, ${Buffer.from(account.data[0], "base64").length} bytes, owner ${account.owner}`);
  });
  return expect === "report" || passed === (expect === "pass");
}

void runBadgeScript(async () => {
  // --keypair is not used here: nothing signs. The common parser wants one, so name a placeholder.
  const args = parseBadgeArgs([...process.argv.slice(2), "--keypair", "(none)"], ["payer"]);
  const payerText = args.values.get("payer");
  if (!payerText) throw new BadgeScriptError("--payer <funded address> is required. It never signs.");
  if (args.broadcast) throw new BadgeScriptError("This script only simulates. It has no --broadcast.");
  const connection = await connectChecked(args);
  const payer = new PublicKey(payerText);

  const umi = createUmi(args.rpcUrl).use(mplCore());
  const payerSigner = createNoopSigner(publicKey(payerText));
  umi.use(signerIdentity(payerSigner));
  const authority = createNoopSigner(publicKey(Keypair.generate().publicKey.toBase58()));
  const minter = Keypair.generate();
  const wallet = Keypair.generate();
  const seedSecret = new Uint8Array(randomBytes(32));
  const collection = generateSigner(umi);

  const collectionIx = (withDelegate: boolean, frozen = true) =>
    instructionsOf(
      createCollection(umi, {
        collection,
        payer: payerSigner,
        updateAuthority: authority.publicKey,
        name: BADGE_COLLECTION_NAME,
        uri: badgeUri("collection"),
        plugins: [
          ...(frozen ? [{ type: "PermanentFreezeDelegate" as const, frozen: true, authority: { type: "UpdateAuthority" as const } }] : []),
          ...(withDelegate ? [{ type: "UpdateDelegate" as const, additionalDelegates: [publicKey(minter.publicKey.toBase58())], authority: { type: "UpdateAuthority" as const } }] : []),
        ],
      }),
    );

  // The server's own transaction, taken apart: its one instruction goes into each case as built.
  const built = await buildBadgeMint({
    minterSecret: minter.secretKey,
    seedSecret,
    kind: KIND,
    wallet: wallet.publicKey.toBase58(),
    collection: String(collection.publicKey),
    blockhash: await connection.getLatestBlockhash("confirmed"),
    earned: new Date().toISOString().slice(0, 10),
  });
  const mintIx = TransactionMessage.decompile(VersionedTransaction.deserialize(built.transaction).message).instructions;
  if (mintIx.length !== 1) throw new BadgeScriptError("The server's mint is not one instruction.");
  // The minter pays rent and the Metaplex fee inside the mint, so the simulation funds it first.
  const fundMinter = SystemProgram.transfer({ fromPubkey: payer, toPubkey: minter.publicKey, lamports: 50_000_000 });

  const transferIx = instructionsOf(
    transfer(umi, {
      asset: { publicKey: publicKey(built.asset), owner: publicKey(wallet.publicKey.toBase58()) },
      collection: { publicKey: collection.publicKey },
      newOwner: payerSigner.publicKey,
      authority: createNoopSigner(publicKey(wallet.publicKey.toBase58())),
      payer: payerSigner,
    }),
  );

  console.log(`cluster ${args.cluster} · simulation only, nothing is signed or sent`);
  console.log(`collection ${collection.publicKey} · minter ${minter.publicKey.toBase58()} · wallet ${wallet.publicKey.toBase58()} · badge ${built.asset}`);
  const asset = new PublicKey(built.asset);
  const results = [
    await run(connection, "A  mint as the collection's delegate", "pass", payer, [fundMinter, ...collectionIx(true), ...mintIx], [built.asset, String(collection.publicKey), minter.publicKey.toBase58()]),
    await run(connection, "B  mint with no delegate plugin on the collection", "fail", payer, [fundMinter, ...collectionIx(false), ...mintIx]),
    await run(connection, "C  the owner transfers the badge", "fail", payer, [fundMinter, ...collectionIx(true), ...mintIx, ...transferIx]),
    await run(connection, "C' the same transfer when the collection is not frozen (control)", "pass", payer, [fundMinter, ...collectionIx(true, false), ...mintIx, ...transferIx]),
    await run(connection, "D  a second create at the same address", "fail", payer, [fundMinter, ...collectionIx(true), ...mintIx, ...mintIx]),
    await run(connection, "E  lamports parked on the badge address first", "report", payer, [SystemProgram.transfer({ fromPubkey: payer, toPubkey: asset, lamports: 1_000_000 }), fundMinter, ...collectionIx(true), ...mintIx], [built.asset]),
  ];
  if (results.includes(false)) throw new BadgeScriptError("At least one case did not behave as expected.");
});
