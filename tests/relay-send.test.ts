import { Keypair } from "@solana/web3.js";
import {
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  decompileTransactionMessage,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Instruction,
  type SignatureBytes,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import { guardView, LIGHTHOUSE_PROGRAM_ID, RELAY_CHANGED, RELAY_OFF, relaySendWithTables, sponsorShareRent, type RelaySendDeps } from "../lib/wallet/relay-send";
import { ownerAta } from "../lib/wallet/trade-guard";
import type { SerializedInstruction } from "../shared/portfolio";
import { ASSOCIATED_TOKEN_PROGRAM, VAULT_SHARE_MINTS } from "../shared/relay-rent";
import { buildSendInstructions, checkSendMessage, type SendRequest } from "../shared/send";
import { buildSolSendInstructions, checkSolSendMessage, type SolSendRequest } from "../shared/send-sol";

const owner = Keypair.generate().publicKey.toBase58();
const kora = Keypair.generate().publicKey.toBase58();
const recipient = Keypair.generate().publicKey.toBase58();
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";
const SHARES = VAULT_SHARE_MINTS[0];
const b64 = getBase64Encoder();
const toB64 = getBase64Decoder();

function setSignature(wire: string, who: string, fill: number): string {
  const tx = getTransactionDecoder().decode(b64.encode(wire));
  const signatures = { ...tx.signatures, [who]: new Uint8Array(64).fill(fill) as SignatureBytes };
  return toB64.decode(getTransactionEncoder().encode({ ...tx, signatures }));
}

/** Kora's reply rebuilt from what it was given, with `edit` applied to the instructions first. */
function koraReply(wire: string, edit: (instructions: Instruction[]) => Instruction[]): string {
  const tx = getTransactionDecoder().decode(b64.encode(wire));
  const decompiled = decompileTransactionMessage(getCompiledTransactionMessageDecoder().decode(tx.messageBytes));
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => appendTransactionMessageInstructions(edit([...(decompiled.instructions as readonly Instruction[])]), m),
    (m) => setTransactionMessageFeePayerSigner(createNoopSigner(address(kora)), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash(BLOCKHASH), lastValidBlockHeight: 100n }, m),
  );
  return setSignature(toB64.decode(getTransactionEncoder().encode(compileTransaction(message))), kora, 7);
}

const lighthouse: Instruction = { programAddress: address(LIGHTHOUSE_PROGRAM_ID), accounts: [{ address: address(kora), role: 0 }], data: new Uint8Array([1, 2, 3]) };

function deps(overrides: Partial<RelaySendDeps> = {}): RelaySendDeps & { sent: string[]; asked: string[] } {
  const sent: string[] = [];
  const asked: string[] = [];
  return {
    sent,
    asked,
    owner,
    relayFeePayer: async () => kora,
    getLatestBlockhash: async () => ({ blockhash: BLOCKHASH, lastValidBlockHeight: 100n }),
    fetchTables: async () => ({}),
    relaySign: async (wire) => {
      asked.push(wire);
      return koraReply(wire, (instructions) => [...instructions, lighthouse]);
    },
    signAsOwner: async (wire) => setSignature(wire, owner, 9),
    sendWire: async (wire) => {
      sent.push(wire);
    },
    ...overrides,
  };
}

const request: SendRequest = { owner, recipient, atomic: 1_000_000n };

async function sendGroups() {
  return [{ instructions: await buildSendInstructions(request), addressLookupTableAddresses: [] }];
}

const sendCheck = { check: async (compiled: { groups: SerializedInstruction[][] }) => checkSendMessage(request, compiled.groups) };

