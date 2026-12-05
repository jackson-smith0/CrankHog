import { describe, expect, it } from 'vitest'
import { cleanOptional, cleanText, hasBlockedWords } from './filter'
import { agreedToTerms, answerTerms, COMMUNITY_TERMS, COMMUNITY_TERMS_VERSION, shouldAskTerms, type TermsPrefs } from './safety'
import { activityFromRide } from './activity'
import { DEFAULT_SHARE, sharedRide } from './share'
import type { RideSummary } from '../ride/types'

// The listed words are ROT13 here too, like the list (filter.ts says how to read them).
const w = (s: string) => s.replace(/[a-z]/gi, (c) => String.fromCharCode(((c.toLowerCase().charCodeAt(0) - 97 + 13) % 26) + (c === c.toUpperCase() ? 65 : 97)))

describe('the Community word filter', () => {
  it('finds listed words in any case, with common letter swaps, stretched letters and endings', () => {
    for (const text of [
      `what the ${w('shpx')}`,
      w('SHPX'),
      w('Shpxvat') + ' hill',
      w('fu1g') + ' legs',
      w('fuvggl') + ' weather',
      w('shhhhpx'),
      `you ${w('phag')}`,
      w('zbgureshpxre'),
      `${w('xvyy')}  ${w('lbhefrys')}`,
      `${w('xvyy')}, ${w('lbhefrys')}`,
      w('ovgpurf'),
      w('encrq'),
    ]) {
      expect(hasBlockedWords(text), text).toBe(true)
    }
  })

  it('reads accents as plain letters', () => {
    expect(hasBlockedWords(w('shpx').replace('u', 'ü'))).toBe(true)
  })

  it('leaves innocent words and places alone', () => {
    for (const text of [
      'Scunthorpe loop',
      'Hard class tonight',
      'Cockpit set up for the TT',
      'Reading Dickens on the rest day',
      'My therapist says rest',
      'Grapes and shiitake at the café stop',
      'Wankel engine noises from the trainer',
      "Offa's Dyke ride",
      'Coon Rapids crit',
      'Blue tits at the feeder',
      'Cumulative fatigue',
      'Tandem drum retarder',
      'Pakistan tour',
      'Skyscraper repeats',
      'Assessment ride, spicy finish',
      'Documents for the race',
      '',
    ]) {
      expect(hasBlockedWords(text), text).toBe(false)
      expect(cleanText(text)).toBe(text)
    }
  })

  it('masks each listed word letter by letter, and keeps everything else', () => {
    expect(cleanText(`Great ride, ${w('shpxvat')} windy`)).toBe('Great ride, ******* windy')
    expect(cleanText(`${w('Fuvg')}! Again? ${w('fuvg')}.`)).toBe('****! Again? ****.')
    expect(cleanText(`${w('xvyy')} ${w('lbhefrys')} now`)).toBe('**** ******** now')
  })

  it('keeps emoji and other wide characters where they were', () => {
    expect(cleanText(`🚴 ${w('fuvg')} 🚴`)).toBe('🚴 **** 🚴')
  })

  it('passes undefined and null through', () => {
    expect(cleanOptional(undefined)).toBeUndefined()
    expect(cleanOptional(null)).toBeNull()
    expect(cleanOptional(w('fuvg'))).toBe('****')
  })
})

describe('what friends see is filtered', () => {
  const ride = {
    id: 'r1',
    name: `${w('Fuvggl')} intervals`,
    kind: 'workout',
    startedAt: 1,
    movingS: 3600,
    workoutName: `${w('shpx')} this`,
    notes: `Legs felt ${w('fuvg')}`,
    debrief: `You rode like a ${w('ovgpu')}.`,
    laps: [],
    hrZonesS: [],
    athlete: { ftpW: 250, weightKg: 80 },
  } as unknown as RideSummary

  it('masks the title on the feed card', () => {
    expect(activityFromRide(ride, null).name).toBe('****** intervals')
  })

  it('masks the title, workout name, notes and debrief on the ride page, and leaves the rider’s own copy alone', () => {
    const shared = sharedRide(ride, DEFAULT_SHARE)!
    expect(shared).toEqual(expect.objectContaining({ name: '****** intervals', workoutName: '**** this', notes: 'Legs felt ****', debrief: 'You rode like a *****.' }))
    expect(ride.notes).toBe(`Legs felt ${w('fuvg')}`)
  })
})

describe('the Community terms', () => {
  it('count as agreed only for the current version', () => {
    expect(agreedToTerms(COMMUNITY_TERMS_VERSION)).toBe(true)
    expect(agreedToTerms('2020-01-01')).toBe(false)
    expect(agreedToTerms(null)).toBe(false)
    expect(agreedToTerms(undefined)).toBe(false)
  })

  const prefs = (p: Partial<TermsPrefs> = {}): TermsPrefs => ({ shareRides: true, termsAgreed: null, termsAsked: null, sharingPaused: false, ...p })
  const V = COMMUNITY_TERMS_VERSION

  it('are put once to a rider who hasn’t agreed, and again only when they change', () => {
    expect(shouldAskTerms(prefs())).toBe(true)
    expect(shouldAskTerms(prefs({ termsAgreed: V }))).toBe(false)
    expect(shouldAskTerms(prefs({ termsAsked: V }))).toBe(false) // said "Not now": the Community page asks from here
    expect(shouldAskTerms(prefs({ termsAgreed: '2020-01-01', termsAsked: '2020-01-01' }))).toBe(true)
  })

  it('"Not now" stops sharing, and agreeing later starts it again', () => {
    const notNow = answerTerms(prefs(), false)
    expect(notNow).toEqual({ shareRides: false, termsAgreed: null, termsAsked: V, sharingPaused: true })
    expect(answerTerms(notNow, true)).toEqual({ shareRides: true, termsAgreed: V, termsAsked: V, sharingPaused: false })
  })

  it('leaves sharing off for a rider who had turned it off themselves', () => {
    const notNow = answerTerms(prefs({ shareRides: false }), false)
    expect(notNow).toEqual(expect.objectContaining({ shareRides: false, sharingPaused: false }))
    expect(answerTerms(notNow, true)).toEqual(expect.objectContaining({ shareRides: false, termsAgreed: V }))
  })

  it('agreeing straight away (or at sign-up) keeps sharing as it was and asks no more', () => {
    const agreed = answerTerms(prefs(), true)
    expect(agreed).toEqual({ shareRides: true, termsAgreed: V, termsAsked: V, sharingPaused: false })
    expect(shouldAskTerms(agreed)).toBe(false)
  })

  it('say zero tolerance, 24 hours and where to write, with no exclamation marks', () => {
    const all = COMMUNITY_TERMS.join(' ')
    expect(all).toMatch(/zero tolerance/)
    expect(all).toMatch(/24 hours/)
    expect(all).toMatch(/crankhogapp@gmail\.com/)
    expect(all).not.toMatch(/!/)
  })
})
