// One background check for price news (shared/price-news.ts), against injected storage, network
// and notifications: the real ones in price-news-task.native.ts, fakes in tests. It never throws
// for an ordinary miss (no network, reminders off); it says what happened.
import { copyFor } from '../../shared/i18n/catalog'
import { formatMoney, formatPercent } from '../../shared/i18n/format'
import { resolveLocale, type Locale } from '../../shared/i18n/locale'
import type { FxCurrency } from '../../shared/fx'
import {
  PRICE_NEWS_CONFIG_KEY,
  PRICE_NEWS_PEG_ID,
  PRICE_NEWS_STATE_KEY,
  PRICE_NEWS_WEEK_ID,
  fxPointsFrom,
  parsePriceNewsConfig,
  parsePriceNewsState,
  priceNewsDue,
  priceNewsUrls,
  usdcUsdFrom,
  type PriceNews,
} from '../../shared/price-news'
import type { NotificationsApi, ReminderContent } from './reminder-controller'

export type PriceNewsDeps = {
  storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> }
  /** GET a public JSON answer; null when it could not be read. */
  getJson(url: string): Promise<unknown | null>
  api: NotificationsApi
  now: () => number
}

export type PriceNewsOutcome = 'sent' | 'quiet' | 'off' | 'unread'

const LOCAL_CODE: Record<FxCurrency, 'BRL' | 'ARS'> = { brl: 'BRL', ars: 'ARS' }

/** The notification's words, in the saver's language. */
export function priceNewsContent(news: PriceNews, locale: Locale): ReminderContent {
  const words = copyFor(locale).reminders
  if (news.kind === 'peg')
    return { title: words.pegTitle, body: words.pegBody(formatMoney(news.usd, 'USD', locale, { decimals: 3 })) }
  const pct = formatPercent(Math.abs(news.pct), locale, 1)
  const money = (rate: number) => formatMoney(rate, LOCAL_CODE[news.vs], locale, { decimals: 2 })
  return {
    title: news.pct >= 0 ? words.priceUpTitle(pct) : words.priceDownTitle(pct),
    body: words.priceBody(money(news.now), money(news.before)),
  }
}

export async function runPriceNews(deps: PriceNewsDeps): Promise<PriceNewsOutcome> {
  const config = parsePriceNewsConfig(await deps.storage.getItem(PRICE_NEWS_CONFIG_KEY))
  if (!config || !config.enabled || !deps.api.available) return 'off'
  if ((await deps.api.getPermission()) !== 'granted') return 'off'
  const urls = priceNewsUrls(config.apiBase, config.vs)
  const [week, fx] = await Promise.all([
    deps.getJson(urls.week),
    urls.fx ? deps.getJson(urls.fx) : Promise.resolve(null),
  ])
  const usdcUsd = usdcUsdFrom(week)
  const points = config.vs ? fxPointsFrom(fx, config.vs) : null
  if (usdcUsd === null && points === null) return 'unread'
  const state = parsePriceNewsState(await deps.storage.getItem(PRICE_NEWS_STATE_KEY))
  const due = priceNewsDue({ now: deps.now(), state, vs: config.vs, points, usdcUsd })
  if (!due) return 'quiet'
  const locale = resolveLocale({ choice: config.locale as Locale, country: null, device: [] })
  await deps.api.ensureChannel(copyFor(locale).reminders.channel)
  await deps.api.showNow(
    due.news.kind === 'peg' ? PRICE_NEWS_PEG_ID : PRICE_NEWS_WEEK_ID,
    priceNewsContent(due.news, locale),
  )
  // Saved only after the note is posted: a failed post is tried again at the next check.
  await deps.storage.setItem(PRICE_NEWS_STATE_KEY, JSON.stringify(due.state))
  return 'sent'
}
