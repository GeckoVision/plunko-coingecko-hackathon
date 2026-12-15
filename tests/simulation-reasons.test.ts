import { describe, expect, it } from "vitest";

import { simulationFailureReason } from "../server/services/trade-simulate";

const FALLBACK = "The transaction did not simulate cleanly. Nothing was sent.";
const run = (error: string | null, logs: string[] = []) => ({ ok: false, error, logs, unitsConsumed: null, feeLamports: null });

describe("simulationFailureReason", () => {
  it("says the wallet has no SOL when the fee payer does not exist (seen on mainnet, empty Seeker wallet)", () => {
    const reason = simulationFailureReason(run('"InvalidAccountForFee"'), FALLBACK, "Opening a position also holds about 0.057 SOL as rent, returned when you close.");
    expect(reason).toMatch(/no SOL yet/);
    expect(reason).toMatch(/0\.057 SOL as rent/);
    expect(reason).toMatch(/Nothing was sent\.$/);
  });

  it("says SOL is short when the System program reports insufficient lamports", () => {
    const logs = ["Program 11111111111111111111111111111111 invoke [2]", "Transfer: insufficient lamports 1000, need 57000000"];
    expect(simulationFailureReason(run('{"InstructionError":[3,{"Custom":1}]}', logs), FALLBACK)).toMatch(/enough SOL/);
  });

  it("says the coin going in is short when the Token program reports insufficient funds", () => {
    const logs = ["Program TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA invoke [2]", "Program log: Error: insufficient funds"];
    expect(simulationFailureReason(run('{"InstructionError":[4,{"Custom":1}]}', logs), FALLBACK)).toMatch(/coin going in/);
  });

  it("keeps the fallback for anything else", () => {
    expect(simulationFailureReason(run('{"InstructionError":[2,{"Custom":6004}]}', ["Program log: AnchorError"]), FALLBACK)).toBe(FALLBACK);
  });
});
