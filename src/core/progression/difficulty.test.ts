import { describe, expect, it } from 'vitest'
import { levelsOf } from './bands'
import { difficulty, DIFFICULTY_HINT, DIFFICULTY_LABEL } from './difficulty'

describe('difficulty', () => {
  const rider = { ...levelsOf(1), threshold: 4 }
  it.each([
    [3, 'achievable'],
    [4, 'achievable'],
    [4.5, 'productive'],
    [5, 'productive'],
    [5.8, 'stretch'],
    [6.9, 'breakthrough'],
    [7.2, 'notRecommended'],
  ] as const)('threshold %s against level 4 is %s', (lvl, want) => {
    expect(difficulty('threshold', lvl, rider)).toBe(want)
  })

  it('calls a workout with no category recovery', () => {
    expect(difficulty(null, 0, rider)).toBe('recovery')
  })

  it('names the labels in CrankHog’s own words', () => {
    expect(Object.values(DIFFICULTY_LABEL)).toEqual(['Easy', 'Doable', 'Just right', 'Hard', 'Very hard', 'Too hard for now'])
  })

  it('has interface copy without exclamation marks', () => {
    for (const s of [...Object.values(DIFFICULTY_LABEL), ...Object.values(DIFFICULTY_HINT)]) expect(s).not.toContain('!')
  })
})
