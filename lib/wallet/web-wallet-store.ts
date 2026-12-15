import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { useSyncExternalStore } from "react";

import { usableWallets } from "./web-standard";

/**
 * The web build's one wallet selection, shared by the sign-in screen (which picks the wallet
 * and account) and the wallet provider (which signs with them). Module state, because both
 * live in the same page and a context would have to sit above the session gate.
 */
type Selection = { wallet: Wallet; account: WalletAccount } | null;

let selection: Selection = null;
const listeners = new Set<() => void>();
let walletsSnapshot: Wallet[] = [];
let registry: ReturnType<typeof getWallets> | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function ensureRegistry() {
  if (registry || typeof window === "undefined") return;
  registry = getWallets();
  const refresh = () => {
    walletsSnapshot = usableWallets(registry?.get() ?? []);
    emit();
  };
  registry.on("register", refresh);
  registry.on("unregister", refresh);
  walletsSnapshot = usableWallets(registry.get());
}

function subscribe(listener: () => void) {
  ensureRegistry();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSelection(): Selection {
  return selection;
}

export function setSelection(next: Selection) {
  selection = next;
  emit();
}

export function currentWallets(): Wallet[] {
  ensureRegistry();
  return walletsSnapshot;
}

/** The usable Solana wallets in this browser; updates when an extension registers late. */
export function useWebWallets(): Wallet[] {
  return useSyncExternalStore(subscribe, currentWallets, () => []);
}

export function useWebSelection(): Selection {
  return useSyncExternalStore(subscribe, getSelection, () => null);
}
