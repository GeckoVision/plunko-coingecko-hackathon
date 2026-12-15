// Native polyfills, before anything else loads. TextEncoder for @solana/kit; then what Coinbase's
// CDP wallet SDK needs on React Native (its docs, "React Native Setup Code"): structuredClone,
// crypto.getRandomValues and the quick-crypto install. Web needs none of these (polyfill.web.ts).
import "fast-text-encoding";
import "react-native-get-random-values";
import structuredClone from "@ungap/structured-clone";
import { install } from "react-native-quick-crypto";

if (!("structuredClone" in globalThis)) {
  (globalThis as { structuredClone?: unknown }).structuredClone = structuredClone;
}
install();
export {};
