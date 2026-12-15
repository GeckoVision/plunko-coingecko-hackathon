import { readFileSync } from "node:fs";
import { Keypair } from "@solana/web3.js";
import { getAddressEncoder, getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  previewRelaySend,
  relayPreviewLines,
  relayPreviewShown,
  relayWalletNoteShown,
  sendPreviewFromWatched,
  vaultPreviewFromWatched,
  type SendPreviewDeps,
} from "../lib/wallet/relay-preview";
import { TOKEN_PROGRAM_ID } from "../lib/wallet/claim-guard";
import type { AccountState, WatchedAccount } from "../lib/wallet/trade-balances";
import type { PhoneSimulator } from "../lib/wallet/trade-phone";
import { vaultOwnerAccounts } from "../lib/wallet/vault-balances";
import { CATALOGS, copyFor } from "../shared/i18n/catalog";
import { LOCALES, type Locale } from "../shared/i18n/locale";
import { usdcAccountOf, type SendRequest } from "../shared/send";
import { USDC_MINT } from "../shared/trade";
import { STEADY_VAULT } from "../shared/vault";

const owner = Keypair.generate().publicKey.toBase58();
const kora = Keypair.generate().publicKey.toBase58();
const recipient = Keypair.generate().publicKey.toBase58();
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";
const en = { locale: "en" as Locale, copy: copyFor("en") };
const tr = (locale: Locale) => ({ locale, copy: copyFor(locale) });
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const addressBytes = getAddressEncoder();

/** An SPL token account as the node returns it: mint, owner, amount (u64 LE at 64). */
function tokenAccount(mint: string, holder: string, amount: bigint): AccountState {
  const data = new Uint8Array(165);
  data.set(addressBytes.encode(mint as never), 0);
  data.set(addressBytes.encode(holder as never), 32);
  new DataView(data.buffer).setBigUint64(64, amount, true);
  return { lamports: 2_039_280n, owner: TOKEN_PROGRAM_ID, data };
}

const wallet = (lamports: bigint): AccountState => ({ lamports, owner: "11111111111111111111111111111111", data: new Uint8Array() });

const deps = (simulate: PhoneSimulator): SendPreviewDeps => ({
  feePayer: kora,
  getLatestBlockhash: async () => ({ blockhash: BLOCKHASH, lastValidBlockHeight: 100n, slot: 1n }),
  simulate,
});

const request: SendRequest = { owner, recipient, atomic: 100_000n };

async function sendWatched(): Promise<WatchedAccount[]> {
  const [ownerUsdc, recipientUsdc] = await Promise.all([usdcAccountOf(owner), usdcAccountOf(recipient)]);
  return [
    // The saver with 0 SOL (the account doesn't exist), as on the Seeker report of 15 Dec.
    { address: owner, pre: null, post: null },
    { address: ownerUsdc, pre: tokenAccount(USDC_MINT, owner, 899_700n), post: tokenAccount(USDC_MINT, owner, 799_700n) },
    { address: recipientUsdc, pre: tokenAccount(USDC_MINT, recipient, 0n), post: tokenAccount(USDC_MINT, recipient, 100_000n) },
  ];
}

describe("a USDC send on the fee relay", () => {
  it("simulates the relay's bytes (Kora pays, the saver co-signs) and shows what moved", async () => {
    const seen: { wire: string; watch: string[] }[] = [];
    const watched = await sendWatched();
    const preview = await previewRelaySend(request, deps(async (wire, watch) => {
      seen.push({ wire, watch });
      return { ok: true, error: null, watched };
    }));
    expect(seen).toHaveLength(1);
    const message = getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(getBase64Encoder().encode(seen[0].wire)).messageBytes);
    expect(message.staticAccounts.slice(0, 2).map(String)).toEqual([kora, owner]);
    expect(message.header.numSignerAccounts).toBe(2);
    expect(seen[0].watch).toEqual([owner, await usdcAccountOf(owner), await usdcAccountOf(recipient)]);
    expect(relayPreviewLines(preview, en, "maria.skr").map((line) => line.text)).toEqual([
      "−0.10 USDC from your wallet",
      "+0.10 USDC to maria.skr",
      "Network fee: paid by Plunko (0 SOL from you)",
    ]);
  });

  it("takes the amounts from the simulation, not from the request", async () => {
    const watched = await sendWatched();
    const ownerUsdc = await usdcAccountOf(owner);
    const recipientUsdc = await usdcAccountOf(recipient);
    const edited = watched.map((entry) =>
      entry.address === ownerUsdc ? { ...entry, post: tokenAccount(USDC_MINT, owner, 699_700n) } : entry.address === recipientUsdc ? { ...entry, post: tokenAccount(USDC_MINT, recipient, 200_000n) } : entry,
    );
    const preview = sendPreviewFromWatched(edited, { owner, ownerUsdc, recipient, recipientUsdc });
    expect(relayPreviewLines(preview, en, "6xsT…rMiZ").map((line) => line.text)).toEqual([
      "−0.20 USDC from your wallet",
      "+0.20 USDC to 6xsT…rMiZ",
      "Network fee: paid by Plunko (0 SOL from you)",
    ]);
  });

  it("names the SOL that left the saver (a new account's rent), still with the fee paid by Plunko", async () => {
    const watched = await sendWatched();
    const preview = sendPreviewFromWatched(
      watched.map((entry) => (entry.address === owner ? { ...entry, pre: wallet(3_000_000n), post: wallet(960_720n) } : entry)),
      { owner, ownerUsdc: await usdcAccountOf(owner), recipient, recipientUsdc: await usdcAccountOf(recipient) },
    );
    expect(relayPreviewLines(preview, en, "maria.skr").at(-1)?.text).toBe("Network fee: paid by Plunko (0.00203928 SOL from you)");
  });

  it("speaks the screen's language", async () => {
    const watched = await sendWatched();
    const preview = sendPreviewFromWatched(watched, { owner, ownerUsdc: await usdcAccountOf(owner), recipient, recipientUsdc: await usdcAccountOf(recipient) });
    expect(relayPreviewLines(preview, tr("pt-BR"), "maria.skr").map((line) => line.text)).toEqual([
      "−0,10 USDC da sua conta",
      "+0,10 USDC para maria.skr",
      "Taxa da rede: paga pelo Plunko (0 SOL saem de você)",
    ]);
    expect(relayPreviewLines(preview, tr("es"), "maria.skr")[0].text).toBe("−0,10 USDC de tu cuenta");
  });
});

