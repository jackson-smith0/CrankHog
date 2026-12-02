import { describe, expect, it } from 'vitest'
import { parseIntervalsText } from '../workout/io/intervals-text'
import type { Workout } from '../workout/model'
import { levelsOf } from './bands'
import { maxEffortFraction, primaryCategory, workoutFractions, workoutLevels } from './workout-levels'

const parse = (text: string): Workout => {
  const { workout, errors } = parseIntervalsText(text, { id: 't', name: 't' })
  expect(errors).toEqual([])
  return workout
}

describe('workoutFractions', () => {
  it('samples targets as fractions of FTP, null for free ride', () => {
    const w = parse('- 2s 50%\n- 2s freeride\n- 2s 100%')
    expect(workoutFractions(w, 200)).toEqual([0.5, 0.5, null, null, 1, 1])
  })

  it('reads watt targets against the FTP given', () => {
    const w = parse('- 2s 250w')
    expect(workoutFractions(w, 250)).toEqual([1, 1])
    expect(workoutFractions(w, 200)).toEqual([1.25, 1.25])
  })

  it('rejects a bad FTP', () => {
    expect(() => workoutFractions(parse('- 2s 50%'), 0)).toThrow(RangeError)
  })
})

describe('maxEffortFraction', () => {
  it('falls with effort length', () => {
    const ds = [10, 30, 120, 400, 900, 3600]
    const fs = ds.map(maxEffortFraction)
    for (let i = 1; i < fs.length; i++) expect(fs[i]!).toBeLessThan(fs[i - 1]!)
    expect(maxEffortFraction(15)).toBeGreaterThanOrEqual(1.51)
  })
})

describe('primaryCategory', () => {
  it('picks the hardest category within one level of the top', () => {
    expect(primaryCategory({ ...levelsOf(0), endurance: 1.5, sweetSpot: 5.4, threshold: 5.5 })).toBe('threshold')
    expect(primaryCategory({ ...levelsOf(0), endurance: 1.2, threshold: 0.9 })).toBe('threshold')
    expect(primaryCategory({ ...levelsOf(0), tempo: 5, threshold: 3 })).toBe('tempo')
  })
  it('is null for recovery', () => {
    expect(primaryCategory(levelsOf(0.1))).toBeNull()
  })
})

describe('workoutLevels', () => {
  it('does not depend on FTP for % targets', () => {
    const w = parse('- 10m 60%\n2x\n- 20m 97%\n- 5m 55%\n- 10m 50%')
    expect(workoutLevels(w, 200).levels).toEqual(workoutLevels(w, 320).levels)
    expect(workoutLevels(w, 200).primary).toBe('threshold')
  })
})
