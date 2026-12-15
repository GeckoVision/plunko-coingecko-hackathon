// CoinGecko's /news (Analyst plan and above): the second source of "This week" events, next to
// Elfa. Per coin, news only (no guides), the last 7 days, title as given, the publisher's https
// link. The same advice filter as Elfa's events drops anything that tells someone to act. On by
// default when the server has a paid CoinGecko key; KOBBY_CG_NEWS=off turns it off. A plan without
// /news answers an error, and the events then come from Elfa alone.
import { COINGECKO_PRO, coinGeckoBase, coinGeckoGet, type CoinGeckoDeps } from './coingecko-client'

export type NewsCoin = { id: string; symbol: string }
export type RawNewsEvent = { id: string; coin: string; title: string; at: string; link: string }

const WEEK_MS = 7 * 86_400_000
const PER_COIN = '10'
// /news?coin_id= also returns general market pieces ("The Fed's impact on crypto"): a title has to
// name the coin to count as that coin's news (live, 11 Dec 2026).
const MENTIONS: Readonly<Record<string, RegExp>> = { SOL: /\b(sol|solana)\b/i, USDC: /\b(usdc|circle)\b/i, BTC: /\b(btc|bitcoin)\b/i }

export function coinGeckoNewsEnabled(env: CoinGeckoDeps['env']): boolean {
  return env.KOBBY_CG_NEWS?.trim().toLowerCase() !== 'off' && coinGeckoBase(env) === COINGECKO_PRO
}

/** Keep news of the last 7 days with an https link and a title. Pure, so it is tested alone. */
export function pickCoinGeckoNews(coin: NewsCoin, rows: unknown, now: number): RawNewsEvent[] {
  if (!Array.isArray(rows)) return []
  const kept: RawNewsEvent[] = []
  for (const row of rows as { title?: unknown; url?: unknown; posted_at?: unknown; type?: unknown }[]) {
    if (row?.type !== undefined && row.type !== 'news') continue
    const title = typeof row?.title === 'string' ? row.title : ''
    const at = typeof row?.posted_at === 'string' ? Date.parse(row.posted_at) : Number.NaN
    let link = ''
    try {
      link = typeof row?.url === 'string' && new URL(row.url).protocol === 'https:' ? row.url : ''
    } catch {
      link = ''
    }
    const mentions = MENTIONS[coin.symbol];
    if (mentions && !mentions.test(title)) continue;
    if (!title.trim() || !link || !Number.isFinite(at) || at > now + 3_600_000 || now - at > WEEK_MS) continue
    kept.push({ id: `cg:${link}`, coin: coin.symbol, title, at: new Date(at).toISOString(), link })
  }
  return kept
}

export async function readCoinGeckoNews(
  deps: CoinGeckoDeps,
  coins: readonly NewsCoin[],
  now: number,
): Promise<RawNewsEvent[]> {
  const found: RawNewsEvent[] = []
  for (const coin of coins) {
    const rows = await coinGeckoGet(deps, '/news', {
      coin_id: coin.id,
      type: 'news',
      per_page: PER_COIN,
      language: 'en',
    })
    found.push(...pickCoinGeckoNews(coin, rows, now))
  }
  return found
}
