import { describe, expect, it } from 'vitest'
import { KOKORO_VOICES } from '@core/voice/kokoro-voices'
import { KOKORO_FILES, KOKORO_TOTAL_BYTES, KOKORO_VOICE_IDS, MODEL_FILE, PHONEMIZER_FILE } from './kokoro-files'

describe('the natural voices download', () => {
  it('brings every voice the app offers, and only those', () => {
    expect([...KOKORO_VOICE_IDS].sort()).toEqual(KOKORO_VOICES.map((v) => v.id).sort())
  })

  it('pins every file to one revision and a checksum', () => {
    for (const f of KOKORO_FILES) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(f.url).toMatch(/^https:\/\//)
      if (f.url.includes('huggingface.co')) expect(f.url).toContain('/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/')
    }
    expect(KOKORO_FILES.map((f) => f.path)).toEqual(expect.arrayContaining([MODEL_FILE, PHONEMIZER_FILE, 'voices/af_heart.bin']))
  })

  it('is about 180 MB', () => {
    expect(Math.round(KOKORO_TOTAL_BYTES / 1e6)).toBe(179)
  })
})
