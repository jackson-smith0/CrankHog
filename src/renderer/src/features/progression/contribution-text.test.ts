import { describe, expect, it } from 'vitest'
import { levelsOf } from '@core/progression/bands'
import type { Contribution } from '@core/progression/progression'
import { contributionText } from './contribution-text'

const c = (over: Partial<Contribution>): Contribution => ({
  rideId: 'r',
  date: '2026-11-01',
  startedAt: 0,
  name: 'Ride',
  rideLevels: levelsOf(0),
  before: levelsOf(3),
  after: levelsOf(3),
  missed: null,
  halved: false,
  counts: true,
  ...over,
})

describe('contributionText', () => {
  it('lists the levels a ride raised', () => {
    expect(contributionText(c({ after: { ...levelsOf(3), threshold: 3.6, vo2max: 4 } }))).toBe('Threshold 3.0 → 3.6; VO2 max 3.0 → 4.0')
  })
  it('says when a ride only held the levels', () => {
    expect(contributionText(c({}))).toBe('no change, but it kept them from slipping')
  })
  it('explains FTP tests, misses and half credit', () => {
    expect(contributionText(c({ counts: false }))).toMatch(/FTP test/)
    expect(contributionText(c({ missed: 'threshold', after: { ...levelsOf(3), threshold: 2.8 } }))).toMatch(/missed the planned threshold target/)
    expect(contributionText(c({ halved: true, after: { ...levelsOf(3), tempo: 3.5 } }))).toMatch(/half credit/)
  })
})
