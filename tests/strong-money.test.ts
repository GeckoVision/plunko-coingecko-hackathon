import { afterEach, describe, expect, it } from 'vitest'

import { readStrongHistory, resetStrongCache, type StrongDeps } from '../server/services/strong-history'
import type { FxPoint } from '../shared/fx'
import { copyFor } from '../shared/i18n/catalog'
import { STRONG_COPY, STRONG_CURRENCIES, savedInStrong, strongRows } from '../shared/strong-money'

/** One price a month for `months` months, moving in a straight line from `from` to `to`. */
function series(months: number, from: number, to: number): FxPoint[] {
  return Array.from({ length: months + 1 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 11 - months + i, 1))
    return { day: date.toISOString().slice(0, 10), rate: from + ((to - from) * i) / months }
  })
}

describe('dollars turned into another strong money', () => {
  it("buys at each month's price and values the lot in dollars at the last price", () => {
    // $100 buys 90 then 100 units; 190 units at 0.95 a dollar is $200.
    expect(savedInStrong(100, [0.9, 1.0], 0.95)).toBe(200)
    // A flat price returns exactly what went in.
    expect(savedInStrong(50, [0.8, 0.8, 0.8], 0.8)).toBe(150)
  })

  it('ends behind plain dollars when the dollar rose, ahead when it fell, to one decimal', () => {
    const result = strongRows({
      monthly: 100,
      years: 1,
      series: { eur: series(12, 0.85, 0.93), xau: series(12, 0.0003, 0.00025) },
    })
    const eur = result.rows.find((row) => row.id === 'eur')!
    const gold = result.rows.find((row) => row.id === 'xau')!
    expect(eur.putIn).toBe(1200)
    expect(eur.endValue).toBeLessThan(1200)
    expect(eur.line).toMatch(/% behind plain dollars$/)
    expect(gold.endValue).toBeGreaterThan(1200)
    expect(gold.line).toMatch(/% ahead of plain dollars$/)
    expect(result.summary).toBe(
      `Over the last year, gold ended the furthest ahead of plain dollars (${Math.abs(gold.changePct!).toFixed(1)}%). 1 of 2 ended ahead. Past prices, not a promise.`,
    )
  })

  it('lists the four in a fixed order and never invents a number without the history', () => {
    const result = strongRows({ monthly: 50, years: 5, series: { eur: series(12, 0.9, 0.9) } })
    expect(result.rows.map((row) => row.id)).toEqual([...STRONG_CURRENCIES])
    for (const row of result.rows) expect(row.endValue).toBeNull()
    // A year of euros cannot answer for five; the three that were not read say so.
    expect(result.rows.map((row) => row.line)).toEqual([
      STRONG_COPY.noHistory,
      STRONG_COPY.unread,
      STRONG_COPY.unread,
      STRONG_COPY.unread,
    ])
    expect(result.summary).toBeNull()
  })

  it('says the dollar held when none ended ahead, and never that dollars always win', () => {
    const flat = strongRows({
      monthly: 100,
      years: 1,
      series: { eur: series(12, 0.9, 0.9), gbp: series(12, 0.75, 0.8) },
    })
    expect(flat.rows.find((row) => row.id === 'eur')!.line).toBe(STRONG_COPY.level)
    expect(flat.summary).toBe(
      'Over the last year, none of these ended ahead of plain dollars. Past prices, not a promise.',
    )
    const all = strongRows({ monthly: 100, years: 1, series: { eur: series(12, 0.9, 0.8), gbp: series(12, 0.8, 0.6) } })
    expect(all.summary).toMatch(/^Over the last year, all of these ended ahead of plain dollars; pounds the furthest/)
    const words = JSON.stringify(
      Object.values(STRONG_COPY).map((value) => (typeof value === 'function' ? '' : value)),
    ).toLowerCase()
    for (const word of ['always', 'safe', 'guarantee', 'layer']) expect(words).not.toContain(word)
  })

  it('speaks Portuguese and Spanish through the catalog', () => {
    const input = { monthly: 100, years: 1 as const, series: { xau: series(12, 0.0003, 0.00025) } }
    const pt = strongRows(input, { copy: copyFor('pt-BR'), locale: 'pt-BR' })
    const es = strongRows(input, { copy: copyFor('es'), locale: 'es' })
    expect(pt.rows[3].name).toBe('Ouro')
    expect(pt.rows[3].line).toMatch(/% à frente dos dólares parados$/)
    expect(pt.summary).toMatch(/^Em o último ano, mais à frente dos dólares parados: o ouro \(\d+,\d%\)/)
    expect(es.rows[3].name).toBe('Oro')
    expect(es.summary).toMatch(/^En el último año, más por delante de los dólares guardados: el oro/)
  })
})

describe('the CoinGecko read for strong money', () => {
  afterEach(resetStrongCache)
  const day = 86_400_000
  const body = { prices: Array.from({ length: 400 }, (_, i) => [Date.UTC(2025, 10, 1) + i * day, 0.9 + i / 10_000]) }
  const deps = (answer: (url: string) => number, now = Date.UTC(2026, 11, 15)): StrongDeps & { urls: string[] } => {
    const urls: string[] = []
    return {
      urls,
      env: {},
      now: () => now,
      fetch: (async (url: string) => {
        urls.push(url)
        const status = answer(url)
        return { ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body) }
      }) as unknown as StrongDeps['fetch'],
    }
  }

  it("asks four fixed routes for USDC's daily price and keeps one point a week", async () => {
    const d = deps(() => 200)
    const result = await readStrongHistory(d)
    expect(result.ok).toBe(true)
    expect(d.urls).toHaveLength(4)
    for (const url of d.urls)
      expect(url).toMatch(/\/coins\/usd-coin\/market_chart\?vs_currency=(eur|gbp|sgd|xau)&days=1840&interval=daily$/)
    if (result.ok) {
      expect(Object.keys(result.series).sort()).toEqual(['eur', 'gbp', 'sgd', 'xau'])
      expect(result.series.eur!.length).toBe(58)
      expect(result.source).toBe('CoinGecko')
    }
    // The second read is served from the cache.
    await readStrongHistory(d)
    expect(d.urls).toHaveLength(4)
  })

  it('falls back to one year when the longer range is refused', async () => {
    const d = deps((url) => (url.includes('days=1840') ? 401 : 200))
    const result = await readStrongHistory(d)
    expect(result.ok).toBe(true)
    expect(d.urls.filter((url) => url.includes('days=365'))).toHaveLength(4)
    // The refused range is asked once, not once per currency.
    expect(d.urls.filter((url) => url.includes('days=1840'))).toHaveLength(1)
  })

  it('serves what it read when one currency fails, and asks again next time', async () => {
    const d = deps((url) => (url.includes('vs_currency=xau') ? 500 : 200))
    const result = await readStrongHistory(d)
    expect(result.ok && Object.keys(result.series).sort()).toEqual(['eur', 'gbp', 'sgd'])
    const before = d.urls.length
    await readStrongHistory(d)
    expect(d.urls.length).toBeGreaterThan(before)
  })

  it('answers plainly when CoinGecko fails and nothing good was read before', async () => {
    expect(await readStrongHistory(deps(() => 500))).toEqual({
      ok: false,
      reason: "CoinGecko's price history couldn't be read right now.",
    })
  })
})
