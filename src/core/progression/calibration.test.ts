// Keeps the scorer honest against the built-in library: each workout lands in
// its own category, at a level that matches how hard it is. If a constant in
// score.ts changes, these ranges say whether the change was sane.

import { describe, expect, it } from 'vitest'
import { BUILTIN_WORKOUTS } from '../workout/builtins'
import { parseIntervalsText } from '../workout/io/intervals-text'
import type { Workout } from '../workout/model'
import type { Category } from './bands'
import { workoutLevels } from './workout-levels'

const byName = (name: string): Workout => {
  const w = BUILTIN_WORKOUTS.find((x) => x.name === name)
  if (!w) throw new Error(`no built-in called ${name}`)
  return w
}
const synthetic = (text: string): Workout => parseIntervalsText(text, { id: 's', name: 's' }).workout

const TAG_OF: Record<Category, string[]> = {
  endurance: ['endurance', 'recovery', 'cadence'],
  tempo: ['tempo'],
  sweetSpot: ['sweet-spot'],
  threshold: ['threshold'],
  vo2max: ['vo2max'],
  anaerobic: ['anaerobic'],
  sprint: ['sprint', 'openers'],
}

describe('calibration against the built-in workouts', () => {
  it.each([
    ['Endurance 60', 'endurance', 1.4, 2.1],
    ['Endurance 120', 'endurance', 3.3, 4.2],
    ['Tempo 2×20', 'tempo', 3.5, 4.6],
    ['Sweet Spot 3×12', 'sweetSpot', 3.0, 4.0],
    ['Sweet Spot 2×20', 'sweetSpot', 4.5, 5.5],
    ['Threshold 3×10', 'threshold', 2.5, 3.5],
    ['Threshold 2×15', 'threshold', 3.4, 4.4],
    ['Threshold 2×20', 'threshold', 5.0, 6.0],
    ['VO2 Max 6×3', 'vo2max', 3.3, 4.3],
    ['VO2 Max 5×4', 'vo2max', 4.0, 5.0],
    ['Rønnestad-Style 30/15s 3×13', 'vo2max', 4.5, 5.5],
    ['Anaerobic 8×1', 'anaerobic', 3.8, 4.8],
    ['Sprints 6×15s', 'sprint', 3.6, 4.6],
  ] as const)('%s is %s %s–%s', (name, cat, lo, hi) => {
    const r = workoutLevels(byName(name), 250)
    expect(r.primary).toBe(cat)
    expect(r.levels[cat]).toBeGreaterThanOrEqual(lo)
    expect(r.levels[cat]).toBeLessThanOrEqual(hi)
  })

  it('scores a recovery spin as recovery', () => {
    expect(workoutLevels(byName('Recovery Spin 30'), 250).primary).toBeNull()
  })

  it('puts every serious built-in in a category it is tagged with', () => {
    const misses: string[] = []
    for (const w of BUILTIN_WORKOUTS) {
      if (w.tags.includes('fun') || w.tags.includes('recovery')) continue
      const { primary } = workoutLevels(w, 250)
      if (!primary || !TAG_OF[primary].some((t) => w.tags.includes(t))) misses.push(`${w.name}: ${primary}`)
    }
    expect(misses).toEqual([])
  })

  it('orders the threshold ladder', () => {
    const th = (n: string) => workoutLevels(byName(n), 250).levels.threshold
    expect(th('Threshold 3×10')).toBeLessThan(th('Threshold 2×15'))
    expect(th('Threshold 2×15')).toBeLessThan(th('Threshold 2×20'))
  })

  it('reaches the top of the scale only for very big days', () => {
    const lvl = (text: string, c: Category) => workoutLevels(synthetic(text), 250).levels[c]
    const threeBy20 = lvl('- 10m 60%\n3x\n- 20m 97.5%\n- 5m 55%\n- 10m 50%', 'threshold')
    expect(threeBy20).toBeGreaterThan(6.4)
    expect(threeBy20).toBeLessThan(7.6)
    const hour = lvl('- 10m 60%\n- 60m 97.5%\n- 10m 50%', 'threshold')
    expect(hour).toBeGreaterThan(8.5)
    expect(hour).toBeLessThanOrEqual(10)
    expect(lvl('- 300m 68%', 'endurance')).toBe(10)
  })
})
