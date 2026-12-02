import { describe, expect, it } from 'vitest'
import { levelsOf } from './bands'
import { productiveWorkouts, progressionOverview, type ProgressionFacts } from './overview'

const base: ProgressionFacts = {
  levels: { ...levelsOf(1), threshold: 4.2, endurance: 3, sweetSpot: 3.5 },
  levels28dAgo: { ...levelsOf(1), threshold: 3, endurance: 3, sweetSpot: 3.4 },
  graceDays: levelsOf(10),
  scored: 12,
  riderType: 'climber',
  workouts: [
    { name: 'Threshold 2×20', primary: 'threshold', level: 5.5 },
    { name: 'Threshold 2×15', primary: 'threshold', level: 3.9 },
    { name: 'Tempo 2×20', primary: 'tempo', level: 1.6 },
    { name: 'Tempo 3×15', primary: 'tempo', level: 4 },
  ],
}

describe('progressionOverview', () => {
  it('nudges when nothing counts yet', () => {
    expect(progressionOverview({ ...base, scored: 0 })).toMatch(/No rides count/)
  })

  it('reads strongest, weakest, gains, rider type and a suggestion', () => {
    const t = progressionOverview(base)
    expect(t).toMatch(/strongest category is threshold at 4\.2/)
    expect(t).toMatch(/gained most in threshold \(\+1\.2\)/)
    expect(t).toMatch(/a climber/)
    expect(t).toMatch(/To raise tempo, try Tempo 2×20/)
    expect(t).not.toContain('!')
  })

  it('warns about slipping levels', () => {
    expect(progressionOverview({ ...base, graceDays: { ...levelsOf(10), threshold: -2 } })).toMatch(/Threshold is slipping/)
    expect(progressionOverview({ ...base, graceDays: { ...levelsOf(10), threshold: 2 } })).toMatch(/Threshold will start to slip/)
  })
})

describe('productiveWorkouts', () => {
  it('keeps workouts up to a level above yours', () => {
    expect(productiveWorkouts(base, 'threshold')).toEqual([])
    expect(productiveWorkouts({ ...base, levels: { ...base.levels, threshold: 4.8 } }, 'threshold')).toEqual(['Threshold 2×20'])
  })
})
