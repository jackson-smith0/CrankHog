import { describe, expect, it } from 'vitest'
import { unlockLabel } from './unlock-label'
import { CATALOG } from './catalog'

describe('unlockLabel', () => {
  it('says how to earn each kind of item', () => {
    expect(unlockLabel({ kind: 'free' }, 'metric')).toBe('Free')
    expect(unlockLabel({ kind: 'rides', count: 1 }, 'metric')).toBe('Finish your first ride')
    expect(unlockLabel({ kind: 'rides', count: 10 }, 'metric')).toBe('Finish 10 rides')
    expect(unlockLabel({ kind: 'hours', hours: 100 }, 'metric')).toBe('Ride 100 h in total')
    expect(unlockLabel({ kind: 'distance', km: 1000 }, 'metric')).toBe('Ride 1,000 km in total')
    expect(unlockLabel({ kind: 'distance', km: 1000 }, 'imperial')).toBe('Ride 621 mi in total')
    expect(unlockLabel({ kind: 'month-goal', goal: 'climb' }, 'metric')).toBe('Climb 8,849 m in a month')
    expect(unlockLabel({ kind: 'month-goal', goal: 'distance' }, 'imperial')).toBe('Ride 311 mi in a month')
    expect(unlockLabel({ kind: 'secret', id: 'spqr' }, 'metric')).toBe('Hidden')
  })

  it('has a label for every rule in the catalogue', () => {
    for (const i of CATALOG) expect(unlockLabel(i.unlock, 'metric'), i.id).toMatch(/^[A-Z]/)
  })
})
