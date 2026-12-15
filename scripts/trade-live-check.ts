/**
 * Prepare-and-simulate check of swap, open and close against mainnet. Nothing is signed or
 * sent: the server code only builds unsigned instructions and simulates them.
 *
 *   pnpm tsx scripts/trade-live-check.ts <owner> [closeOwner closePosition]
 *   (owner must hold USDC and SOL; closeOwner must own closePosition in the pool)
 *   ONLY=swap,jito,open,close (default swap,open,close)
 *
 * Uses SOLANA_RPC_URL when set (never printed), else the public mainnet RPC.
 */
import { preparePositionClose, preparePositionOpen } from "../server/services/liquidity";
import { prepareSwap } from "../server/services/swap";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  DLMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "../lib/wallet/claim-guard";
import { DLMM_DISCRIMINATORS, JUPITER_PROGRAM_ID } from "../lib/wallet/trade-guard";
import type { SerializedInstruction } from "../shared/portfolio";
import type { TradePreparation } from "../shared/trade";

const POOL = "BGm1tav58oGcsQJehL9WXBFXF7D27vZsKefj4xJKD5Y";
const short = (value: string | null) => (value ? `${value.slice(0, 4)}…${value.slice(-4)}` : "-");
const DLMM = DLMM_PROGRAM_ID;
const PROGRAMS: Record<string, string> = {
  [DLMM]: "dlmm",
  [JUPITER_PROGRAM_ID]: "jupiter",
  [COMPUTE_BUDGET_PROGRAM_ID]: "compute",
  [SYSTEM_PROGRAM_ID]: "system",
  [TOKEN_PROGRAM_ID]: "token",
  [ASSOCIATED_TOKEN_PROGRAM_ID]: "ata",
};

/** Program and, for DLMM, the instruction name, so the instruction set can be read off. */
function describe(instruction: SerializedInstruction, owner: string | null): string {
  const program = PROGRAMS[instruction.programId] ?? short(instruction.programId);
  if (instruction.programId !== DLMM) return program;
  const data = Buffer.from(instruction.data, "base64");
  const name = Object.entries(DLMM_DISCRIMINATORS).find(([, disc]) => disc.every((byte, index) => data[index] === byte))?.[0] ?? "unknown";
  if (name === "closePositionIfEmpty") return `dlmm.${name}(rent_receiver=${instruction.keys[2]?.pubkey === owner ? "owner" : "OTHER"})`;
  return `dlmm.${name}`;
}

function report(label: string, result: TradePreparation) {
  console.log(`\n== ${label}: ${result.ok ? "OK" : "REFUSED"}${result.reason ? ` — ${result.reason}` : ""}`);
  console.log(`   owner ${short(result.owner)} value $${result.valueUsd?.toFixed(2) ?? "?"} cap $${result.capUsd}`);
  for (const [index, group] of result.groups.entries()) {
    const sim = group.simulation;
    console.log(
      `   group ${index}: ${group.instructions.length} ix, ${group.sizeBytes ?? "?"} bytes, ALTs ${group.addressLookupTableAddresses.length}, sim ${sim?.ok ? "ok" : "FAILED"} CU ${sim?.unitsConsumed ?? "?"} fee ${sim?.feeLamports ?? "?"}${sim?.error ? ` err ${sim.error}` : ""}`,
    );
    console.log(`      ${group.instructions.map((instruction) => describe(instruction, result.owner)).join(", ")}`);
    if (!sim?.ok) for (const line of sim?.logs.slice(-8) ?? []) console.log(`      ${line}`);
  }
  if (result.action === "swap" && result.quote) {
    const q = result.quote;
    console.log(
      `   in ${q.inAmount} out ${q.outAmount} min ${q.otherAmountThreshold} impact ${q.priceImpactPct} via ${q.routeLabels.join(" > ")}`,
    );
  }
  if (result.action === "open") {
    console.log(
      `   position ${short(result.position)} (${result.positionKind}) active ${result.activeBinId} range ${JSON.stringify(result.range)} x ${result.amountX} y ${result.amountY}`,
    );
    console.log(`   rent ${JSON.stringify(result.rent)}`);
  }
  if (result.action === "close") console.log(`   position ${short(result.position)} rent ${JSON.stringify(result.rent)}`);
}

async function main() {
  const [owner, closeOwner, closePosition] = process.argv.slice(2);
  if (!owner) throw new Error("usage: trade-live-check.ts <owner> [closeOwner closePosition]");
  const only = process.env.ONLY ?? "swap,open,close";
  if (only.includes("swap")) report("swap $1 USDC->SOL", await prepareSwap({ owner, from: "USDC", to: "SOL", amountUi: 1 }));
  if (only.includes("jito")) report("swap $1 USDC->JitoSOL", await prepareSwap({ owner, from: "USDC", to: "JitoSOL", amountUi: 1 }));
  if (only.includes("solusdc")) report("swap 0.02 SOL->USDC", await prepareSwap({ owner, from: "SOL", to: "USDC", amountUi: 0.02 }));
  if (only.includes("open")) {
    report(
      "open $20 BidAsk usdcOnly",
      await preparePositionOpen({ owner, pool: POOL, shape: "BidAsk", side: "usdcOnly", amountUsd: 20, width: 69 }),
    );
  }
  if (only.includes("both")) {
    report(
      "open $20 Spot both",
      await preparePositionOpen({ owner, pool: POOL, shape: "Spot", side: "both", amountUsd: 20, width: 21 }),
    );
  }
  if (only.includes("close") && closeOwner && closePosition) {
    report("close", await preparePositionClose({ owner: closeOwner, pool: POOL, position: closePosition }));
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("live check crashed:", message.replace(/https?:\/\/\S+/g, "[url]"));
  process.exit(1);
});
