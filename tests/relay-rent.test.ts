import { Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";

import { ownerAta } from "../lib/wallet/trade-guard";
import { RENT_ALREADY, RENT_REFUSED, relaySign, type RelayDeps } from "../server/services/relay";
import { ASSOCIATED_TOKEN_PROGRAM, VAULT_SHARE_MINTS } from "../shared/relay-rent";
import { USDC_MINT } from "../shared/trade";

const kora = Keypair.generate();
const saver = Keypair.generate().publicKey;
const env = { KORA_RPC_URL: "https://kora.example", KORA_API_KEY: "k", CDP_API_KEY_ID: "id", CDP_API_KEY_SECRET: "s" };
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";
const SYSTEM = new PublicKey("11111111111111111111111111111111");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const SHARES = VAULT_SHARE_MINTS[0];

async function createAccount(payer: PublicKey, mint: string, data = 1): Promise<TransactionInstruction> {
  return new TransactionInstruction({
    programId: new PublicKey(ASSOCIATED_TOKEN_PROGRAM),
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: new PublicKey(await ownerAta(saver.toBase58(), mint)), isSigner: false, isWritable: true },
      { pubkey: saver, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(mint), isSigner: false, isWritable: false },
      { pubkey: SYSTEM, isSigner: false, isWritable: false },
      { pubkey: TOKEN, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([data]),
  });
}

/** A deposit-shaped transaction: the share-account create (payer as given) and a saver-signed step. */
function wire(...instructions: TransactionInstruction[]): string {
  const saverStep = new TransactionInstruction({
    programId: new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
    keys: [{ pubkey: saver, isSigner: true, isWritable: false }],
    data: Buffer.from("deposit"),
  });
  const tx = new Transaction({ feePayer: kora.publicKey, recentBlockhash: BLOCKHASH }).add(...instructions, saverStep);
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}

function ledger() {
  const paid = new Set<string>();
  const log: string[] = [];
  return {
    paid,
    log,
    reserve: async (who: string) => {
      log.push(`reserve:${who}`);
      if (paid.has(who)) return false;
      paid.add(who);
      return true;
    },
    release: async (who: string) => {
      log.push(`release:${who}`);
      paid.delete(who);
    },
    refresh: async (who: string) => {
      log.push(`refresh:${who}`);
      paid.add(who);
    },
  };
}

function deps(overrides: Partial<RelayDeps> = {}): RelayDeps {
  return {
    env,
    validateAccessToken: async () => ({ solanaAccounts: [saver.toBase58()] }),
    kora: async (method, params) => {
      if (method === "getPayerSigner") return { signer_address: kora.publicKey.toBase58() };
      const tx = Transaction.from(Buffer.from(String(params.transaction), "base64"));
      tx.partialSign(kora);
      return { signed_transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
    },
    ...overrides,
  };
}

const ask = (transaction: string) => ({ transaction, accessToken: "good-token-for-the-saver" });

describe("Kora pays a saver's first vault share account, once (founder, 11 Dec 2026)", () => {
  it("signs the first one and records it for this saver", async () => {
    const rent = ledger();
    await relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent }));
    expect(rent.paid.has(saver.toBase58())).toBe(true);
  });

  it("refuses a second one for the same saver", async () => {
    const rent = ledger();
    const d = deps({ rentLedger: rent });
    await relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), d);
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), d)).rejects.toThrow(RENT_ALREADY);
  });

  it("refuses to open any account that isn't a vault share account (a USDC account, a plain Create)", async () => {
    const rent = ledger();
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, USDC_MINT))), deps({ rentLedger: rent }))).rejects.toThrow(RENT_REFUSED);
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, SHARES, 0))), deps({ rentLedger: rent }))).rejects.toThrow(RENT_REFUSED);
    expect(rent.paid.size).toBe(0);
  });

  it("refuses two share accounts in one transaction", async () => {
    const both = wire(await createAccount(kora.publicKey, SHARES), await createAccount(kora.publicKey, VAULT_SHARE_MINTS[1]));
    await expect(relaySign(ask(both), deps({ rentLedger: ledger() }))).rejects.toThrow(RENT_REFUSED);
  });

  it("pays no rent at all without the ledger (fail closed), and fees alone still go through", async () => {
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps())).rejects.toThrow(RENT_REFUSED);
    // The saver pays their own share account: nothing Kora funds, so no ledger is needed.
    await expect(relaySign(ask(wire(await createAccount(saver, SHARES))), deps())).resolves.toMatchObject({ feePayer: kora.publicKey.toBase58() });
  });

  it("gives the reservation back when Kora does not sign", async () => {
    const rent = ledger();
    const refusing = deps({
      rentLedger: rent,
      kora: async (method) => {
        if (method === "getPayerSigner") return { signer_address: kora.publicKey.toBase58() };
        throw new Error("Kora refused");
      },
    });
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), refusing)).rejects.toThrow();
    expect(rent.log).toEqual([`reserve:${saver.toBase58()}`, `release:${saver.toBase58()}`]);
    expect(rent.paid.size).toBe(0);
  });
});