describe("Sending from the sign-in wallet through Plunko's Kora", () => {
  it("compiles with Kora paying, passes the send guard, accepts Kora's Lighthouse assertion, signs as the saver and sends", async () => {
    const d = deps();
    const [sent] = await relaySendWithTables(await sendGroups(), d, sendCheck);
    expect(d.sent).toHaveLength(1);
    const landed = getTransactionDecoder().decode(b64.encode(d.sent[0]));
    const message = getCompiledTransactionMessageDecoder().decode(landed.messageBytes);
    expect(message.staticAccounts.slice(0, 2).map(String)).toEqual([kora, owner]);
    expect(landed.signatures[address(owner)]).toBeTruthy();
    expect(sent.expected.numSigners).toBe(2);
    expect(sent.expected.instructions.at(-1)?.programId).toBe(LIGHTHOUSE_PROGRAM_ID);
  });

  it("refuses when Kora's reply changes an instruction, and never asks the saver to sign", async () => {
    let signed = false;
    const d = deps({
      relaySign: async (wire) =>
        koraReply(wire, (instructions) =>
          instructions.map((instruction, index) => (index === 1 ? { ...instruction, data: new Uint8Array([12, 0, 0, 0, 0, 0, 0, 0, 1, 6]) } : instruction)),
        ),
      signAsOwner: async (wire) => {
        signed = true;
        return wire;
      },
    });
    await expect(relaySendWithTables(await sendGroups(), d, sendCheck)).rejects.toThrow(RELAY_CHANGED);
    expect(signed).toBe(false);
    expect(d.sent).toHaveLength(0);
  });

  it("refuses an appended instruction that isn't Lighthouse", async () => {
    const memo: Instruction = { programAddress: address("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"), data: new Uint8Array([1]) };
    const d = deps({ relaySign: async (wire) => koraReply(wire, (instructions) => [...instructions, memo]) });
    await expect(relaySendWithTables(await sendGroups(), d, sendCheck)).rejects.toThrow(RELAY_CHANGED);
  });

  it("refuses when CDP's signed copy is a different message", async () => {
    const d = deps({ signAsOwner: async (wire) => setSignature(koraReply(wire, (instructions) => instructions.slice(0, 1)), owner, 9) });
    await expect(relaySendWithTables(await sendGroups(), d, sendCheck)).rejects.toThrow(RELAY_CHANGED);
  });

  it("says plainly when the relay is off, before building anything", async () => {
    const d = deps({ relayFeePayer: async () => null });
    await expect(relaySendWithTables(await sendGroups(), d, sendCheck)).rejects.toThrow(RELAY_OFF);
    expect(d.asked).toHaveLength(0);
  });
});

describe("Kora pays the share account's rent on a deposit only", () => {
  async function shareCreate(): Promise<SerializedInstruction> {
    return {
      programId: ASSOCIATED_TOKEN_PROGRAM,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: true },
        { pubkey: await ownerAta(owner, SHARES), isSigner: false, isWritable: true },
        { pubkey: owner, isSigner: false, isWritable: false },
        { pubkey: SHARES, isSigner: false, isWritable: false },
        { pubkey: "11111111111111111111111111111111", isSigner: false, isWritable: false },
        { pubkey: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", isSigner: false, isWritable: false },
      ],
      data: "AQ==",
    };
  }

  it("moves only the share-account create's payer to Kora when given the deposit's share mint", async () => {
    const groups = [{ instructions: [await shareCreate()], addressLookupTableAddresses: [] }];
    expect(sponsorShareRent(groups, owner, kora, SHARES)[0].instructions[0].keys[0].pubkey).toBe(kora);
    expect(sponsorShareRent(groups, owner, kora, undefined)[0].instructions[0].keys[0].pubkey).toBe(owner);
  });

  it("does not move the payer of a USDC account (a send's recipient account stays the saver's)", async () => {
    const groups = await sendGroups();
    expect(sponsorShareRent(groups, owner, kora, SHARES)).toEqual(groups);
  });

  it("shows the guard the saver in Kora's one slot, and refuses Kora anywhere else", async () => {
    const sponsored = sponsorShareRent([{ instructions: [await shareCreate()], addressLookupTableAddresses: [] }], owner, kora, SHARES)[0].instructions;
    expect(guardView([sponsored], owner, kora, SHARES)[0][0].keys[0].pubkey).toBe(owner);
    const sneaky = { ...sponsored[0], keys: sponsored[0].keys.map((key, index) => (index === 1 ? { ...key, pubkey: kora } : key)) };
    expect(() => guardView([[sneaky]], owner, kora, SHARES)).toThrow(RELAY_CHANGED);
    expect(() => sponsorShareRent([{ instructions: [sneaky], addressLookupTableAddresses: [] }], owner, kora, SHARES)).toThrow(RELAY_CHANGED);
  });
});

describe("Sending SOL from the sign-in wallet through Plunko's Kora", () => {
  const sol: SolSendRequest = { owner, recipient, lamports: 5_000_000n };
  const solCheck = { check: async (compiled: { groups: SerializedInstruction[][] }) => checkSolSendMessage(sol, compiled.groups) };

  it("sends one System transfer from the saver, Kora in the fee slot only, and stays far under the size limit", async () => {
    const d = deps();
    await relaySendWithTables([{ instructions: buildSolSendInstructions(sol), addressLookupTableAddresses: [] }], d, solCheck);
    const wire = b64.encode(d.sent[0]);
    const message = getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(wire).messageBytes);
    expect(message.staticAccounts.slice(0, 2).map(String)).toEqual([kora, owner]);
    expect(wire.length).toBeLessThan(600); // 352 bytes here with a stand-in Lighthouse assertion; the limit is 1,232
  });

  it("refuses a SOL send that names Kora anywhere but the fee slot, before the guard runs", async () => {
    const d = deps();
    const fromKora = buildSolSendInstructions({ ...sol, owner: kora });
    await expect(relaySendWithTables([{ instructions: fromKora, addressLookupTableAddresses: [] }], d, solCheck)).rejects.toThrow(RELAY_CHANGED);
    expect(d.asked).toHaveLength(0);
  });
});
