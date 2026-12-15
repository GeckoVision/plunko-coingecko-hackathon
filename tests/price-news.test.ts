import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { priceNewsContent, runPriceNews, type PriceNewsDeps } from '../lib/notifications/price-news-runner'
import type { NotificationsApi, ReminderContent } from '../lib/notifications/reminder-controller'
import {
  PEG_QUIET_MS,
  PRICE_NEWS_CONFIG_KEY,
  PRICE_NEWS_PEG_ID,
  PRICE_NEWS_STATE_KEY,
  PRICE_NEWS_TASK,
  PRICE_NEWS_WEEK_ID,
  WEEK_QUIET_MS,
  EMPTY_PRICE_NEWS_STATE,
  fxPointsFrom,
  parsePriceNewsConfig,
  parsePriceNewsState,
  priceNewsDue,
  priceNewsUrls,
  usdcUsdFrom,
  weekMove,
} from '../shared/price-news'

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const NOW = Date.parse('2026-12-15T12:00:00Z')
// The live answer on 15 Dec 2026: reais per digital dollar, a point a week.
const BRL = [
  { day: '2026-12-01', rate: 5.566 },
  { day: '2026-12-08', rate: 5.6896 },
  { day: '2026-12-15', rate: 5.7692 },
]

describe("the week's move", () => {
  it('is the newest price against the one a week before', () => {
    const move = weekMove(BRL)
    expect(move?.day).toBe('2026-12-15')
    expect(move?.before).toBe(5.6896)
    expect(move?.pct).toBeCloseTo(1.399, 2)
  })

  it('is unknown without a point 6 to 8 days back', () => {
    expect(weekMove([])).toBeNull()
    expect(weekMove([BRL[2]])).toBeNull()
    expect(weekMove([BRL[0], BRL[2]])).toBeNull()
    expect(weekMove([{ day: '2026-12-13', rate: 5.7 }, BRL[2]])).toBeNull()
    expect(weekMove([{ day: '2026-12-08', rate: 0 }, BRL[2]])).toBeNull()
  })
})

describe('which note is due', () => {
  const base = { now: NOW, state: { ...EMPTY_PRICE_NEWS_STATE }, vs: 'brl' as const, points: BRL, usdcUsd: 0.9997 }

  it("a week's move of 1% or more is one note, and not again for the same price day or inside 6 days", () => {
    const due = priceNewsDue(base)
    expect(due?.news).toMatchObject({ kind: 'week', vs: 'brl', day: '2026-12-15' })
    expect(priceNewsDue({ ...base, state: due!.state })).toBeNull()
    expect(priceNewsDue({ ...base, now: NOW + WEEK_QUIET_MS + 1, state: due!.state })).toBeNull()
    const next = [...BRL, { day: '2026-12-22', rate: 5.6 }]
    expect(
      priceNewsDue({ ...base, now: Date.parse('2026-12-22T12:00:00Z'), points: next, state: due!.state })?.news,
    ).toMatchObject({ kind: 'week', day: '2026-12-22' })
  })

  it('a smaller move, an old price, or a saver with no price series says nothing', () => {
    expect(priceNewsDue({ ...base, points: [BRL[1], { day: '2026-12-15', rate: 5.72 }] })).toBeNull()
    expect(priceNewsDue({ ...base, now: Date.parse('2026-12-19T12:00:00Z') })).toBeNull()
    expect(priceNewsDue({ ...base, vs: null })).toBeNull()
    expect(priceNewsDue({ ...base, points: null })).toBeNull()
  })

  it('USDC half a cent off its price comes first, at most once a day', () => {
    const due = priceNewsDue({ ...base, usdcUsd: 0.98 })
    expect(due?.news).toEqual({ kind: 'peg', usd: 0.98 })
    const after = priceNewsDue({ ...base, usdcUsd: 0.98, state: due!.state })
    expect(after?.news.kind).toBe('week')
    expect(priceNewsDue({ ...base, usdcUsd: 0.98, points: null, state: due!.state })).toBeNull()
    expect(
      priceNewsDue({ ...base, usdcUsd: 1.006, points: null, now: NOW + PEG_QUIET_MS, state: due!.state })?.news.kind,
    ).toBe('peg')
    expect(priceNewsDue({ ...base, usdcUsd: 0.9951, points: null })).toBeNull()
    expect(priceNewsDue({ ...base, usdcUsd: Number.NaN, points: null })).toBeNull()
  })
})

