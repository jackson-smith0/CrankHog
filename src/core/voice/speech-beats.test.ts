import { describe, expect, it } from 'vitest'
import { speechBeats } from './speech-beats'

const RATE = 1000

/** Bursts of a tone separated by silence: [start ms, length ms] each. */
function bursts(spec: [number, number][], totalMs: number): Float32Array {
  const pcm = new Float32Array((totalMs * RATE) / 1000)
  for (const [start, len] of spec) {
    for (let i = start; i < start + len; i++) pcm[i] = Math.sin(i) * 0.5
  }
  return pcm
}

describe('speechBeats', () => {
  it('opens the jaw at each burst of sound', () => {
    expect(speechBeats(bursts([[100, 150], [400, 150], [800, 200]], 1200), RATE)).toEqual([100, 400, 800])
  })

  it('needs a dip before the next beat', () => {
    // one long sound is one beat, however long
    expect(speechBeats(bursts([[0, 900]], 1000), RATE)).toEqual([0])
  })

  it("doesn't flap faster than a jaw can", () => {
    expect(speechBeats(bursts([[0, 40], [80, 40], [160, 40], [240, 40]], 400), RATE)).toEqual([0, 160])
  })

  it('stays shut for silence', () => {
    expect(speechBeats(new Float32Array(500), RATE)).toEqual([])
  })
})