describe("nothing extra when the simulation fails or can't be read", () => {
  it("a failed simulation", async () => {
    const preview = await previewRelaySend(request, deps(async () => ({ ok: false, error: '{"InstructionError":[1,"Custom"]}', watched: null })));
    expect(preview).toBeNull();
    expect(relayPreviewLines(preview, en, "maria.skr")).toEqual([]);
  });

  it("a node that returned no account states", async () => {
    expect(await previewRelaySend(request, deps(async () => ({ ok: true, error: null, watched: null })))).toBeNull();
  });

  it("a simulator that throws, and a blockhash that can't be read", async () => {
    expect(await previewRelaySend(request, deps(async () => Promise.reject(new Error("network"))))).toBeNull();
    expect(await previewRelaySend(request, { ...deps(async () => ({ ok: true, error: null, watched: [] })), getLatestBlockhash: async () => Promise.reject(new Error("rpc")) })).toBeNull();
  });

  it("an account missing from the answer, or a token account that is someone else's", async () => {
    const watched = await sendWatched();
    const ownerUsdc = await usdcAccountOf(owner);
    const recipientUsdc = await usdcAccountOf(recipient);
    const accounts = { owner, ownerUsdc, recipient, recipientUsdc };
    expect(sendPreviewFromWatched(watched.slice(0, 2), accounts)).toBeNull();
    const foreign = watched.map((entry) => (entry.address === ownerUsdc ? { ...entry, post: tokenAccount(USDC_MINT, kora, 799_700n) } : entry));
    expect(sendPreviewFromWatched(foreign, accounts)).toBeNull();
    const notToken = watched.map((entry) => (entry.address === recipientUsdc ? { ...entry, post: wallet(1n) } : entry));
    expect(sendPreviewFromWatched(notToken, accounts)).toBeNull();
  });

  it("a transaction that moved none of the saver's tokens, or paid SOL in", () => {
    expect(relayPreviewLines({ usdcChange: 0n, solChange: 0n }, en)).toEqual([]);
    expect(relayPreviewLines({ usdcChange: -100_000n, solChange: 5_000n }, en)).toEqual([]);
    expect(relayPreviewLines(null, en)).toEqual([]);
  });

  it("no recipient line without a label to show", () => {
    expect(relayPreviewLines({ usdcChange: -100_000n, recipient: { address: recipient, usdcChange: 100_000n }, solChange: 0n }, en).map((line) => line.key)).toEqual(["usdc-out", "fee"]);
  });
});

