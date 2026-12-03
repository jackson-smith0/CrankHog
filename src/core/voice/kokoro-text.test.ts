import { describe, expect, it } from 'vitest'
import { cleanForSpeech, fixPhonemes, KOKORO_MAX_TOKENS, normalizeText, phonemesFor, speechChunks, splitPunctuation, styleOffset, tokenize } from './kokoro-text'

describe('cleanForSpeech', () => {
  it('drops emoji and markdown an AI line can carry', () => {
    expect(cleanForSpeech('Push **harder** 🚴‍♂️🔥 now_')).toBe('Push harder now')
    expect(cleanForSpeech('# Heading\n- `code` ~~x~~')).toBe('Heading - code x')
  })

  it('keeps the punctuation that shapes the delivery', () => {
    expect(cleanForSpeech("Go! 250 watts... Don't stop?")).toBe("Go! 250 watts... Don't stop?")
  })
})

describe('normalizeText', () => {
  it('says numbers, money and times the way Kokoro expects', () => {
    expect(normalizeText('Keep it close to 1.0.')).toBe('Keep it close to 1 point 0.')
    expect(normalizeText('$4.50 at 6:30 in 1999')).toBe('4 dollars and 50 cents at 6 30 in 19 99')
    expect(normalizeText('Ride 3-5 times, 10,000 m')).toBe('Ride 3 to 5 times, 10000 m')
    expect(normalizeText('Mr. Smith and Dr. Jones')).toBe('Mister Smith and Doctor Jones')
  })
})

describe('splitPunctuation', () => {
  it('cuts words from the punctuation between them, keeping both', () => {
    expect(splitPunctuation('Go, now! Fast.')).toEqual([
      { text: 'Go', punct: false },
      { text: ', ', punct: true },
      { text: 'now', punct: false },
      { text: '! ', punct: true },
      { text: 'Fast', punct: false },
      { text: '.', punct: true },
    ])
  })
})

describe('phonemesFor', () => {
  it('sends only words to eSpeak, in the accent of the voice', async () => {
    const calls: [string, string][] = []
    const fake = async (t: string, lang: 'en-us' | 'en') => {
      calls.push([t, lang])
      return [t.toLowerCase()]
    }
    expect(await phonemesFor('Go, NOW!', true, fake)).toBe('go, now!')
    expect(calls).toEqual([
      ['Go', 'en-us'],
      ['NOW', 'en-us'],
    ])
    calls.length = 0
    await phonemesFor('Right.', false, fake)
    expect(calls).toEqual([['Right', 'en']])
  })
})

describe('fixPhonemes', () => {
  it("applies Kokoro's fix-ups", () => {
    expect(fixPhonemes('ɡrˈeɪt', true)).toBe('ɡɹˈeɪt')
    expect(fixPhonemes('nˈaɪnti', true)).toBe('nˈaɪndi')
    expect(fixPhonemes('nˈaɪnti', false)).toBe('nˈaɪnti')
  })
})

describe('tokenize', () => {
  it('pads both ends and drops what the model has no id for', () => {
    expect(tokenize('hˈi!')).toEqual([0, 50, 156, 51, 5, 0])
    expect(tokenize('h☃i')).toEqual([0, 50, 51, 0])
  })

  it('cuts a line to what the model takes', () => {
    expect(tokenize('a'.repeat(2000))).toHaveLength(KOKORO_MAX_TOKENS)
  })

  it('picks the style row for the phoneme count', () => {
    expect(styleOffset(2)).toBe(0)
    expect(styleOffset(12)).toBe(10 * 256)
    expect(styleOffset(KOKORO_MAX_TOKENS)).toBe(509 * 256)
  })
})

describe('speechChunks', () => {
  it('keeps a short line whole', () => {
    expect(speechChunks('Interval: 250 watts for 30 seconds.')).toEqual(['Interval: 250 watts for 30 seconds.'])
  })

  it('cuts at sentences, so the first one plays while the next is made', () => {
    expect(speechChunks('Here, in the half-light of the garage, a lone rider stirs. Let us watch quietly.')).toEqual([
      'Here, in the half-light of the garage, a lone rider stirs.',
      'Let us watch quietly.',
    ])
  })

  it('joins a short sentence to the next one', () => {
    expect(speechChunks('Go. Target 250 watts. Settle into it over the first 20 seconds.')).toEqual([
      'Go. Target 250 watts.',
      'Settle into it over the first 20 seconds.',
    ])
    expect(speechChunks('Go! Hold 250 watts for the next minute. Go!')).toEqual(['Go! Hold 250 watts for the next minute.', 'Go!'])
  })

  it('cuts a very long sentence at commas', () => {
    const long = Array.from({ length: 30 }, (_, i) => `part ${i} of a long thought`).join(', ') + '.'
    const chunks = speechChunks(long)
    expect(chunks.length).toBeGreaterThan(1)
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(280)
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(long)
  })

  it('says nothing for nothing', () => {
    expect(speechChunks('  🔥 ')).toEqual([])
  })
})
