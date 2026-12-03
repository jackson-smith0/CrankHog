import { describe, expect, it } from 'vitest'
import type { Sample } from '../metrics/sample'
import { levelFromEffective, scoreEffort, toFractions } from './score'

/** Builds a 1 Hz series from [seconds, fraction of FTP] blocks. */
const series = (...blocks: [number, Sample][]): Sample[] => blocks.flatMap(([s, v]) => Array.from({ length: s }, () => v))
const reps = (n: number, on: [number, Sample], off: [number, Sample]): [number, Sample][] =>
  Array.from({ length: n }, (_, i) => (i < n - 1 ? [on, off] : [on])).flat() as [number, Sample][]
const warm: [number, Sample] = [600, 0.6]
const easy: [number, Sample] = [600, 0.5]

describe('levelFromEffective', () => {
  it('is linear to 1, then logarithmic, capped at 10', () => {
    expect(levelFromEffective(0, 100)).toBe(0)
    expect(levelFromEffective(50, 100)).toBe(0.5)
    expect(levelFromEffective(100, 100)).toBe(1)
    expect(levelFromEffective(100 * Math.E, 100)).toBeCloseTo(4.6, 5)
    expect(levelFromEffective(1e9, 100)).toBe(10)
  })
})

describe('scoreEffort', () => {
  it('scores nothing for no power, and missing power is not zero', () => {
    const none = scoreEffort(series([3600, null]))
    expect(Object.values(none.levels).every((v) => v === 0)).toBe(true)
    expect(none.peak).toBeNull()
    expect(none.belowS).toBe(0)
    const zero = scoreEffort(series([60, 0]))
    expect(zero.belowS).toBe(60)
  })

  it('counts seconds in each band from the raw values', () => {
    const s = scoreEffort(series([100, 0.4], [200, 0.7], [50, 0.9], [30, 1.0], [20, 1.1], [10, 1.3], [5, 2], [10, null]))
    expect(s.belowS).toBe(100)
    expect(s.bandS).toEqual({ endurance: 200, tempo: 0, sweetSpot: 50, threshold: 30, vo2max: 20, anaerobic: 10, sprint: 5 })
    expect(s.peak).toBe(2)
  })

  it('rates 2×20 at threshold about 5.5', () => {
    const s = scoreEffort(series(warm, ...reps(2, [1200, 0.975], [300, 0.55]), easy))
    expect(s.levels.threshold).toBeGreaterThan(5)
    expect(s.levels.threshold).toBeLessThan(6)
    // harder work credits the bands below it too
    expect(s.levels.sweetSpot).toBeGreaterThan(4.5)
    expect(s.levels.vo2max).toBe(0)
  })

  it('rewards more reps, longer reps, shorter rests and more intensity', () => {
    const th = (...b: [number, Sample][]) => scoreEffort(series(warm, ...b, easy)).levels.threshold
    const base = th(...reps(3, [600, 0.97], [300, 0.55]))
    expect(th(...reps(4, [600, 0.97], [300, 0.55]))).toBeGreaterThan(base)
    expect(th(...reps(2, [900, 0.97], [300, 0.55]))).toBeGreaterThan(base * 0.99)
    expect(th(...reps(3, [600, 0.97], [120, 0.55]))).toBeGreaterThan(base)
    expect(th(...reps(3, [600, 1.03], [300, 0.55]))).toBeGreaterThan(base)
    // same total time, one long block beats short pieces
    expect(th([1800, 0.97])).toBeGreaterThan(base)
  })

  it('breaks an effort on a long dropout but bridges a short one', () => {
    const whole = scoreEffort(series(warm, [1200, 1.0], easy)).levels.threshold
    const blip = scoreEffort(series(warm, [600, 1.0], [3, null], [597, 1.0], easy)).levels.threshold
    const gap = scoreEffort(series(warm, [600, 1.0], [60, null], [540, 1.0], easy)).levels.threshold
    expect(blip).toBeCloseTo(whole, 0)
    expect(gap).toBeLessThan(whole - 0.5)
  })

  it('treats short-rest surges as VO2 max work, not anaerobic', () => {
    const s = scoreEffort(series(warm, ...reps(10, [30, 1.25], [30, 0.5]), easy))
    expect(s.levels.vo2max).toBeGreaterThan(s.levels.anaerobic)
    const a = scoreEffort(series(warm, ...reps(8, [60, 1.3], [180, 0.45]), easy))
    expect(a.levels.anaerobic).toBeGreaterThan(3.5)
  })

  it('scores endurance by steady hours, across short recoveries', () => {
    const two = scoreEffort(series([7200, 0.68])).levels.endurance
    expect(two).toBeGreaterThan(3.5)
    expect(two).toBeLessThan(4.6)
    expect(scoreEffort(series([18000, 0.68])).levels.endurance).toBe(10)
    const broken = scoreEffort(series(...reps(6, [1100, 0.68], [100, 0.5]))).levels.endurance
    expect(broken).toBeGreaterThan(3)
  })

  it('counts sprints and caps their credit at 20 s each', () => {
    const s = scoreEffort(series(warm, ...reps(6, [15, 2], [285, 0.45]), easy))
    expect(s.sprints).toBe(6)
    expect(s.levels.sprint).toBeGreaterThan(3.5)
    expect(s.levels.sprint).toBeLessThan(4.7)
  })
})

describe('toFractions', () => {
  it('divides by FTP and keeps missing as null', () => {
    expect(toFractions([250, null, Number.NaN, 0], 250)).toEqual([1, null, null, 0])
    expect(toFractions(new Float32Array([125, Number.NaN]), 250)).toEqual([0.5, null])
  })
})