describe("a vault step on the fee relay", () => {
  async function vaultWatched(usdc: [bigint, bigint], shares: [bigint | null, bigint]) {
    const accounts = await vaultOwnerAccounts(owner, STEADY_VAULT);
    const usdcAta = accounts.tokenAtas[STEADY_VAULT.tokenMint];
    const sharesAta = accounts.tokenAtas[STEADY_VAULT.sharesMint];
    const watched: WatchedAccount[] = [
      { address: owner, pre: null, post: null },
      { address: accounts.wsolAta, pre: null, post: null },
      ...Object.values(accounts.tokenAtas).map((ata) => ({ address: ata, pre: null, post: null }) as WatchedAccount),
    ].map((entry) =>
      entry.address === usdcAta
        ? { ...entry, pre: tokenAccount(STEADY_VAULT.tokenMint, owner, usdc[0]), post: tokenAccount(STEADY_VAULT.tokenMint, owner, usdc[1]) }
        : entry.address === sharesAta
          ? { ...entry, pre: shares[0] === null ? null : tokenAccount(STEADY_VAULT.sharesMint, owner, shares[0]), post: tokenAccount(STEADY_VAULT.sharesMint, owner, shares[1]) }
          : entry,
    );
    return { watched, accounts };
  }

  it("a deposit: USDC leaves, shares arrive (Kora paid the share account's rent), no SOL from the saver", async () => {
    const { watched, accounts } = await vaultWatched([899_700n, 799_700n], [null, 97_000n]);
    expect(relayPreviewLines(vaultPreviewFromWatched(watched, accounts, STEADY_VAULT), en).map((line) => line.text)).toEqual([
      "−0.10 USDC from your wallet",
      "Vault shares arrive in your wallet",
      "Network fee: paid by Plunko (0 SOL from you)",
    ]);
  });

  it("a withdraw: USDC arrives, shares leave", async () => {
    const { watched, accounts } = await vaultWatched([0n, 250_000n], [500_000n, 260_000n]);
    expect(relayPreviewLines(vaultPreviewFromWatched(watched, accounts, STEADY_VAULT), en).map((line) => line.text)).toEqual([
      "+0.25 USDC to your wallet",
      "Vault shares leave your wallet",
      "Network fee: paid by Plunko (0 SOL from you)",
    ]);
  });

  it("nothing when the answer is missing or unreadable", async () => {
    const { watched, accounts } = await vaultWatched([899_700n, 799_700n], [null, 97_000n]);
    expect(vaultPreviewFromWatched(null, accounts, STEADY_VAULT)).toBeNull();
    expect(vaultPreviewFromWatched(watched.slice(1), accounts, STEADY_VAULT)).toBeNull();
  });
});

describe("only on the relay path", () => {
  it("the block shows for the sign-in wallet, and for a wallet app on the phone; the wallet line only for a wallet app", () => {
    expect(relayPreviewShown("plunko", "android")).toBe(true);
    expect(relayPreviewShown("plunko", "web")).toBe(true);
    expect(relayPreviewShown("wallet-app", "android")).toBe(true);
    expect(relayPreviewShown("wallet-app", "web")).toBe(false);
    expect(relayPreviewShown(null, "android")).toBe(false);
    expect(relayWalletNoteShown("wallet-app")).toBe(true);
    expect(relayWalletNoteShown("plunko")).toBe(false);
  });

  it("the send screen shows it only on the relay route, for a USDC review", () => {
    const send = read("app/money/send.tsx");
    expect(send).toMatch(/feeRoute\(\{ source: wallet\.source, relay: relay\.data \}\) === "relay"/);
    expect(send).toMatch(/\{onRelay \? \(\s*<RelayPreviewBlock/);
    expect(send.match(/<RelayPreviewBlock/g)).toHaveLength(1);
    expect(send).toContain("walletNote={relayWalletNoteShown(wallet.source)}");
  });

  it("the vault review shows it only when Kora pays (relayPaid)", () => {
    const vault = read("components/kobby/vault-review.tsx");
    expect(vault).toMatch(/prepared\.relayPaid === true && relayPreviewShown\(wallet\.source, Platform\.OS\) \? \(\s*<RelayPreviewBlock/);
    expect(vault).toContain("walletNote={relayWalletNoteShown(wallet.source)}");
    expect(read("lib/wallet/use-trade-review.ts")).toMatch(/kora && guard\.ok && run\?\.ok && vault/);
  });

  it("the block renders the wallet line only when asked, and nothing at all without lines", () => {
    const block = read("components/kobby/relay-preview.tsx");
    expect(block).toContain("if (lines.length === 0) return null;");
    expect(block).toMatch(/\{walletNote \? <Text[^>]*>\{words\.walletNote\}<\/Text> : null\}/);
  });

  it("the send path itself is unchanged: one fee relay flag, the same check", () => {
    const send = read("app/money/send.tsx");
    expect(send.match(/feeRelay: true/g)).toHaveLength(1);
    expect(send).toContain("check: async (compiled) => checkSendMessage(review as SendRequest, compiled.groups),");
  });
});

describe("the copy, in three languages", () => {
  it("English says exactly what was asked", () => {
    const words = CATALOGS.en.review.relayPreview;
    expect(words.title).toBe("Checked on this phone");
    expect(words.walletNote).toBe(
      "Your wallet may say it couldn't preview this payment, because Plunko pays the network fee. The numbers above are checked on this phone.",
    );
  });

  it("every language has every line, translated, with no 'simulate' for savers", () => {
    const keys = Object.keys(CATALOGS.en.review.relayPreview).sort();
    for (const locale of LOCALES) {
      const words = CATALOGS[locale].review.relayPreview;
      expect(Object.keys(words).sort(), locale).toEqual(keys);
      const all = [words.title, words.usdcOut("0.10"), words.usdcIn("0.10"), words.usdcTo("0.10", "maria.skr"), words.sharesIn, words.sharesOut, words.feePaid("0"), words.walletNote].join("\n");
      expect(all, locale).not.toMatch(/simul/i);
      expect(all, locale).toContain("Plunko");
      if (locale !== "en") expect(words.walletNote, locale).not.toBe(CATALOGS.en.review.relayPreview.walletNote);
    }
  });
});