describe('what the phone reads and keeps', () => {
  it("asks Plunko's server for two public answers, and only the saver's currency goes in the address", () => {
    const urls = priceNewsUrls('https://plunkoai.vercel.app/', 'brl')
    expect(urls.week).toBe('https://plunkoai.vercel.app/api/trpc/kobby.weekNews')
    expect(decodeURIComponent(urls.fx!)).toBe(
      'https://plunkoai.vercel.app/api/trpc/kobby.fxHistory?input={"json":{"vs":"brl"}}',
    )
    expect(priceNewsUrls('https://plunkoai.vercel.app', null).fx).toBeNull()
  })

  it('reads the two answers and refuses anything else', () => {
    expect(
      usdcUsdFrom({ result: { data: { json: { ok: true, coins: [{ symbol: 'USDC', priceUsd: 0.9997 }] } } } }),
    ).toBe(0.9997)
    expect(usdcUsdFrom({ result: { data: { json: { coins: [{ symbol: 'SOL', priceUsd: 140 }] } } } })).toBeNull()
    expect(usdcUsdFrom(null)).toBeNull()
    expect(fxPointsFrom({ result: { data: { json: { ok: true, vs: 'brl', points: BRL } } } }, 'brl')).toEqual(BRL)
    expect(fxPointsFrom({ result: { data: { json: { ok: true, vs: 'ars', points: BRL } } } }, 'brl')).toBeNull()
    expect(fxPointsFrom({ result: { data: { json: { ok: false, vs: 'brl', reason: 'down' } } } }, 'brl')).toBeNull()
  })

  it('parses what it stored and survives anything else', () => {
    expect(
      parsePriceNewsConfig(
        JSON.stringify({ enabled: true, vs: 'brl', locale: 'pt-BR', apiBase: 'https://plunkoai.vercel.app/' }),
      ),
    ).toEqual({
      enabled: true,
      vs: 'brl',
      locale: 'pt-BR',
      apiBase: 'https://plunkoai.vercel.app',
    })
    expect(
      parsePriceNewsConfig(JSON.stringify({ enabled: true, vs: 'eur', locale: 'en', apiBase: 'https://x.example' }))
        ?.vs,
    ).toBeNull()
    expect(parsePriceNewsConfig(JSON.stringify({ enabled: true, apiBase: 'http://plain.example' }))).toBeNull()
    expect(parsePriceNewsConfig('{')).toBeNull()
    expect(parsePriceNewsState('nope')).toEqual(EMPTY_PRICE_NEWS_STATE)
    expect(parsePriceNewsState(JSON.stringify({ weekAt: 5, weekDay: '2026-12-15', pegAt: 'x' }))).toEqual({
      weekAt: 5,
      weekDay: '2026-12-15',
      pegAt: null,
    })
  })
})

describe('the words', () => {
  it('say the move and both prices, with CoinGecko named, in every language', () => {
    const news = {
      kind: 'week' as const,
      vs: 'brl' as const,
      now: 5.7692,
      before: 5.6896,
      pct: 1.399,
      day: '2026-12-15',
    }
    expect(priceNewsContent(news, 'en')).toEqual({
      title: 'The dollar rose 1.4% this week',
      body: '1 digital dollar is R$5.77 now. It was R$5.69 a week ago. Price from CoinGecko.',
    })
    expect(priceNewsContent({ ...news, pct: -2.04 }, 'en').title).toBe('The dollar fell 2.0% this week')
    for (const locale of ['pt-BR', 'es'] as const) {
      const content = priceNewsContent(news, locale)
      expect(content.title).toContain('1,4%')
      expect(content.body).toContain('CoinGecko')
    }
    expect(priceNewsContent({ kind: 'peg', usd: 0.98 }, 'en')).toEqual({
      title: 'USDC is off its price',
      body: '1 USDC is $0.980 now, not $1.00. Price from CoinGecko. Open Plunko to see what that means.',
    })
  })
})

