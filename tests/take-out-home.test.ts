import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { goalStep } from '../shared/plan'
import { homeShowsTakeOut } from '../shared/take-out'

describe('Take it out on Home', () => {
  it('is offered to a saver whose only deposit is the $1 to try', () => {
    // That saver's next step is still "add money", which used to hide the button.
    const step = goalStep({
      goal: 'school',
      target: 600,
      currency: 'USD',
      receipts: [],
      vaultUsd: 1,
      walletUsdc: 0,
      profile: 'steady',
    })
    expect(homeShowsTakeOut({ hasGoal: true, savedUsd: 1, receipts: 0 })).toBe(true)
    expect(['add-month', 'see-progress', 'add-money']).toContain(step.kind)
  })

  it('is offered with a receipt even before the balance is read, and never without a goal or with nothing put in', () => {
    expect(homeShowsTakeOut({ hasGoal: true, savedUsd: null, receipts: 1 })).toBe(true)
    expect(homeShowsTakeOut({ hasGoal: true, savedUsd: 0, receipts: 0 })).toBe(false)
    expect(homeShowsTakeOut({ hasGoal: true, savedUsd: null, receipts: 0 })).toBe(false)
    expect(homeShowsTakeOut({ hasGoal: false, savedUsd: 50, receipts: 2 })).toBe(false)
  })

  it('Home shows the button on that rule alone, not on the monthly step', () => {
    const home = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8')
    expect(home).toContain('{canTakeOut ? <Button label={HOME.takeOut}')
    expect(home).not.toContain('saving && canTakeOut')
  })
})
