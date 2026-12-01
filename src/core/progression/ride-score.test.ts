import { describe, expect, it } from 'vitest'
import { BUILTIN_WORKOUTS } from '../workout/builtins'
import { isStale, plannedLevels, scoreRide } from './ride-score'
import { SCORER_VERSION } from './score'

describe('scoreRide', () => {
  it('scores power in watts at the FTP given', () => {
    const power = [...Array<number>(600).fill(150), ...Array<number>(1200).fill(250), ...Array<number>(600).fill(120)]
    const row = scoreRide({ rideId: 'a', power, ftpW: 250 })
    expect(row.version).toBe(SCORER_VERSION)
    expect(row.score?.levels.threshold).toBeGreaterThan(1)
    expect(row.planned).toBeNull()
  })

  it('has no score without power', () => {
    expect(scoreRide({ rideId: 'a', power: new Float32Array([Number.NaN, Number.NaN]), ftpW: 250 }).score).toBeNull()
    expect(scoreRide({ rideId: 'a', power: null, ftpW: 250 }).score).toBeNull()
  })

  it('keeps the planned workout levels', () => {
    const w = BUILTIN_WORKOUTS.find((x) => x.name === 'Threshold 2×20')!
    const row = scoreRide({ rideId: 'a', power: [200], ftpW: 250, workoutJson: JSON.stringify(w) })
    expect(row.planned?.primary).toBe('threshold')
  })
})

describe('plannedLevels', () => {
  it('ignores missing or broken workout copies', () => {
    expect(plannedLevels(undefined, 250)).toBeNull()
    expect(plannedLevels('{not json', 250)).toBeNull()
    expect(plannedLevels('{"segments":3}', 250)).toBeNull()
  })
})

describe('isStale', () => {
  const row = scoreRide({ rideId: 'a', power: [100], ftpW: 250 })
  it('is stale when missing, from another scorer or another FTP', () => {
    expect(isStale(undefined, 250)).toBe(true)
    expect(isStale(row, 250)).toBe(false)
    expect(isStale(row, 260)).toBe(true)
    expect(isStale({ ...row, version: SCORER_VERSION - 1 }, 250)).toBe(true)
  })
})
