import { describe, expect, it } from 'vitest'
import { clearFill } from './photo-edges'

const W = 8
const H = 8
/** A tile whose left `split` columns are a photo (mid grey) and the rest the given fill. */
const tile = (split: number, fill: [number, number, number]) => {
  const d = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const c = x < split ? [110, 120, 90] : fill
      d.set([...c, 255], i)
    }
  }
  return d
}
const alphaAt = (d: Uint8ClampedArray, x: number, y: number) => d[(y * W + x) * 4 + 3]

describe('clearFill', () => {
  it('clears the white beyond the border and keeps the photo', () => {
    const d = tile(3, [255, 255, 255])
    expect(clearFill(d, W, H, ['white'])).toBe(5 * H)
    expect(alphaAt(d, 2, 4)).toBe(255)
    expect(alphaAt(d, 3, 4)).toBe(0)
    expect(alphaAt(d, 7, 0)).toBe(0)
  })

  it('leaves a white roof in the middle of a photo alone', () => {
    const d = tile(W, [0, 0, 0])
    for (const [x, y] of [
      [3, 3],
      [4, 3],
      [3, 4],
      [4, 4],
    ] as const)
      d.set([255, 255, 255, 255], (y * W + x) * 4)
    expect(clearFill(d, W, H, ['white'])).toBe(0)
    expect(alphaAt(d, 3, 3)).toBe(255)
  })

  it('takes the JPEG halo along the border with it', () => {
    const d = tile(3, [255, 255, 255])
    // the photo's last column has been smeared toward white
    for (let y = 0; y < H; y++) d.set([225, 228, 222, 255], (y * W + 2) * 4)
    clearFill(d, W, H, ['white'])
    expect(alphaAt(d, 2, 5)).toBe(0)
    expect(alphaAt(d, 1, 5)).toBe(255)
  })

  it('clears black fill only when asked for black', () => {
    const d = tile(4, [0, 0, 0])
    expect(clearFill(d, W, H, ['white'])).toBe(0)
    expect(clearFill(d, W, H, ['black'])).toBe(4 * H)
  })

  it('does nothing to a tile that is all photo', () => {
    const d = tile(W, [0, 0, 0])
    expect(clearFill(d, W, H, ['white', 'black'])).toBe(0)
  })
})
