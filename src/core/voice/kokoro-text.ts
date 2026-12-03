// Text in, model input out, for Kokoro-82M (the natural coach voices).
//
// The pipeline is Kokoro's own: normalise the text (numbers, money, times,
// titles), cut it at punctuation, turn each piece into phonemes with eSpeak NG,
// fix up a few phonemes, then map every phoneme character to the model's
// vocabulary. The eSpeak step runs in the voice process (src/main/voices);
// everything around it is here, pure, so it is tested without a model.
//
// Normalisation and phoneme fix-ups are adapted from kokoro-js
// (github.com/hexgrad/kokoro, Apache-2.0); the vocabulary is the model's
// tokenizer.json (onnx-community/Kokoro-82M-v1.0-ONNX, Apache-2.0).

/** The model's phoneme vocabulary: one id per character. Id 0 ('$') pads both ends. */
export const KOKORO_VOCAB: Readonly<Record<string, number>> = {
  $: 0, ';': 1, ':': 2, ',': 3, '.': 4, '!': 5, '?': 6, '—': 9, '…': 10, '"': 11, '(': 12, ')': 13, '“': 14, '”': 15, ' ': 16,
  '̃': 17, ʣ: 18, ʥ: 19, ʦ: 20, ʨ: 21, ᵝ: 22, ꭧ: 23, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, ᵊ: 42,
  a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60,
  s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68, ɑ: 69, ɐ: 70, ɒ: 71, æ: 72, β: 75, ɔ: 76, ɕ: 77, ç: 78, ɖ: 80,
  ð: 81, ʤ: 82, ə: 83, ɚ: 85, ɛ: 86, ɜ: 87, ɟ: 90, ɡ: 92, ɥ: 99, ɨ: 101, ɪ: 102, ʝ: 103, ɯ: 110, ɰ: 111, ŋ: 112, ɳ: 113,
  ɲ: 114, ɴ: 115, ø: 116, ɸ: 118, θ: 119, œ: 120, ɹ: 123, ɾ: 125, ɻ: 126, ʁ: 128, ɽ: 129, ʂ: 130, ʃ: 131, ʈ: 132, ʧ: 133,
  ʊ: 135, ʋ: 136, ʌ: 138, ɣ: 139, ɤ: 140, χ: 142, ʎ: 143, ʒ: 147, ʔ: 148, ˈ: 156, ˌ: 157, ː: 158, ʰ: 162, ʲ: 164, '↓': 169,
  '→': 171, '↗': 172, '↘': 173, ᵻ: 177,
}

/** Token budget per call, padding included; the voice styles are indexed up to 509 phonemes. */
export const KOKORO_MAX_TOKENS = 512
export const KOKORO_SAMPLE_RATE = 24_000
/** Floats per style row in a voice file (one row per phoneme count). */
export const KOKORO_STYLE_DIM = 256

/** Things an AI-written line can carry that a voice should not try to read: emoji, markdown, stray symbols. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}(‍\p{Extended_Pictographic}|️)*/gu, ' ')
    .replace(/[*_~`#|<>[\]{}\\^]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitNum(m: string): string {
  if (m.includes('.')) return m
  if (m.includes(':')) {
    const [h, min] = m.split(':').map(Number) as [number, number]
    if (min === 0) return `${h} o'clock`
    return min < 10 ? `${h} oh ${min}` : `${h} ${min}`
  }
  const year = parseInt(m.slice(0, 4), 10)
  if (year < 1100 || year % 1000 < 10) return m
  const left = m.slice(0, 2)
  const right = parseInt(m.slice(2, 4), 10)
  const s = m.endsWith('s') ? 's' : ''
  if (year % 1000 >= 100 && year % 1000 <= 999) {
    if (right === 0) return `${left} hundred${s}`
    if (right < 10) return `${left} oh ${right}${s}`
  }
  return `${left} ${right}${s}`
}

function flipMoney(m: string): string {
  const unit = m[0] === '$' ? 'dollar' : 'pound'
  const amount = m.slice(1)
  if (Number.isNaN(Number(amount))) return `${amount} ${unit}s`
  if (!amount.includes('.')) return `${amount} ${unit}${amount === '1' ? '' : 's'}`
  const [whole, frac = ''] = amount.split('.') as [string, string]
  const cents = parseInt(frac.padEnd(2, '0'), 10)
  const small = m[0] === '$' ? (cents === 1 ? 'cent' : 'cents') : cents === 1 ? 'penny' : 'pence'
  return `${whole} ${unit}${whole === '1' ? '' : 's'} and ${cents} ${small}`
}

