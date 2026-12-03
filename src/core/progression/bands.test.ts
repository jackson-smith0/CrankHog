import { describe, expect, it } from 'vitest'
import { COGGAN_POWER } from '../metrics/zones'
import { BANDS, bandOf, CATEGORIES, CATEGORY_LABEL, levelsOf, mapLevels } from './bands'

describe('progression bands', () => {
  it('are contiguous from 56 % FTP up, with an open top band', () => {
    CATEGORIES.forEach((c, i) => {
      const next = CATEGORIES[i + 1]
      if (next) expect(BANDS[c].hi).toBe(BANDS[next].lo)
      else expect(BANDS[c].hi).toBeNull()
    })
    expect(BANDS.endurance.lo).toBe(0.56)
  })

  it('share their outer edges with the Coggan zones', () => {
    const z = (id: number) => COGGAN_POWER.zones.find((x) => x.id === id)!
    expect(BANDS.endurance).toEqual({ lo: z(2).lo, hi: z(2).hi })
    expect(BANDS.vo2max).toEqual({ lo: z(5).lo, hi: z(5).hi })
    expect(BANDS.anaerobic).toEqual({ lo: z(6).lo, hi: z(6).hi })
    expect(BANDS.sprint.lo).toBe(z(7).lo)
    expect(BANDS.tempo.lo).toBe(z(3).lo)
    expect(BANDS.threshold.hi).toBe(z(4).hi)
  })

  it.each([
    [0.3, null],
    [0.559, null],
    [0.56, 'endurance'],
    [0.8, 'tempo'],
    [0.88, 'sweetSpot'],
    [0.94, 'sweetSpot'],
    [0.95, 'threshold'],
    [1.05, 'threshold'],
    [1.1, 'vo2max'],
    [1.3, 'anaerobic'],
    [1.51, 'sprint'],
    [3, 'sprint'],
  ] as const)('%s FTP is %s', (f, c) => {
    expect(bandOf(f)).toBe(c)
  })

  it('labels every category in sentence case', () => {
    for (const c of CATEGORIES) expect(CATEGORY_LABEL[c]).toMatch(/^[A-Z][a-z0-9 ]*$|^VO2 max$/)
  })

  it('builds and maps records', () => {
    expect(levelsOf(2).threshold).toBe(2)
    expect(mapLevels((c) => CATEGORIES.indexOf(c)).sprint).toBe(6)
  })
})
