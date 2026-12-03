import { describe, expect, it } from 'vitest'
import { levelsOf } from '@core/progression/bands'
import type { Contribution } from '@core/progression/progression'
import { contributionText, notCountedText } from './contribution-text'

const c = (over: Partial<Contribution>): Contribution => ({
  rideId: 'r',
  date: '2026-11-01',
  startedAt: 0,
  name: 'Ride',
  rideLevels: levelsOf(0),
  before: levelsOf(3),
  after: levelsOf(3),
  missed: null,
  halved: null,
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
    expect(contributionText(c({ halved: 'rpe', after: { ...levelsOf(3), tempo: 3.5 } }))).toMatch(/half credit, as you rated it RPE 9 or more/)
    expect(contributionText(c({ halved: 'feel', after: { ...levelsOf(3), tempo: 3.5 } }))).toMatch(/half credit, as it felt poor/)
    expect(contributionText(c({ halved: 'rpe' }))).not.toMatch(/half credit/)
  })
})

describe('notCountedText', () => {
  it('gives each reason a ride is left out its own words', () => {
    expect(notCountedText('no-ftp', false, false)).toMatch(/no FTP was set near this ride/)
    expect(notCountedText('no-streams', true, false)).toMatch(/none was saved with this ride/)
    expect(notCountedText('no-power', true, false)).toMatch(/has no readings/)
    expect(notCountedText('pending', true, false)).toBe('Not counted yet: being scored again.')
    expect(notCountedText('pending', false, false)).toBe('Not counted yet: waiting to be scored.')
    expect(notCountedText('awaiting-streams', false, true)).toMatch(/to sync/)
    expect(notCountedText('awaiting-streams', false, false)).toBe('Not counted yet: waiting to be scored.')
  })
  it('says nothing for a ride that counts, or one not known yet', () => {
    expect(notCountedText('counted', true, false)).toBeNull()
    expect(notCountedText(undefined, false, false)).toBeNull()
  })
  it('never blames the FTP for anything but a missing FTP', () => {
    for (const s of ['no-streams', 'no-power', 'pending', 'awaiting-streams'] as const) expect(notCountedText(s, true, true)).not.toMatch(/FTP was set/)
  })
})
