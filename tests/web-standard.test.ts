import { describe, expect, it } from "vitest";
import { getAddressDecoder } from "@solana/kit";

import { buildSignInPayload, checkSignIn, makeNonce } from "../lib/wallet/siws";
import { isUsableWallet, openInWalletLinks, sendingSigner, signInWithWallet } from "../lib/wallet/web-standard";
import { ed25519 } from "@noble/curves/ed25519";

const secret = ed25519.utils.randomPrivateKey();
const publicKey = ed25519.getPublicKey(secret);
const ADDRESS = getAddressDecoder().decode(publicKey) as string;
const account = { address: ADDRESS, publicKey, chains: ["solana:mainnet"] as const, features: [] as const };

function fakeWallet(features: Record<string, unknown>, chains = ["solana:mainnet"]) {
  return { version: "1.0.0", name: "Fake", icon: "data:image/svg+xml;base64,", chains, accounts: [], features } as never;
}

describe("web wallet (Wallet Standard)", () => {
  it("only offers wallets that connect, are on mainnet and can sign and send", () => {
    const send = { "solana:signAndSendTransaction": {} };
    expect(isUsableWallet(fakeWallet({ "standard:connect": {}, ...send }))).toBe(true);
    expect(isUsableWallet(fakeWallet({ "standard:connect": {} }))).toBe(false);
    expect(isUsableWallet(fakeWallet({ "standard:connect": {}, ...send }, ["solana:devnet"]))).toBe(false);
  });

  it("signs in with signMessage when the wallet has no solana:signIn, and the result passes checkSignIn", async () => {
    const wallet = fakeWallet({
      "standard:connect": { connect: async () => ({ accounts: [account] }) },
      "solana:signMessage": {
        signMessage: async ({ message }: { message: Uint8Array }) => [{ signedMessage: message, signature: ed25519.sign(message, secret) }],
      },
      "solana:signAndSendTransaction": {},
    });
    const payload = { ...buildSignInPayload(makeNonce("abcdef0123456789"), new Date()), domain: "kobby.example" };
    const signed = await signInWithWallet(wallet, payload);
    expect(signed.address).toBe(ADDRESS);
    expect(() => checkSignIn({ address: signed.address, payload, signedMessage: signed.signedMessage, signature: signed.signature })).not.toThrow();
  });

  it("the sending signer hands each exact transaction to the wallet and returns its signatures", async () => {
    const seen: Uint8Array[] = [];
    const wallet = fakeWallet({
      "standard:connect": {},
      "solana:signAndSendTransaction": {
        signAndSendTransaction: async ({ transaction, chain }: { transaction: Uint8Array; chain: string }) => {
          expect(chain).toBe("solana:mainnet");
          seen.push(transaction);
          return [{ signature: new Uint8Array(64).fill(7) }];
        },
      },
    });
    const signer = sendingSigner(wallet, account as never);
    expect(signer.address).toBe(ADDRESS);
    const transaction = { messageBytes: new Uint8Array([1, 2, 3]), signatures: { [ADDRESS]: null } } as never;
    const signatures = await signer.signAndSendTransactions([transaction]);
    expect(signatures).toHaveLength(1);
    expect(seen).toHaveLength(1);
  });

  it("builds open-in-wallet links for a phone browser with no wallet", () => {
    const links = openInWalletLinks("https://plunkoai.vercel.app");
    expect(links.map((link) => link.name)).toEqual(["Phantom", "Solflare"]);
    expect(links[0]?.url).toBe("https://phantom.app/ul/browse/https%3A%2F%2Fplunkoai.vercel.app?ref=https%3A%2F%2Fplunkoai.vercel.app");
  });
});
