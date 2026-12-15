// The background check for price news (shared/price-news.ts). index.js imports this file before
// the router, because the task must be defined when Android starts the app with no screen at all.
// No push server and no device token: Android's own scheduler wakes the app, the phone reads two
// public price answers and posts the notification itself.
import AsyncStorage from '@react-native-async-storage/async-storage'

import { PRICE_NEWS_INTERVAL_MINUTES, PRICE_NEWS_TASK } from '../../shared/price-news'
import { notificationsApi } from './notifications-api'
import { runPriceNews } from './price-news-runner'

type TaskManagerModule = typeof import('expo-task-manager')
type BackgroundTaskModule = typeof import('expo-background-task')

/**
 * Both are native modules, first shipped in the 1.0.10 APK. An update can still reach an APK
 * without them; loading them there throws, so they load inside a try and price news simply stays
 * off (priceNewsAvailable: false) instead of crashing the app at start.
 */
function load(): { tasks: TaskManagerModule; background: BackgroundTaskModule } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const tasks = require('expo-task-manager') as TaskManagerModule
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const background = require('expo-background-task') as BackgroundTaskModule
    return { tasks, background }
  } catch {
    return null
  }
}

const modules = load()

async function getJson(url: string): Promise<unknown | null> {
  // A plain timer rather than AbortSignal.timeout, which Hermes on Android may not provide.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal: controller.signal })
    return response.ok ? ((await response.json()) as unknown) : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function define(): boolean {
  if (!modules) return false
  try {
    modules.tasks.defineTask(PRICE_NEWS_TASK, async () => {
      try {
        await runPriceNews({ storage: AsyncStorage, getJson, api: notificationsApi, now: () => Date.now() })
        return modules.background.BackgroundTaskResult.Success
      } catch {
        return modules.background.BackgroundTaskResult.Failed
      }
    })
    return true
  } catch {
    return false
  }
}

/** True when this APK can run the check in the background. */
export const priceNewsAvailable = define()

/** Reminders on: Android is asked to wake the check. Off: it is cancelled. Never throws. */
export async function syncPriceNewsTask(enabled: boolean): Promise<void> {
  if (!modules || !priceNewsAvailable) return
  try {
    const registered = await modules.tasks.isTaskRegisteredAsync(PRICE_NEWS_TASK)
    if (enabled && !registered)
      await modules.background.registerTaskAsync(PRICE_NEWS_TASK, { minimumInterval: PRICE_NEWS_INTERVAL_MINUTES })
    if (!enabled && registered) await modules.background.unregisterTaskAsync(PRICE_NEWS_TASK)
  } catch {
    // A phone that restricts background work keeps the scheduled reminders; price news stays off.
  }
}
