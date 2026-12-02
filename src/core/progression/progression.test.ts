import { describe, expect, it } from 'vitest'
import { addDays, dateKey, dateKeyToMs } from '../workout/schedule'
import { levelsOf, type Levels } from './bands'
import { DECAY_PER_DAY, foldProgression, GRACE_DAYS, levelsOn, raise, rescale, scoringFtp, type ProgressionRide } from './progression'

const DAY0 = dateKeyToMs('2026-03-02') + 18 * 3_600_000 // an evening ride
const at = (day: number) => DAY0 + day * 86_400_000
const ftp = [{ date: at(-30), ftpW: 250 }]

let n = 0
const ride = (day: number, levels: Partial<Levels>, over: Partial<ProgressionRide> = {}): ProgressionRide => ({
  id: `r${n++}`,
  startedAt: at(day),
  name: 'Ride',
  kind: 'workout',
  ftpW: 250,
  levels: { ...levelsOf(0), ...levels },
  planned: null,
  ...over,
})

describe('scoringFtp', () => {
  const hist = [{ date: at(10), ftpW: 240 }]
  it('uses the snapshot once an FTP was set', () => {
    expect(scoringFtp(at(20), 260, hist)).toBe(260)
  })
  it('borrows the first FTP for rides shortly before it', () => {
    expect(scoringFtp(at(-60), 200, hist)).toBe(240)
  })
  it('leaves out rides long before any FTP, or with no FTP at all', () => {
    expect(scoringFtp(at(-100), 200, hist)).toBeNull()
    expect(scoringFtp(at(20), 200, [])).toBeNull()
  })
})

describe('raise', () => {
  it('closes a small gap, half a big one, at least 1.2 and at most 2.5', () => {
    expect(raise(3, 3.5, false)).toBeCloseTo(3.5)
    expect(raise(3, 5, false)).toBeCloseTo(4.2)
    expect(raise(2, 6, false)).toBeCloseTo(4)
    expect(raise(1, 9, false)).toBeCloseTo(3.5)
    expect(raise(3, 5, true)).toBeCloseTo(3.6)
    expect(raise(4, 3, false)).toBe(4)
  })
})

describe('rescale', () => {
  it('lowers a level at a higher FTP and raises it at a lower one, never below 1 or above 10', () => {
    expect(rescale(5, 'threshold', 250, 275)).toBeCloseTo(1 + 4 * (250 / 275) ** 4, 5)
    expect(rescale(5, 'threshold', 275, 250)).toBeCloseTo(1 + 4 * (275 / 250) ** 4, 5)
    expect(rescale(1, 'threshold', 200, 300)).toBe(1)
    expect(rescale(9, 'threshold', 300, 200)).toBe(10)
    expect(rescale(4, 'endurance', 250, 250)).toBe(4)
    expect(rescale(4, 'endurance', 0, 250)).toBe(4)
  })
})

