import { describe, expect, it } from 'vitest'
import { DEFAULT_KOKORO_VOICE, KOKORO_VOICES, kokoroSpeed, kokoroVoice, resolveNaturalVoice } from './kokoro-voices'

describe('the natural voice catalogue', () => {
  it('lists the 28 English voices once each', () => {
    expect(KOKORO_VOICES).toHaveLength(28)
    expect(new Set(KOKORO_VOICES.map((v) => v.id)).size).toBe(28)
    expect(kokoroVoice('bm_george')).toMatchObject({ name: 'George', accent: 'british', gender: 'male' })
    expect(kokoroVoice('zz_nope')).toBeNull()
  })
})

describe('resolveNaturalVoice', () => {
  it("uses the rider's pick, then the coach's, then the default", () => {
    expect(resolveNaturalVoice('af_bella', { naturalVoice: 'am_fenrir' })).toBe('af_bella')
    expect(resolveNaturalVoice(null, { naturalVoice: 'am_fenrir' })).toBe('am_fenrir')
    expect(resolveNaturalVoice(null, undefined)).toBe(DEFAULT_KOKORO_VOICE)
    expect(resolveNaturalVoice('not-a-voice', { naturalVoice: 'nope' })).toBe(DEFAULT_KOKORO_VOICE)
  })

  it('keeps a Mac voice for a coach that asked for one, unless the rider picked', () => {
    expect(resolveNaturalVoice(null, { naturalVoice: null })).toBeNull()
    expect(resolveNaturalVoice('am_puck', { naturalVoice: null })).toBe('am_puck')
  })
})

describe('kokoroSpeed', () => {
  it("multiplies the rider's speed by the coach's, within what still sounds like speech", () => {
    expect(kokoroSpeed(1.05, { rate: 1.15 })).toBe(1.21)
    expect(kokoroSpeed(1, undefined)).toBe(1)
    expect(kokoroSpeed(1.6, { rate: 1.3 })).toBe(1.5)
    expect(kokoroSpeed(0.6, { rate: 0.85 })).toBe(0.7)
  })
})
