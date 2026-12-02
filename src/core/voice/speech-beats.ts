// The caricature's jaw keeps time with the words. Mac voices report each word
// as it is said; a natural voice is a block of audio, so its beats are found
// in the audio itself: each time the loudness rises out of a dip.

const FRAME_MS = 20
/** A beat is a rise above this share of the line's loudest moment... */
const ON = 0.3
/** ...after the loudness fell below this share. */
const OFF = 0.15
/** Jaws don't flap faster than this. */
const MIN_GAP_MS = 110

/** Offsets in ms from the start of the audio where the jaw should open. */
export function speechBeats(pcm: Float32Array, sampleRate: number): number[] {
  const frame = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000))
  const levels: number[] = []
  for (let i = 0; i < pcm.length; i += frame) {
    let sum = 0
    const end = Math.min(pcm.length, i + frame)
    for (let j = i; j < end; j++) sum += pcm[j]! * pcm[j]!
    levels.push(Math.sqrt(sum / (end - i)))
  }
  const peak = levels.reduce((m, x) => Math.max(m, x), 0)
  if (peak < 1e-3) return []
  const beats: number[] = []
  let armed = true
  let last = -Infinity
  levels.forEach((level, k) => {
    const rel = level / peak
    const at = k * FRAME_MS
    if (armed && rel >= ON && at - last >= MIN_GAP_MS) {
      beats.push(at)
      last = at
      armed = false
    } else if (!armed && rel < OFF) {
      armed = true
    }
  })
  return beats
}