function pointNum(m: string): string {
  const [a, b = ''] = m.split('.') as [string, string]
  return `${a} point ${b.split('').join(' ')}`
}

/** Kokoro's text normalisation: the words a number, a sum of money or a time is said as. */
export function normalizeText(text: string): string {
  return cleanForSpeech(text)
    .replace(/[‘’]/g, "'")
    .replace(/«/g, '“')
    .replace(/»/g, '”')
    .replace(/[“”]/g, '"')
    .replace(/\(/g, '«')
    .replace(/\)/g, '»')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, splitNum)
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, flipMoney)
    .replace(/\d*\.\d+/g, pointNum)
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
    .trim()
}

const PUNCT_RUN = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g

export interface TextPiece {
  text: string
  /** Punctuation (with its spaces): kept as it is, never sent to eSpeak. */
  punct: boolean
}

/** Cuts normalised text into words-to-phonemise and the punctuation between them. */
export function splitPunctuation(text: string): TextPiece[] {
  const out: TextPiece[] = []
  let at = 0
  for (const m of text.matchAll(PUNCT_RUN)) {
    if (at < m.index) out.push({ text: text.slice(at, m.index), punct: false })
    if (m[0].length > 0) out.push({ text: m[0], punct: true })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at), punct: false })
  return out
}

/** Kokoro's fix-ups on eSpeak's output. `american` for the a* voices, British for b*. */
export function fixPhonemes(ph: string, american: boolean): string {
  let out = ph
    .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
    .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z')
  if (american) out = out.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di')
  return out.trim()
}

/** eSpeak NG, as the voice process runs it: one piece of plain text in, its phonemes out. */
export type Phonemize = (text: string, language: 'en-us' | 'en') => Promise<string[]>

/** A line's phonemes, ready to tokenise. */
export async function phonemesFor(text: string, american: boolean, phonemize: Phonemize): Promise<string> {
  const pieces = splitPunctuation(normalizeText(text))
  const language = american ? 'en-us' : 'en'
  const parts = await Promise.all(pieces.map(async (p) => (p.punct ? p.text : (await phonemize(p.text, language)).join(' '))))
  return fixPhonemes(parts.join(''), american)
}

/** Phonemes to model ids: characters outside the vocabulary are dropped, padding added, the end cut to fit. */
export function tokenize(phonemes: string): number[] {
  const ids: number[] = []
  for (const ch of phonemes) {
    const id = KOKORO_VOCAB[ch]
    if (id !== undefined) ids.push(id)
  }
  return [0, ...ids.slice(0, KOKORO_MAX_TOKENS - 2), 0]
}

/** Where a line's style row starts in a voice file: the row for its phoneme count. */
export function styleOffset(tokenCount: number): number {
  return KOKORO_STYLE_DIM * Math.min(Math.max(tokenCount - 2, 0), 509)
}

const SENTENCE_END = /(?<=[.!?…])["”']?\s+/
/** Chunks shorter than this ride along with the next one, so "Go." isn't a sentence of its own. */
const MIN_CHUNK = 18
const MAX_CHUNK = 280

/**
 * A line cut into sentence-sized chunks, said one after another. The first
 * chunk starts playing while the next is made, so a long line doesn't keep
 * the rider waiting for its last word before its first.
 */
export function speechChunks(text: string): string[] {
  const clean = cleanForSpeech(text)
  if (!clean) return []
  const sentences = clean.split(SENTENCE_END).filter(Boolean)
  const out: string[] = []
  let cur = ''
  for (const s of sentences) {
    for (const piece of capLength(s)) {
      cur = cur ? `${cur} ${piece}` : piece
      if (cur.length >= MIN_CHUNK) {
        out.push(cur)
        cur = ''
      }
    }
  }
  // a short last sentence goes on its own: it is made while the one before it plays
  if (cur) out.push(cur)
  return out
}

/** A sentence too long for one go, cut at commas, then at spaces. */
function capLength(s: string): string[] {
  if (s.length <= MAX_CHUNK) return [s]
  const out: string[] = []
  let rest = s
  while (rest.length > MAX_CHUNK) {
    const window = rest.slice(0, MAX_CHUNK)
    const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '))
    const at = cut > MAX_CHUNK / 3 ? cut + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : MAX_CHUNK
    out.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) out.push(rest)
  return out
}
