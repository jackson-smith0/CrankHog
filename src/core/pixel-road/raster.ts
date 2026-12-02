// A small software raster: the Pixel Road draws every frame into a typed array
// of packed pixels, so what it draws can be tested without a DOM. Coordinates
// are art pixels; shapes snap to whole pixels the way a 16-bit console's did.
import { alpha, blue, green, pack, red, type Pixel } from './color'

export interface PixelBlock {
  w: number
  h: number
  px: Uint32Array
}

export class Raster implements PixelBlock {
  readonly px: Uint32Array

  constructor(
    readonly w: number,
    readonly h: number,
    buffer?: Uint32Array,
  ) {
    this.px = buffer ?? new Uint32Array(w * h)
  }

  fill(c: Pixel): void {
    this.px.fill(c >>> 0)
  }

  set(x: number, y: number, c: Pixel): void {
    const X = Math.round(x)
    const Y = Math.round(y)
    if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) return
    this.px[Y * this.w + X] = c >>> 0
  }

  get(x: number, y: number): Pixel {
    return this.px[y * this.w + x] ?? 0
  }

  /** A filled rectangle. Anything with size draws at least one pixel, as a canvas would. */
  rect(x: number, y: number, w: number, h: number, c: Pixel): void {
    if (w <= 0 || h <= 0) return
    const x0 = Math.max(0, Math.round(x))
    const y0 = Math.max(0, Math.round(y))
    const x1 = Math.min(this.w, Math.round(x) + Math.max(1, Math.round(w)))
    const y1 = Math.min(this.h, Math.round(y) + Math.max(1, Math.round(h)))
    if (x1 <= x0 || y1 <= y0) return
    const v = c >>> 0
    for (let yy = y0; yy < y1; yy++) this.px.fill(v, yy * this.w + x0, yy * this.w + x1)
  }

  /** A rectangle laid over what's there at some opacity (a 16-bit console's colour maths). */
  blendRect(x: number, y: number, w: number, h: number, c: Pixel, a: number): void {
    if (w <= 0 || h <= 0 || a <= 0) return
    const x0 = Math.max(0, Math.round(x))
    const y0 = Math.max(0, Math.round(y))
    const x1 = Math.min(this.w, Math.round(x) + Math.max(1, Math.round(w)))
    const y1 = Math.min(this.h, Math.round(y) + Math.max(1, Math.round(h)))
    const cr = red(c) * a
    const cg = green(c) * a
    const cb = blue(c) * a
    const u = 1 - a
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = yy * this.w + xx
        const p = this.px[i] ?? 0
        this.px[i] = pack(red(p) * u + cr, green(p) * u + cg, blue(p) * u + cb) >>> 0
      }
    }
  }

  /** A filled disc, row by row. */
  disc(cx: number, cy: number, r: number, c: Pixel): void {
    const X = Math.round(cx)
    const Y = Math.round(cy)
    const ri = Math.ceil(r)
    for (let dy = -ri; dy <= ri; dy++) {
      const q = r * r - dy * dy
      if (q < 0) continue
      const w = Math.round(Math.sqrt(q))
      this.rect(X - w, Y + dy, 2 * w + 1, 1, c)
    }
  }

  blendDisc(cx: number, cy: number, r: number, c: Pixel, a: number): void {
    const X = Math.round(cx)
    const Y = Math.round(cy)
    const ri = Math.ceil(r)
    for (let dy = -ri; dy <= ri; dy++) {
      const q = r * r - dy * dy
      if (q < 0) continue
      const w = Math.round(Math.sqrt(q))
      this.blendRect(X - w, Y + dy, 2 * w + 1, 1, c, a)
    }
  }

  /** Copies a block's opaque pixels with its top left at (dx, dy). */
  blit(src: PixelBlock, dx: number, dy: number): void {
    const X = Math.round(dx)
    const Y = Math.round(dy)
    for (let y = 0; y < src.h; y++) {
      const ty = Y + y
      if (ty < 0 || ty >= this.h) continue
      for (let x = 0; x < src.w; x++) {
        const tx = X + x
        if (tx < 0 || tx >= this.w) continue
        const p = src.px[y * src.w + x] ?? 0
        if (alpha(p) > 0) this.px[ty * this.w + tx] = p
      }
    }
  }
}
