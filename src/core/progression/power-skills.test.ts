import { describe, expect, it } from 'vitest'
import { powerSkills, riderType, SKILL_ORDER, skillsWeightKg, tierFloors, tierName, tierPosition, type SkillRide } from './power-skills'
import { STANDARDS, tableRow } from './standards'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 1)

/** A ride whose mean-max power is a fixed table row for this sex at every duration. */
const rideAtRow = (row: number, daysAgo: number, weightKg = 70): SkillRide => ({
  startedAt: NOW - daysAgo * DAY,
  weightKg,
  mmp: SKILL_ORDER.map((d) => ({ durationS: d, watts: Math.round(rowWkg(row, d) * weightKg) })),
})
const rowWkg = (row: number, d: number) => {
  // interpolate the row the same way the tiers are
  const anchors = [5, 60, 300, 3600]
  const v = tableRow('male', row)
  const x = Math.log(d)
  let k = 0
  while (k < 2 && x > Math.log(anchors[k + 1]!)) k++
  const f = (x - Math.log(anchors[k]!)) / (Math.log(anchors[k + 1]!) - Math.log(anchors[k]!))
  return v[k]! + (v[k + 1]! - v[k]!) * f
}

describe('tierFloors and tierPosition', () => {
  it('match the table at the anchors', () => {
    expect(tierFloors(60, 'male')).toEqual(STANDARDS.male.floors.map((r) => r[1]))
    expect(tierFloors(3600, 'female')).toEqual(STANDARDS.female.floors.map((r) => r[3]))
  })

  it('places W/kg on the rings', () => {
    const floors = tierFloors(300, 'male')
    expect(tierPosition(300, floors[0]!, 'male')).toBeCloseTo(1)
    expect(tierPosition(300, floors[3]!, 'male')).toBeCloseTo(4)
    expect(tierPosition(300, floors[0]! / 2, 'male')).toBeCloseTo(0.5)
    expect(tierPosition(300, 50, 'male')).toBe(8)
  })

  it('names tiers', () => {
    expect(tierName(4.5, 'male')).toBe('Good')
    expect(tierName(8, 'male')).toBe('World class')
    expect(tierName(0.4, 'male')).toBe('Below untrained')
  })
})

describe('powerSkills', () => {
  it('takes the best W/kg recent and all time, by each ride’s own weight', () => {
    const old = rideAtRow(20, 200) // strong, long ago
    const recent = rideAtRow(35, 10) // weaker, recent
    const p = powerSkills({ rides: [old, recent], sex: 'male', now: NOW })
    const fiveMin = p.durations.find((d) => d.durationS === 300)!
    expect(fiveMin.allTime!.startedAt).toBe(old.startedAt)
    expect(fiveMin.recent!.startedAt).toBe(recent.startedAt)
    expect(fiveMin.allTimeTier!).toBeGreaterThan(fiveMin.recentTier!)
    expect(p.skills.climb.recent).not.toBeNull()
  })

  it('skips rides without a weight and leaves missing durations empty', () => {
    const p = powerSkills({ rides: [{ startedAt: NOW, weightKg: 0, mmp: [{ durationS: 300, watts: 300 }] }], sex: 'male', now: NOW })
    expect(p.durations.every((d) => d.allTime === null)).toBe(true)
    expect(p.skills.sprint.allTime).toBeNull()
  })
})

describe('riderType', () => {
  it('is an all-rounder for an even profile and a sprinter for a peaky one', () => {
    expect(riderType(powerSkills({ rides: [rideAtRow(30, 5)], sex: 'male', now: NOW }))).toBe('all-rounder')
    const peaky: SkillRide = {
      startedAt: NOW - DAY,
      weightKg: 70,
      mmp: SKILL_ORDER.map((d) => ({ durationS: d, watts: Math.round(rowWkg(d <= 60 ? 5 : 45, d) * 70) })),
    }
    expect(riderType(powerSkills({ rides: [peaky], sex: 'male', now: NOW }))).toBe('sprinter')
  })
})

describe('skillsWeightKg', () => {
  const set = [{ date: NOW - 10 * DAY, weightKg: 68 }]
  it('uses the ride’s snapshot once the rider had set a weight', () => {
    expect(skillsWeightKg(NOW, 70, set)).toBe(70)
  })
  it('borrows the first weight set for rides shortly before it', () => {
    expect(skillsWeightKg(NOW - 60 * DAY, 75, set)).toBe(68)
  })
  it('leaves out rides long before any weight was set, or with none set at all', () => {
    expect(skillsWeightKg(NOW - 120 * DAY, 75, set)).toBeNull()
    expect(skillsWeightKg(NOW, 75, [])).toBeNull()
    expect(skillsWeightKg(NOW, 75, [{ date: NOW - DAY, weightKg: 0 }])).toBeNull()
  })
})
