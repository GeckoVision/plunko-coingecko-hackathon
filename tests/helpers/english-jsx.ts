// Finds English a translated screen still writes inline: capitalised JSX text between tags, and
// capitalised string literals in the props that reach the reader (label, title, ...). A blunt
// regex, not a parser; it is the guard that a screen reads its words from the catalog.
const VISIBLE_PROPS = ["label", "title", "accessibilityLabel", "accessibilityHint", "placeholder", "hint", "body", "line", "text", "lead", "eyebrow", "cta", "headline", "subtitle", "caption", "note"];

/** Words that may stand alone in a screen: brand and product names, tickers. */
export const BRAND_WORDS = ["Plunko", "CDB", "Kamino", "Solana", "Circle", "Coinbase", "Steakhouse", "USDC", "SOL", "CoinGecko", "Phantom", "Solflare", "Seeker", "Google", "Apple", "Solscan", "Jupiter", "OK", "R$", "US$", "Bs", "₲"];

export function englishJsxLiterals(code: string, allow: readonly string[] = []): string[] {
  const allowed = new Set([...BRAND_WORDS, ...allow]);
  const hits: string[] = [];
  const keep = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || allowed.has(trimmed)) return;
    if (!/^[A-Z][a-z’']+\b/.test(trimmed)) return;
    if (allowed.has(trimmed.split(/\s+/)[0]) && trimmed.split(/\s+/).length === 1) return;
    hits.push(trimmed);
  };
  // Code comments are not on screen.
  const stripped = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  for (const m of stripped.matchAll(/>([^<>{}`]*[A-Za-z][^<>{}`]*)</g)) {
    // A ">" inside a TypeScript generic or an arrow (=>) is not a tag.
    const before = stripped.slice(Math.max(0, (m.index ?? 0) - 1), m.index ?? 0);
    if (before === "=" || before === "-") continue;
    keep(m[1]);
  }
  for (const prop of VISIBLE_PROPS) for (const m of stripped.matchAll(new RegExp(`\\b${prop}="([^"]*)"`, "g"))) keep(m[1]);
  return hits;
}

/**
 * What englishJsxLiterals misses, for the screens a test holds to the catalog: JSX text that runs
 * into an expression ("At that rate: {line}"), and a quoted sentence of two words or more anywhere
 * in the code (a ternary's "Reading Kamino's rate…", a q="Who pays you?" prop). Imports and comments
 * are skipped; a one-word literal (a route id like "Plan") is not a sentence.
 */
export function englishInlineText(code: string, allow: readonly string[] = []): string[] {
  const allowed = new Set([...BRAND_WORDS, ...allow]);
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];?$/gm, "");
  const hits: string[] = [];
  for (const m of stripped.matchAll(/>([^<>{}`]*[A-Za-z][^<>{}`]*)\{/g)) {
    const before = stripped.slice(Math.max(0, (m.index ?? 0) - 1), m.index ?? 0);
    if (before === "=" || before === "-") continue;
    const text = m[1].trim();
    if (/^[A-Z][a-z’']+\b/.test(text) && !allowed.has(text)) hits.push(text);
  }
  for (const m of stripped.matchAll(/"([A-Z][a-z’']+(?: [^"\n]+)+)"|`([A-Z][a-z’']+(?: [^`\n]+)+)`/g)) {
    const text = (m[1] ?? m[2]).trim();
    if (!allowed.has(text)) hits.push(text);
  }
  return hits;
}

/**
 * English-only copy constants a translated screen must not read directly (SUGGESTION_COPY,
 * PAST_RATES_LABEL, DETAILS_TITLE, ...): their words reach the catalog, and the screen reads them
 * from useCopy()/useT() instead.
 */
export function englishCopyImports(code: string): string[] {
  const names: string[] = [];
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@\/shared\/[^"']+["']/g)) {
    for (const raw of m[1].split(",")) {
      const name = raw.replace(/^\s*type\s+/, "").trim();
      if (/^[A-Z][A-Z0-9_]*_(COPY|LINE|LINES|LABEL|TITLE|WORDS)$/.test(name)) names.push(name);
    }
  }
  return names;
}