describe("a rent record whose transaction never landed (founder, mainnet, 12 Dec 2026)", () => {
  /** Kora that counts its signatures, so a test can say Kora was never asked. */
  function counting(refuse = false) {
    let signs = 0;
    const base = deps();
    return {
      signs: () => signs,
      kora: async (method: string, params: Record<string, unknown>) => {
        if (method === "signTransaction") {
          signs += 1;
          if (refuse) throw new Error("Kora refused");
        }
        return base.kora(method, params);
      },
    };
  }

  /** A ledger that already holds this saver: Kora signed once, the transaction never landed. */
  function heldLedger() {
    const rent = ledger();
    rent.paid.add(saver.toBase58());
    return rent;
  }

  it("asks the chain about the saver's share account, and when it never existed re-records and signs", async () => {
    const rent = heldLedger();
    const asked: string[] = [];
    const k = counting();
    await relaySign(
      ask(wire(await createAccount(kora.publicKey, SHARES))),
      deps({ rentLedger: rent, kora: k.kora, accountEverExisted: async (address) => (asked.push(address), false) }),
    );
    expect(asked).toEqual([await ownerAta(saver.toBase58(), SHARES)]);
    expect(rent.log).toEqual([`reserve:${saver.toBase58()}`, `refresh:${saver.toBase58()}`]);
    expect(rent.paid.has(saver.toBase58())).toBe(true);
    expect(k.signs()).toBe(1);
  });

  it("keeps refusing when the share account has any history (opened, maybe closed to reclaim the rent)", async () => {
    const rent = heldLedger();
    const k = counting();
    await expect(
      relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent, kora: k.kora, accountEverExisted: async () => true })),
    ).rejects.toThrow(RENT_ALREADY);
    expect(k.signs()).toBe(0);
    expect(rent.log).toEqual([`reserve:${saver.toBase58()}`]);
  });

  it("keeps refusing when the chain lookup fails (fail closed)", async () => {
    const rent = heldLedger();
    const k = counting();
    const failing = async (): Promise<boolean> => {
      throw new Error("rpc down");
    };
    await expect(
      relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent, kora: k.kora, accountEverExisted: failing })),
    ).rejects.toThrow(RENT_ALREADY);
    expect(k.signs()).toBe(0);
  });

  it("keeps refusing without a chain lookup at all", async () => {
    const k = counting();
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: heldLedger(), kora: k.kora }))).rejects.toThrow(
      RENT_ALREADY,
    );
    expect(k.signs()).toBe(0);
  });

  it("does not ask the chain the first time", async () => {
    const rent = ledger();
    let asked = 0;
    await relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent, accountEverExisted: async () => (asked++, false) }));
    expect(asked).toBe(0);
    expect(rent.log).toEqual([`reserve:${saver.toBase58()}`]);
  });

  it("still gives the record back when Kora refuses after a refresh", async () => {
    const rent = heldLedger();
    const k = counting(true);
    await expect(
      relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent, kora: k.kora, accountEverExisted: async () => false })),
    ).rejects.toThrow();
    expect(rent.log).toEqual([`reserve:${saver.toBase58()}`, `refresh:${saver.toBase58()}`, `release:${saver.toBase58()}`]);
    expect(rent.paid.size).toBe(0);
  });
});

describe("a repeat deposit: the share account already exists (audit, 12 Dec 2026)", () => {
  // Kamino's builder always adds the share-account CreateIdempotent. When the account exists it
  // creates nothing and Kora pays no rent, so it is not a sponsorship: no ledger, no rent budget.
  it("signs a repeat deposit with no ledger touch when the chain says the account exists", async () => {
    const rent = ledger();
    rent.paid.add(saver.toBase58());
    const asked: string[] = [];
    await expect(
      relaySign(
        ask(wire(await createAccount(kora.publicKey, SHARES))),
        deps({ rentLedger: rent, accountExists: async (address) => (asked.push(address), true), accountEverExisted: async () => true }),
      ),
    ).resolves.toMatchObject({ feePayer: kora.publicKey.toBase58() });
    expect(asked).toEqual([await ownerAta(saver.toBase58(), SHARES)]);
    expect(rent.log).toEqual([]);
  });

  it("still sponsors the first deposit once (the account is missing)", async () => {
    const rent = ledger();
    await relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent, accountExists: async () => false }));
    expect(rent.log).toEqual([`reserve:${saver.toBase58()}`]);
    await expect(
      relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: rent, accountExists: async () => false, accountEverExisted: async () => true })),
    ).rejects.toThrow(RENT_ALREADY);
  });

  it("falls back to the sponsorship rules when the lookup fails or is absent (fail closed)", async () => {
    const held = () => {
      const rent = ledger();
      rent.paid.add(saver.toBase58());
      return rent;
    };
    const failing = async (): Promise<boolean> => {
      throw new Error("rpc down");
    };
    await expect(
      relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: held(), accountExists: failing, accountEverExisted: async () => true })),
    ).rejects.toThrow(RENT_ALREADY);
    await expect(relaySign(ask(wire(await createAccount(kora.publicKey, SHARES))), deps({ rentLedger: held(), accountEverExisted: async () => true }))).rejects.toThrow(
      RENT_ALREADY,
    );
  });

  it("does not exempt a create that an earlier instruction could close first (close, then Kora re-creates)", async () => {
    const rent = ledger();
    rent.paid.add(saver.toBase58());
    const shareAta = new PublicKey(await ownerAta(saver.toBase58(), SHARES));
    const close = new TransactionInstruction({
      programId: TOKEN,
      keys: [
        { pubkey: shareAta, isSigner: false, isWritable: true },
        { pubkey: saver, isSigner: false, isWritable: true },
        { pubkey: saver, isSigner: true, isWritable: false },
      ],
      data: Buffer.from([9]),
    });
    await expect(
      relaySign(
        ask(wire(close, await createAccount(kora.publicKey, SHARES))),
        deps({ rentLedger: rent, accountExists: async () => true, accountEverExisted: async () => true }),
      ),
    ).rejects.toThrow(RENT_ALREADY);
  });
});
