import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { coinGeckoNewsEnabled, pickCoinGeckoNews } from '../server/services/coingecko-news'
import {
  getWeekNews,
  mergeEvents,
  resetWeekNewsCache,
  sameStory,
  type ElfaDeps,
  type WeekEvent,
} from '../server/services/elfa'
import type { FetchLike } from '../server/services/trade-price'
import { weekEventMeta } from '../shared/this-week'

const NOW = Date.parse('2026-12-11T12:00:00Z')
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString()
const PRO = { COINGECKO_PRO_API_KEY: 'cg-secret-1' }
const ELFA_ON = { KOBBY_ELFA_ENABLED: 'on', ELFA_API_KEY: 'elfa-secret-1' }

const markets = [{ id: 'usd-coin', current_price: 0.9999, price_change_percentage_7d_in_currency: 0.01 }]
const usdcNews = [
  {
    title: 'Circle mints more USDC on Solana mainnet',
    url: 'https://news.example/upgrade',
    posted_at: iso(1),
    type: 'news',
  },
  {
    title: 'Analysts say buy USDC before the rate cut',
    url: 'https://news.example/advice',
    posted_at: iso(0.2),
    type: 'news',
  },
  { title: 'Old USDC story from last month', url: 'https://news.example/old', posted_at: iso(20), type: 'news' },
  { title: 'Insecure USDC link story', url: 'http://news.example/plain', posted_at: iso(0.5), type: 'news' },
]
const elfaUsdc = [
  {
    id: 'e1',
    eventClass: 'market',
    alertTitle: 'Circle mints more USDC on Solana',
    firstSeenAt: (NOW - 2 * 86_400_000) / 1000,
    citedSources: [],
  },
]

function fake(options: { newsStatus?: number } = {}) {
  const calls: string[] = []
  const fetch: FetchLike = async (url) => {
    calls.push(url)
    const parsed = new URL(url)
    const reply = (status: number, body: unknown) => ({ ok: status === 200, status, json: async () => body })
    if (parsed.pathname.endsWith('/news')) {
      if (options.newsStatus) return reply(options.newsStatus, { error: 'plan' })
      return reply(200, parsed.searchParams.get('coin_id') === 'usd-coin' ? usdcNews : [])
    }
    if (parsed.hostname.endsWith('coingecko.com')) return reply(200, markets)
    if (parsed.pathname === '/v3/entities') {
      const q = parsed.searchParams.get('q')
      return reply(200, {
        entities: [{ id: `${q}-id`, externalIds: { coingeckoId: q === 'SOL' ? 'solana' : 'usd-coin' } }],
      })
    }
    if (parsed.pathname === '/v3/events')
      return reply(200, { events: parsed.searchParams.get('entityIds') === 'USDC-id' ? elfaUsdc : [] })
    return reply(404, {})
  }
  return { fetch, calls }
}

const deps = (fetch: FetchLike, env: ElfaDeps['env']): ElfaDeps => ({ fetch, env, now: () => NOW })

