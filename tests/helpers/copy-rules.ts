// The copy rules every user-facing file keeps (founder rulings 8-9 Dec 2026), shared by
// tests/goals-copy.test.ts and tests/glossary.test.ts so the two never drift apart.
export const BANNED = [/\bsafe\b/i, /\bsafest\b/i, /\b14(\.\d+)?\s?%/, /\bguarantee/i, /\.sort\(/];

// The voice rules (warm copy, 9 Dec 2026), checked on every file a user's words can come from.
// Plunko advises and says so, so no line disclaims advice; no line promises a rate or an outcome;
// a badge is never a "token"; Plunko is never a "layer"; and nothing is "instant", "audited",
// "risk-free" or "institutional-grade". "instant" is matched inside strings and JSX text only,
// because code may name a reading `instant`.
export const VOICE_BANNED: readonly RegExp[] = [
  /\bsafe\b(?!-area|AreaView)/,
  /\bsafest\b/i,
  /\bguarantee/i,
  /\brisk[- ]free\b/i,
  // Nobody rated any part of a plan, so no copy says "low risk" or "rated low risk".
  /\b(rated )?low(est)?[- ]risk\b/i,
  /\brated (as )?(low|lowest|medium|high)\b/i,
  /\baudited\b/i,
  /\binstitutional[- ]grade\b/i,
  /\blayer\b/i,
  /(["'`>])[^"'`<>{}\n]*\binstant\b/i,
  /information, not (financial )?advice/i,
  /not a forecast or advice/i,
  /not financial advice/i,
  /badge token|token badge|mint (your|a) badge/i,
  /\bzero fees?\b/i,
  /beat the bank/i,
  /withdraw any ?time/i,
  /\block in (your|a|the) (rate|yield|return|savings)/i,
  /don't break your streak|you are behind|you missed/i,
  // CoinGecko's attribution guide: credit the data, never imply a partnership or an endorsement.
  /\bwe partner(ed)? with\b/i,
  /\bin collaboration with\b/i,
  /\bofficial (data )?partner\b/i,
  /\b(coingecko|geckoterminal) recommends\b/i,
  /\btogether with (coingecko|geckoterminal)\b/i,
  /\bendorsed by\b/i,
  /\bpartner(s|ship)? (of|with) (coingecko|geckoterminal)\b/i,
];

/** Sentences end with a full stop, never an exclamation mark: none inside a quoted string or JSX text. */
export const EXCLAMATION = /(["'`>])[^"'`<>{}\n=!]*[A-Za-z]!(\s|["'`<])/;

/** Comments say why the rules exist and may name them; only code and copy are checked. */
export function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}
