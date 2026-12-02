// Several aerial photo services fill the part of a tile outside their country
// with solid white (or black) rather than leaving it clear. On a tile that
// straddles the border that fill would paint over the neighbour's photo, so it
// is cleared: the solid area that reaches the tile's edge, and the thin halo
// JPEG leaves along it. A white roof or snowfield in the middle of a photo
// stays, because it doesn't reach the edge through solid colour.

export type FillColour = 'white' | 'black'

/** How close to pure white or black a pixel must be to count as fill, and (looser) as the halo beside it. */
const FILL = { white: 245, black: 12 }
const HALO = { white: 215, black: 40 }

const matches = (d: Uint8ClampedArray, i: number, colour: FillColour, loose: boolean) => {
  const r = d[i]!
  const g = d[i + 1]!
  const b = d[i + 2]!
  if (d[i + 3] === 0) return false
  if (colour === 'white') return Math.min(r, g, b) >= (loose ? HALO.white : FILL.white)
  return Math.max(r, g, b) <= (loose ? HALO.black : FILL.black)
}

/**
 * Makes the fill transparent in RGBA pixels (`w` × `h`), in place: every pixel of a fill colour joined to the
 * tile's edge through pixels of that colour, then the halo one pixel round them. Returns how many it cleared.
 */
export function clearFill(d: Uint8ClampedArray, w: number, h: number, colours: readonly FillColour[]): number {
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let cleared = 0
  for (const colour of colours) {
    let top = 0
    const push = (p: number) => {
      if (!seen[p] && matches(d, p * 4, colour, false)) {
        seen[p] = 1
        stack[top++] = p
      }
    }
    for (let x = 0; x < w; x++) {
      push(x)
      push((h - 1) * w + x)
    }
    for (let y = 0; y < h; y++) {
      push(y * w)
      push(y * w + w - 1)
    }
    const filled: number[] = []
    while (top > 0) {
      const p = stack[--top]!
      filled.push(p)
      const x = p % w
      const y = (p - x) / w
      if (x > 0) push(p - 1)
      if (x < w - 1) push(p + 1)
      if (y > 0) push(p - w)
      if (y < h - 1) push(p + w)
    }
    if (filled.length === 0) continue
    // the halo: near-fill pixels right beside it, where JPEG has blurred the border
    const halo: number[] = []
    for (const p of filled) {
      const x = p % w
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < w * h && !seen[q] && matches(d, q * 4, colour, true)) {
          seen[q] = 1
          halo.push(q)
        }
      }
    }
    for (const p of [...filled, ...halo]) d[p * 4 + 3] = 0
    cleared += filled.length + halo.length
  }
  return cleared
}