describe('This week events from two sources', () => {
  beforeEach(() => {
    resetWeekNewsCache()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterEach(() => vi.restoreAllMocks())

  it('CoinGecko news runs only with a paid key, and KOBBY_CG_NEWS=off stops it', () => {
    expect(coinGeckoNewsEnabled(PRO)).toBe(true)
    expect(coinGeckoNewsEnabled({})).toBe(false)
    expect(coinGeckoNewsEnabled({ ...PRO, COINGECKO_USE_DEMO: 'true' })).toBe(false)
    expect(coinGeckoNewsEnabled({ ...PRO, KOBBY_CG_NEWS: 'off' })).toBe(false)
  })

  it('keeps the last 7 days with an https link, and drops advice', async () => {
    const news = await getWeekNews(deps(fake().fetch, PRO))
    expect(news.events.map((event) => event.title)).toEqual(['Circle mints more USDC on Solana mainnet'])
    expect(news.events[0]).toMatchObject({ link: 'https://news.example/upgrade', sources: ['CoinGecko'] })
    expect(news.newsSources).toEqual(['CoinGecko'])
  })

  it("shows a story both sources carry once, naming both, Elfa's wording first", async () => {
    const news = await getWeekNews(deps(fake().fetch, { ...PRO, ...ELFA_ON }))
    expect(news.events).toHaveLength(1)
    expect(news.events[0]).toMatchObject({
      title: 'Circle mints more USDC on Solana',
      sources: ['Elfa', 'CoinGecko'],
      link: 'https://news.example/upgrade',
    })
    expect(news.newsSources).toEqual(['Elfa', 'CoinGecko'])
    expect(weekEventMeta(news.events[0])).toMatch(/· USDC · Elfa, CoinGecko$/)
  })

  it('a plan without /news leaves the events to Elfa alone; the key never sits in a URL', async () => {
    const { fetch, calls } = fake({ newsStatus: 403 })
    const news = await getWeekNews(deps(fetch, { ...PRO, ...ELFA_ON }))
    expect(news.events.map((event) => event.sources)).toEqual([['Elfa']])
    expect(news.newsSources).toEqual(['Elfa'])
    for (const url of calls) expect(url).not.toContain('cg-secret-1')
  })

  it('asks CoinGecko for USDC news only, in English: no SOL on the saver\'s card', async () => {
    const { fetch, calls } = fake()
    await getWeekNews(deps(fetch, PRO))
    const newsCalls = calls
      .filter((url) => new URL(url).pathname.endsWith('/news'))
      .map((url) => new URL(url).searchParams)
    expect(newsCalls.map((params) => params.get('coin_id'))).toEqual(['usd-coin'])
    expect(newsCalls.every((params) => params.get('type') === 'news' && params.get('language') === 'en')).toBe(true)
  })
})

describe("Gecko's merge", () => {
  const event = (id: string, title: string, at: string, sources: WeekEvent['sources']): WeekEvent => ({
    id,
    coin: 'SOL',
    title,
    at,
    link: null,
    sources,
  })

  it('matches the same story told in different words, and not different stories', () => {
    expect(sameStory('SOL ETF sees first week of flows', 'First week of flows for the SOL ETF')).toBe(true)
    expect(sameStory('SOL ETF sees first week of flows', 'Solana network upgrade goes live')).toBe(false)
  })

  it('keeps three, newest first', () => {
    const merged = mergeEvents([
      [event('a', 'Alpha story about Solana', iso(3), ['Elfa'])],
      [
        event('b', 'Bravo report on fees', iso(1), ['CoinGecko']),
        event('c', 'Charlie piece on validators', iso(2), ['CoinGecko']),
        event('d', 'Delta note on staking', iso(4), ['CoinGecko']),
      ],
    ])
    expect(merged.map((item) => item.id)).toEqual(['b', 'c', 'a'])
  })

  it('pickCoinGeckoNews ignores a reply that is not a list', () => {
    expect(pickCoinGeckoNews({ id: 'solana', symbol: 'SOL' }, { error: 'x' }, NOW)).toEqual([])
  })
})

describe("Live findings, 11 Dec 2026", () => {
  const event = (id: string, title: string, at: string, sources: WeekEvent["sources"]): WeekEvent => ({ id, coin: "SOL", title, at, link: null, sources });

  it("a busy source never crowds the other out: Elfa keeps a place next to newer CoinGecko news", () => {
    const merged = mergeEvents([
      [event("elfa1", "Spot Solana ETFs record net inflows", iso(0.5), ["Elfa"]), event("elfa2", "Nora promotes private Pix transfers on Solana", iso(1), ["Elfa"])],
      [event("cg1", "Solana validators vote on fee change", iso(0.1), ["CoinGecko"]), event("cg2", "Solana DEX volume climbs", iso(0.2), ["CoinGecko"]), event("cg3", "Solana mobile ships update", iso(0.3), ["CoinGecko"])],
    ]);
    expect(merged.map((item) => item.id)).toEqual(["cg1", "elfa1", "elfa2"]);
  });

  it("a story both sources carry comes first", () => {
    const merged = mergeEvents([
      [event("elfa1", "Solana network upgrade goes live", iso(3), ["Elfa"])],
      [event("cg1", "Solana network upgrade goes live on mainnet", iso(2.9), ["CoinGecko"]), event("cg2", "Solana DEX volume climbs", iso(0.1), ["CoinGecko"]), event("cg3", "Solana mobile ships update", iso(0.2), ["CoinGecko"]), event("cg4", "Solana fees fall", iso(0.3), ["CoinGecko"])],
    ]);
    expect(merged.map((item) => item.id)).toContain("elfa1");
    expect(merged.find((item) => item.id === "elfa1")?.sources).toEqual(["Elfa", "CoinGecko"]);
  });

  it("CoinGecko news has to name the coin: general market pieces are dropped", () => {
    const rows = [
      { title: "The Fed's Impact on the Cryptocurrency Market: Losses Are Deepening", url: "https://n.example/fed", posted_at: iso(0.1), type: "news" },
      { title: "What's Happening with Bitcoin Following the U.S. Inflation Data?", url: "https://n.example/btc", posted_at: iso(0.1), type: "news" },
      { title: "Solana ETF flows turn positive", url: "https://n.example/sol", posted_at: iso(0.1), type: "news" },
    ];
    expect(pickCoinGeckoNews({ id: "solana", symbol: "SOL" }, rows, NOW).map((item) => item.title)).toEqual(["Solana ETF flows turn positive"]);
    const usdc = [{ title: "Bitget flash swap converts USDGO and USDC 1:1", url: "https://n.example/u", posted_at: iso(0.1), type: "news" }];
    expect(pickCoinGeckoNews({ id: "usd-coin", symbol: "USDC" }, usdc, NOW)).toHaveLength(1);
  });
});