describe('foldProgression', () => {
  it('starts at 1 with no rides', () => {
    const s = foldProgression({ rides: [], ftpHistory: ftp, now: at(0) })
    expect(s.levels).toEqual(levelsOf(1))
    expect(s.ftpW).toBe(250)
  })

  it('climbs with rides above your level and holds with rides below', () => {
    const s = foldProgression({ rides: [ride(0, { threshold: 5.5 }), ride(2, { threshold: 5.5 }), ride(4, { threshold: 5.5 }), ride(6, { threshold: 3 })], ftpHistory: ftp, now: at(7) })
    expect(s.levels.threshold).toBeCloseTo(5.5, 5)
    expect(s.contributions).toHaveLength(4)
    expect(s.contributions[0]!.after.threshold).toBeCloseTo(3.25)
    expect(s.contributions[3]!.after.threshold).toBe(s.contributions[3]!.before.threshold)
  })

  it('halves the gain for a ride rated RPE 9 or more, or one that felt poor, and says which', () => {
    const s = foldProgression({ rides: [ride(0, { vo2max: 3 }, { rpe: 9 })], ftpHistory: ftp, now: at(1) })
    expect(s.levels.vo2max).toBeCloseTo(1.6)
    expect(s.contributions[0]!.halved).toBe('rpe')
    const poor = foldProgression({ rides: [ride(0, { vo2max: 3 }, { feel: 2 })], ftpHistory: ftp, now: at(1) })
    expect(poor.levels.vo2max).toBeCloseTo(1.6)
    expect(poor.contributions[0]!.halved).toBe('feel')
    const fine = foldProgression({ rides: [ride(0, { vo2max: 3 }, { rpe: 7, feel: 4 })], ftpHistory: ftp, now: at(1) })
    expect(fine.contributions[0]!.halved).toBeNull()
  })

  it('never raises levels from an FTP test', () => {
    const s = foldProgression({ rides: [ride(0, { vo2max: 6, anaerobic: 5 }, { kind: 'ftp-test' })], ftpHistory: ftp, now: at(1) })
    expect(s.levels).toEqual(levelsOf(1))
    expect(s.contributions[0]!.counts).toBe(false)
  })

  it('costs 0.2 for missing a planned workout by more than a level', () => {
    const planned = { primary: 'threshold' as const, levels: { ...levelsOf(0), threshold: 5 } }
    const rides = [ride(0, { threshold: 4 }), ride(1, { threshold: 2 }, { planned })]
    const s = foldProgression({ rides, ftpHistory: ftp, now: at(2) })
    expect(s.contributions[1]!.missed).toBe('threshold')
    expect(s.levels.threshold).toBeCloseTo(2.3) // 1 → 2.5, then −0.2
  })

  it('lowers levels when FTP rises, raises them when it falls, and undoes a corrected typo', () => {
    const rides = [ride(0, { threshold: 5.5, endurance: 4 })]
    const up = foldProgression({ rides, ftpHistory: [...ftp, { date: at(3), ftpW: 262.5 }], now: at(4) })
    expect(up.levels.threshold).toBeCloseTo(1 + 2.25 * (250 / 262.5) ** 4, 5)
    expect(up.levels.endurance).toBeCloseTo(1 + 1.5 * (250 / 262.5), 5)
    const down = foldProgression({ rides, ftpHistory: [...ftp, { date: at(3), ftpW: 230 }], now: at(4) })
    expect(down.levels.threshold).toBeCloseTo(1 + 2.25 * (250 / 230) ** 4, 5)
    expect(down.levels.endurance).toBeCloseTo(1 + 1.5 * (250 / 230), 5)
    const typo = foldProgression({ rides, ftpHistory: [...ftp, { date: at(2), ftpW: 300 }, { date: at(3), ftpW: 250 }, { date: at(4), ftpW: 300 }], now: at(5) })
    expect(typo.levels.threshold).toBeCloseTo(1 + 2.25 * (250 / 300) ** 4, 5)
    const back = foldProgression({ rides, ftpHistory: [...ftp, { date: at(2), ftpW: 300 }, { date: at(3), ftpW: 250 }], now: at(4) })
    expect(back.levels.threshold).toBeCloseTo(3.25, 5)
  })

  it('rescales on every FTP change, from the FTP each level was earned at', () => {
    // 275 W, then ill (240 W), then part way back (260 W)
    const hist = [{ date: at(-30), ftpW: 275 }, { date: at(3), ftpW: 240 }, { date: at(8), ftpW: 260 }]
    const rides = [ride(0, { threshold: 5.5 }, { ftpW: 275 }), ride(5, { threshold: 7 }, { ftpW: 240 })]
    const s = foldProgression({ rides, ftpHistory: hist, now: at(9) })
    // the first ride's 3.25, earned at 275 W, reads higher at 240 W
    const at240 = 1 + 2.25 * (275 / 240) ** 4
    expect(s.contributions[1]!.before.threshold).toBeCloseTo(at240, 5)
    // the second ride raises it at 240 W, and the climb to 260 W scales that down
    const earned = raise(at240, 7, false)
    expect(s.contributions[1]!.after.threshold).toBeCloseTo(earned, 5)
    expect(s.levels.threshold).toBeCloseTo(1 + (earned - 1) * (240 / 260) ** 4, 5)
    expect(levelsOn(s, dateKey(at(7))).threshold).toBeCloseTo(earned, 5)
    // levels no ride touched keep the start value at any FTP
    expect(s.levels.vo2max).toBe(1)
  })

  it('comes back to the same level when FTP returns, even after a drop that hit the top of the scale', () => {
    const rides = [0, 1, 2, 3].map((d) => ride(d, { threshold: 10 }, { ftpW: 300 }))
    const hist = [{ date: at(-30), ftpW: 300 }, { date: at(5), ftpW: 250 }, { date: at(7), ftpW: 300 }]
    const s = foldProgression({ rides, ftpHistory: hist, now: at(8) })
    const peak = s.contributions[3]!.after.threshold
    expect(peak).toBeCloseTo(9.2, 5)
    expect(levelsOn(s, dateKey(at(6))).threshold).toBe(10)
    expect(s.levels.threshold).toBeCloseTo(peak, 5)
  })

  describe('keeps the part above 10 when a lower FTP pushes a level past the top, through slipping and misses', () => {
    const T = DECAY_PER_DAY.threshold
    // the threshold level at `toW` for one earned at `fromW`, not held to the scale
    const read = (level: number, fromW: number, toW: number) => 1 + (level - 1) * (fromW / toW) ** 4
    // three threshold rides at 300 W take it 1 → 3.5 → 6 → 8; it starts to slip on day 16
    const toEight = [0, 1, 2].map((d) => ride(d, { threshold: 10 }, { ftpW: 300 }))
    const at300 = { date: at(-30), ftpW: 300 }

    it('undoes a mistyped FTP corrected the next day, while the level slips', () => {
      const hist = [at300, { date: at(20), ftpW: 200 }, { date: at(21), ftpW: 300 }]
      const s = foldProgression({ rides: toEight, ftpHistory: hist, now: at(21) })
      // days 16-19 slip at 300 W, day 20 at 200 W (where it reads 36), day 21 at 300 W again
      const want = read(read(8 - 4 * T, 300, 200) - T, 200, 300) - T
      expect(s.levels.threshold).toBeCloseTo(want, 5)
      const clean = foldProgression({ rides: toEight, ftpHistory: [at300], now: at(21) })
      expect(clean.levels.threshold).toBeCloseTo(8 - 6 * T, 5)
      // within one day's slip of never having had the typo (not 1.8)
      expect(Math.abs(s.levels.threshold - clean.levels.threshold)).toBeLessThan(T)
    })

    it('comes back after a 20-day dip from 300 to 250 W', () => {
      const hist = [at300, { date: at(10), ftpW: 250 }, { date: at(30), ftpW: 300 }]
      const s = foldProgression({ rides: toEight, ftpHistory: hist, now: at(30) })
      // shown as 10 through the dip; days 16-29 slip at 250 W, day 30 at 300 W
      expect(levelsOn(s, dateKey(at(20))).threshold).toBe(10)
      const want = read(read(8, 300, 250) - 14 * T, 250, 300) - T
      expect(s.levels.threshold).toBeCloseTo(want, 5)
      expect(s.levels.threshold).toBeGreaterThan(7.5)
    })

    it('loses only a day of slipping to a one-day lower FTP entry', () => {
      // 1 → 3.5 → 6 → 6.7
      const rides = [ride(0, { threshold: 10 }, { ftpW: 300 }), ride(1, { threshold: 9.9 }, { ftpW: 300 }), ride(2, { threshold: 6.7 }, { ftpW: 300 })]
      const hist = [at300, { date: at(20), ftpW: 250 }, { date: at(21), ftpW: 300 }]
      const s = foldProgression({ rides, ftpHistory: hist, now: at(25) })
      expect(s.contributions[2]!.after.threshold).toBeCloseTo(6.7, 5)
      expect(read(6.7 - 4 * T, 300, 250)).toBeGreaterThan(10) // the clamp would have bitten
      const want = read(read(6.7 - 4 * T, 300, 250) - T, 250, 300) - 5 * T
      expect(s.levels.threshold).toBeCloseTo(want, 5)
    })

    it('takes a missed workout’s 0.2 off the level as it reads at the lower FTP, not off the 10 shown', () => {
      const planned = { primary: 'threshold' as const, levels: { ...levelsOf(0), threshold: 10 } }
      const hist = [at300, { date: at(5), ftpW: 250 }, { date: at(7), ftpW: 300 }]
      const rides = [...toEight, ride(6, { threshold: 2 }, { ftpW: 250, planned })]
      const s = foldProgression({ rides, ftpHistory: hist, now: at(7) })
      expect(s.contributions[3]!.missed).toBe('threshold')
      expect(s.contributions[3]!.before.threshold).toBe(10)
      expect(s.levels.threshold).toBeCloseTo(read(read(8, 300, 250) - 0.2, 250, 300), 5)
      expect(s.levels.threshold).toBeGreaterThan(7.8)
    })
  })

  it('compares a ride with your level at the FTP it was scored at', () => {
    // scored at 300 W while the history says 250 W: the level from 250 W reads lower at 300 W
    const rides = [ride(0, { threshold: 5.5 }), ride(1, { threshold: 2.5 }, { ftpW: 300 })]
    const s = foldProgression({ rides, ftpHistory: ftp, now: at(2) })
    expect(s.contributions[1]!.before.threshold).toBeCloseTo(1 + 2.25 * (250 / 300) ** 4, 5)
  })

  it('slips after the grace period, faster for VO2 max than endurance, never below 1', () => {
    const rides = [ride(0, { endurance: 4, vo2max: 4 }), ride(1, { endurance: 4, vo2max: 4 })]
    const fresh = foldProgression({ rides, ftpHistory: ftp, now: at(1 + GRACE_DAYS - 1) })
    const e0 = fresh.levels.endurance
    const v0 = fresh.levels.vo2max
    expect(fresh.graceDays.vo2max).toBe(1)
    const later = foldProgression({ rides, ftpHistory: ftp, now: at(1 + GRACE_DAYS + 9) })
    expect(later.levels.endurance).toBeCloseTo(e0 - 10 * DECAY_PER_DAY.endurance, 5)
    expect(later.levels.vo2max).toBeCloseTo(v0 - 10 * DECAY_PER_DAY.vo2max, 5)
    expect(later.graceDays.vo2max).toBeLessThan(0)
    const years = foldProgression({ rides, ftpHistory: ftp, now: at(800) })
    expect(years.levels.vo2max).toBe(1)
  })

  it('keeps a level from slipping with rides close below it', () => {
    // ride 0 takes threshold from 1 to 3
    const rides = [ride(0, { threshold: 5 }), ...Array.from({ length: 6 }, (_, i) => ride(10 + i * 10, { threshold: 2.4 }))]
    const s = foldProgression({ rides, ftpHistory: ftp, now: at(70) })
    expect(s.levels.threshold).toBeLessThan(2.9)
    const kept = foldProgression({ rides: [ride(0, { threshold: 5 }), ...Array.from({ length: 6 }, (_, i) => ride(10 + i * 10, { threshold: 2.9 }))], ftpHistory: ftp, now: at(70) })
    expect(kept.levels.threshold).toBeCloseTo(3, 5)
  })

  it('keeps a daily history to today and reads levels on a past day', () => {
    const s = foldProgression({ rides: [ride(0, { tempo: 3 }), ride(5, { tempo: 4 })], ftpHistory: ftp, now: at(9) })
    expect(s.history).toHaveLength(10)
    expect(s.history[0]!.date).toBe(dateKey(at(0)))
    expect(levelsOn(s, dateKey(at(3))).tempo).toBeCloseTo(2.2)
    expect(levelsOn(s, addDays(dateKey(at(0)), -1)).tempo).toBe(1)
  })
})
