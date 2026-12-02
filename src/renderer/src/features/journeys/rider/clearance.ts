// The journey's road near the rider, as a centre line in scene metres, for
// keeping the scenery off it: the trees and buildings come from the base map,
// and the journey's line can run a few metres off the real street, or (on a
// hairpin climb) pass right by a tree planted for the bend above. A grid of
// cells makes "how far is this from the road?" quick for hundreds of trees.

export interface Flat {
  x: number
  z: number
}

const segmentDistance = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t))
}

/** Whether a point is inside a polygon (ray casting). */
const insideRing = (x: number, z: number, ring: readonly Flat[]) => {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!
    const b = ring[j]!
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c
  }
  return c
}

export class RoadClearance {
  private readonly line: Flat[]
  private readonly grid = new Map<string, number[]>()

  /** `line`: the road's centre line, in order, with points a few metres apart (well under `cell`). */
  constructor(
    line: readonly Flat[],
    private readonly cell = 20,
  ) {
    this.line = [...line]
    this.line.forEach((p, i) => {
      const k = this.key(Math.floor(p.x / cell), Math.floor(p.z / cell))
      const list = this.grid.get(k)
      if (list) list.push(i)
      else this.grid.set(k, [i])
    })
  }

  private key(cx: number, cz: number) {
    return `${cx},${cz}`
  }

  /** How far (x, z) is from the road's centre line, m: anything a cell or more away comes back as Infinity. */
  distance(x: number, z: number): number {
    const cx = Math.floor(x / this.cell)
    const cz = Math.floor(z / this.cell)
    let best = Infinity
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const i of this.grid.get(this.key(cx + dx, cz + dz)) ?? []) {
          for (const j of [i - 1, i]) {
            const a = this.line[j]
            const b = this.line[j + 1]
            if (a && b) best = Math.min(best, segmentDistance(x, z, a.x, a.z, b.x, b.z))
          }
        }
      }
    }
    return best
  }

  /** The points of the line in the cells a box (west, north, east, south in scene metres) touches. */
  private pointsIn(x0: number, z0: number, x1: number, z1: number): number[] {
    const out: number[] = []
    for (let cx = Math.floor(x0 / this.cell); cx <= Math.floor(x1 / this.cell); cx++)
      for (let cz = Math.floor(z0 / this.cell); cz <= Math.floor(z1 / this.cell); cz++) {
        const list = this.grid.get(this.key(cx, cz))
        if (list) out.push(...list)
      }
    return out
  }

  /**
   * Whether a building's outline comes within `clearM` of the road, or the road runs through it.
   * Most buildings are nowhere near: the grid says so straight away, and only the near ones are measured.
   */
  blocks(ring: readonly Flat[], clearM: number): boolean {
    let w = Infinity
    let e = -Infinity
    let n = Infinity
    let s = -Infinity
    for (const p of ring) {
      w = Math.min(w, p.x)
      e = Math.max(e, p.x)
      n = Math.min(n, p.z)
      s = Math.max(s, p.z)
    }
    const near = this.pointsIn(w - clearM, n - clearM, e + clearM, s + clearM)
    if (near.length === 0) return false
    // the road runs through it
    for (const i of near) {
      const p = this.line[i]!
      if (p.x >= w && p.x <= e && p.z >= n && p.z <= s && insideRing(p.x, p.z, ring)) return true
    }
    // a wall within `clearM` of the road: each wall measured every 3 m against the nearby stretch of line
    for (let k = 0; k < ring.length - 1; k++) {
      const a = ring[k]!
      const b = ring[k + 1]!
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3))
      for (let st = 0; st <= steps; st++) {
        const t = st / steps
        const x = a.x + (b.x - a.x) * t
        const z = a.z + (b.z - a.z) * t
        for (const i of near) {
          for (const j of [i - 1, i]) {
            const p = this.line[j]
            const q = this.line[j + 1]
            if (p && q && segmentDistance(x, z, p.x, p.z, q.x, q.z) < clearM) return true
          }
        }
      }
    }
    return false
  }
}