function world(
  options: {
    config?: unknown
    permission?: 'granted' | 'denied'
    usd?: number | null
    points?: unknown
    state?: unknown
    available?: boolean
  } = {},
) {
  const store = new Map<string, string>()
  const config =
    options.config === undefined
      ? { enabled: true, vs: 'brl', locale: 'en', apiBase: 'https://plunkoai.vercel.app' }
      : options.config
  if (config !== null) store.set(PRICE_NEWS_CONFIG_KEY, JSON.stringify(config))
  if (options.state) store.set(PRICE_NEWS_STATE_KEY, JSON.stringify(options.state))
  const shown: { id: string; content: ReminderContent }[] = []
  const asked: string[] = []
  const api: NotificationsApi = {
    available: options.available ?? true,
    ensureChannel: async () => undefined,
    getPermission: async () => options.permission ?? 'granted',
    requestPermission: async () => 'denied',
    scheduleMonthly: async () => undefined,
    showNow: async (id, content) => {
      shown.push({ id, content })
    },
    cancel: async () => undefined,
  }
  const deps: PriceNewsDeps = {
    storage: {
      getItem: async (key) => store.get(key) ?? null,
      setItem: async (key, value) => void store.set(key, value),
    },
    getJson: async (url) => {
      asked.push(url)
      if (url.endsWith('kobby.weekNews'))
        return options.usd === null
          ? null
          : { result: { data: { json: { ok: true, coins: [{ symbol: 'USDC', priceUsd: options.usd ?? 0.9997 }] } } } }
      return options.points === null
        ? null
        : { result: { data: { json: { ok: true, vs: 'brl', points: options.points ?? BRL } } } }
    },
    api,
    now: () => NOW,
  }
  return { deps, store, shown, asked }
}

describe('one background check', () => {
  it("posts the week's note once and remembers it", async () => {
    const { deps, shown, store } = world()
    expect(await runPriceNews(deps)).toBe('sent')
    expect(shown).toHaveLength(1)
    expect(shown[0].id).toBe(PRICE_NEWS_WEEK_ID)
    expect(shown[0].content.title).toBe('The dollar rose 1.4% this week')
    expect(parsePriceNewsState(store.get(PRICE_NEWS_STATE_KEY))).toEqual({
      weekAt: NOW,
      weekDay: '2026-12-15',
      pegAt: null,
    })
    expect(await runPriceNews(deps)).toBe('quiet')
    expect(shown).toHaveLength(1)
  })

  it('posts the off-price note under its own id', async () => {
    const { deps, shown } = world({ usd: 0.97 })
    expect(await runPriceNews(deps)).toBe('sent')
    expect(shown[0].id).toBe(PRICE_NEWS_PEG_ID)
  })

  it('does nothing, and asks the network nothing, when reminders are off or the phone says no', async () => {
    for (const options of [
      { config: null },
      { config: { enabled: false, vs: 'brl', locale: 'en', apiBase: 'https://plunkoai.vercel.app' } },
      { permission: 'denied' as const },
      { available: false },
    ]) {
      const { deps, shown, asked } = world(options)
      expect(await runPriceNews(deps)).toBe('off')
      expect(shown).toHaveLength(0)
      expect(asked).toHaveLength(0)
    }
  })

  it('stays quiet when prices cannot be read, and posts nothing for a saver with no price series', async () => {
    const down = world({ usd: null, points: null })
    expect(await runPriceNews(down.deps)).toBe('unread')
    expect(down.shown).toHaveLength(0)
    const dollars = world({ config: { enabled: true, vs: null, locale: 'es', apiBase: 'https://plunkoai.vercel.app' } })
    expect(await runPriceNews(dollars.deps)).toBe('quiet')
    expect(dollars.asked).toEqual(['https://plunkoai.vercel.app/api/trpc/kobby.weekNews'])
  })
})

describe('how it is wired', () => {
  it('defines the task before the router loads, and the build carries the scheduler', () => {
    const entry = read('index.js')
    expect(entry.indexOf('./lib/notifications/price-news-task')).toBeGreaterThan(-1)
    expect(entry.indexOf('./lib/notifications/price-news-task')).toBeLessThan(entry.indexOf('expo-router/entry'))
    expect(read('app.config.ts')).toContain('"expo-background-task",')
    const task = read('lib/notifications/price-news-task.native.ts')
    expect(task).toContain('defineTask(PRICE_NEWS_TASK')
    expect(PRICE_NEWS_TASK).toBe('plunko-price-news')
  })

  it('asks for no push token and names no push service', () => {
    for (const file of [
      'lib/notifications/price-news-task.native.ts',
      'lib/notifications/price-news-runner.ts',
      'shared/price-news.ts',
    ]) {
      const source = read(file)
      expect(source).not.toMatch(/getExpoPushTokenAsync|getDevicePushTokenAsync|firebase|fcm/i)
    }
  })

  it('follows the reminders switch', () => {
    const hook = read('lib/notifications/use-reminders.ts')
    expect(hook).toContain('syncPriceNewsTask(prefs.enabled)')
    expect(hook).toContain('PRICE_NEWS_CONFIG_KEY')
  })
})
