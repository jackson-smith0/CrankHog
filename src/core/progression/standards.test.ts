import { describe, expect, it } from 'vitest'
import { STANDARD_ANCHORS_S, STANDARDS, tableRow, TIER_EXAMPLES, TIER_FLOOR_ROWS, TIER_NAMES } from './standards'

describe('power profile standards', () => {
  it('reproduces printed rows of the table', () => {
    // rows 7, 19 and 44 as printed (2 dp)
    const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 1))
    close(tableRow('male', 7), [22.14, 10.7, 6.88, 5.78])
    close(tableRow('male', 19), [18.87, 9.32, 5.64, 4.71])
    close(tableRow('male', 44), [12.08, 6.44, 3.05, 2.49])
    close(tableRow('female', 7), [17.91, 8.66, 5.96, 5.12])
    close(tableRow('female', 44), [9.94, 5.3, 2.54, 2.08])
  })

  it('has eight tiers with floors rising tier by tier', () => {
    expect(TIER_NAMES).toHaveLength(8)
    expect(TIER_EXAMPLES).toHaveLength(8)
    expect(TIER_FLOOR_ROWS).toHaveLength(8)
    for (const sex of ['male', 'female'] as const) {
      const f = STANDARDS[sex].floors
      for (let k = 1; k < f.length; k++) for (let a = 0; a < STANDARD_ANCHORS_S.length; a++) expect(f[k]![a]!).toBeGreaterThan(f[k - 1]![a]!)
    }
  })

  it('falls with duration and is at least as high for men', () => {
    for (const sex of ['male', 'female'] as const)
      for (const row of STANDARDS[sex].floors) for (let a = 1; a < row.length; a++) expect(row[a]!).toBeLessThan(row[a - 1]!)
    STANDARDS.male.floors.forEach((row, k) => row.forEach((v, a) => expect(v).toBeGreaterThanOrEqual(STANDARDS.female.floors[k]![a]!)))
  })
})
