// Shared by the two badge scripts: arguments, the keypair file, and the cluster guard.
// A keypair file is read, never printed; only public addresses and signatures are logged.
import { readFileSync } from "node:fs";

import { Connection, Keypair } from "@solana/web3.js";

import { GENESIS_HASH } from "../server/services/badges";
import type { BadgeCluster } from "../shared/onchain-badges";

export type BadgeScriptArgs = {
  cluster: BadgeCluster;
  keypairPath: string;
  rpcUrl: string;
  broadcast: boolean;
  flags: Set<string>;
  values: Map<string, string>;
};

const PUBLIC_RPC: Record<BadgeCluster, string> = {
  devnet: "https://api.devnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
};

export class BadgeScriptError extends Error {}

/**
 * --cluster devnet|mainnet (default devnet) · --keypair <path> · --rpc <url> · --broadcast.
 * Mainnet is refused unless --mainnet is also passed: one flag to choose it, one to mean it.
 */
export function parseBadgeArgs(argv: string[], valueNames: string[] = []): BadgeScriptArgs {
  const takesValue = new Set(["cluster", "keypair", "rpc", ...valueNames]);
  const flags = new Set<string>();
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) throw new BadgeScriptError(`Unexpected argument: ${arg}`);
    const name = arg.slice(2);
    if (takesValue.has(name)) {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new BadgeScriptError(`--${name} needs a value.`);
      values.set(name, value);
      index += 1;
    } else {
      flags.add(name);
    }
  }
  const clusterText = values.get("cluster") ?? "devnet";
  if (clusterText !== "devnet" && clusterText !== "mainnet") throw new BadgeScriptError(`--cluster must be devnet or mainnet, not "${clusterText}".`);
  if (clusterText === "mainnet" && !flags.has("mainnet")) {
    throw new BadgeScriptError("Refusing mainnet: pass --mainnet as well as --cluster mainnet. The founder runs anything on mainnet.");
  }
  if (clusterText === "devnet" && flags.has("mainnet")) throw new BadgeScriptError("--mainnet was passed with --cluster devnet. Choose one.");
  const keypairPath = values.get("keypair");
  if (!keypairPath) throw new BadgeScriptError("--keypair <path> is required.");
  return { cluster: clusterText, keypairPath, rpcUrl: values.get("rpc") ?? PUBLIC_RPC[clusterText], broadcast: flags.has("broadcast"), flags, values };
}

/** The 64-byte secret key from a solana-keygen JSON file. */
export function readKeypairBytes(path: string): Uint8Array {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new BadgeScriptError(`Can't read a keypair at ${path}.`);
  }
  if (!Array.isArray(parsed) || parsed.length !== 64 || !parsed.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    throw new BadgeScriptError(`${path} is not a solana-keygen keypair file.`);
  }
  return Uint8Array.from(parsed as number[]);
}

export function readKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(readKeypairBytes(path));
}

/** The node must be on the cluster that was asked for, whatever its URL says. */
export async function connectChecked(args: BadgeScriptArgs): Promise<Connection> {
  const connection = new Connection(args.rpcUrl, "confirmed");
  const genesis = await connection.getGenesisHash();
  if (genesis !== GENESIS_HASH[args.cluster]) throw new BadgeScriptError(`The RPC node is not on ${args.cluster}. Nothing was built.`);
  return connection;
}

export async function runBadgeScript(main: () => Promise<void>): Promise<void> {
  try {
    await main();
  } catch (error) {
    // Only the message: a stack or an SDK object could carry more than the operator should paste.
    console.error(error instanceof BadgeScriptError ? `Refused: ${error.message}` : `Failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
