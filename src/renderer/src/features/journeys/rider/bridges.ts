import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Bridge } from '@core/journeys/course'

// The journey's bridges in 3D. The elevation the map draws has no bridges (it reads the water or the
// valley floor under one), so the ground isn't pressed up to the road there (terrain.ts) and the road
// isn't draped over it (TileMap): the bridge is built here instead, at the journey's own heights, which
// lay straight across each (scripts/journeys/bridges.mjs). A deck carrying the road as the map paints
// it elsewhere (tarmac, its grade down each edge, a dashed centre line), kerbs and railings; under it
// piers down to the ground, or for a suspension bridge towers, main cables and hangers.

/** The tarmac either side of the centre line, m: TileMap's ROAD_M. */
const ROAD_HALF_M = 2.5
/** The grade colour down each edge of the tarmac, m (the draped road's tarmac is 0.6 m narrower than its colour). */
const STRIPE_M = 0.3
/** The centre line: 0.14 m wide, dashes and gaps 22 and 34 widths long, as the map draws it. */
const CENTRE_HALF_M = 0.07
const DASH_M = 3.08
const DASH_GAP_M = 4.76
/** How finely the deck follows the road, m. */
const STEP_M = 3
/** The deck's top sits this far over the journey's heights, m: where it meets the road pressed into the ground at each end, it covers it. */
const LIFT_M = 0.04
/** Railing posts, m apart. */
const POST_M = 2.4

export const TARMAC = '#4a4d52'
const CENTRE = '#f3f1e8'
const WALKWAY = '#a9a59c'
const CONCRETE = '#b5afa5'
const STEEL = '#737a81'
/** A suspension bridge with no colour of its own on the map: painted steel. */
const SUSPENSION_STEEL = '#8d949b'

/** What the deck is like, either side of the centre line and under its top, m. */
interface Section {
  /** The walkway's outer edge, where the railing stands. */
  half: number
  /** The deck's depth under its top. */
  depth: number
  /** How far out the deck's structure reaches under the walkway: a suspension bridge's girders, where its hangers hold it. */
  edge: number
}
const BEAM: Section = { half: 4.2, depth: 1.4, edge: 4.2 }
const SUSPENDED: Section = { half: 5.6, depth: 3.4, edge: 7.7 }
/** A suspension bridge's cables (and hangers) run this far out, m, just inside its towers' legs. */
const CABLE_OFF_M = 7.6
/** A tower leg's width across the road; its inner face is just inside the cable. */
const LEG_M = 3.2

/** A tower holding a suspension bridge's cables, where the map has one: how far along the road, and how high its top is, m. */
export interface Tower {
  atM: number
  topEle: number
  /** Its paint (OpenStreetMap's `colour`: the Golden Gate's International Orange), if the map knows it. */
  colour: string | null
}

/** The road a bridge carries, and the ground under it. */
export interface BridgeRoad {
  /** Where the road is `m` along it: lon, lat. */
  at: (m: number) => [number, number]
  /** The deck's height at `m`, m: the journey's own. */
  deck: (m: number) => number
  /** The ground under a spot as it really is (not pressed up to the road), m; null where it isn't known yet. */
  ground: (lon: number, lat: number) => number | null
  /** Scene metres for a spot (x east, y up, z south), from wherever the bridge is placed from. */
  toLocal: (lon: number, lat: number, ele: number) => THREE.Vector3
  /** The colour of the road's grade at `m`, as the map paints the stripes down its edges. */
  stripe: (m: number) => string
}

export interface BuiltBridge {
  group: THREE.Group
  /** Piers and towers left out because the ground under them hadn't loaded: build again later. */
  missing: number
  /** For tests and for looking at it: the cable's height along the road (suspension bridges), [m, ele][]. */
  cable: [number, number][]
  /** The piers, by where along the road. */
  piers: number[]
  /** An arch bridge's arch, where it has one. */
  arch: Arch | null
  dispose(): void
}

/** Whether a bridge is built hung from cables: OpenStreetMap says so, and it's long enough or the map has its towers. */
export function suspended(b: Bridge, towers: readonly Tower[]): boolean {
  return (b.structure === 'suspension' || b.structure === 'simple-suspension') && (towers.length > 0 || b.toM - b.fromM >= 600)
}

/**
 * The towers among the map's tall shapes near a bridge: each shape that stands well over the deck (its
 * top more than 20 m above it), grouped along the road, the tallest of a group giving its height and paint.
 */
export function towersFrom(hits: readonly { m: number; top: number; colour: string | null }[], deck: (m: number) => number): Tower[] {
  const tall = hits.filter((h) => h.top > deck(h.m) + 20).sort((a, b) => a.m - b.m)
  const out: Tower[] = []
  let group: typeof tall = []
  const close = () => {
    if (!group.length) return
    const top = group.reduce((a, b) => (b.top > a.top ? b : a))
    out.push({ atM: group.reduce((s, h) => s + h.m, 0) / group.length, topEle: top.top, colour: top.colour })
    group = []
  }
  for (const h of tall) {
    if (group.length && h.m - group[group.length - 1]!.m > 40) close()
    group.push(h)
  }
  close()
  return out
}

/** An arch bridge's arch: where along the road it springs and lands, how high its feet and its crown are, m, and whether it rises over the deck. */
export interface Arch {
  fromM: number
  toM: number
  spring: number
  crown: number
  /** Over the deck, holding it up by hangers (a wide, shallow span: Sydney's); otherwise under it, on columns (a gorge: Bixby Creek's). */
  through: boolean
}

/**
 * The arch of an arch bridge, over the deepest part under it: where the deck stands more than two thirds as high
 * over the ground as it does at its highest. None where nothing under it is deep enough to need one.
 */
export function archOf(b: Bridge, clearance: (m: number) => number | null, deck: (m: number) => number, depth: number): Arch | null {
  const samples: [number, number][] = []
  for (let m = b.fromM; m <= b.toM; m += 10) {
    const c = clearance(m)
    if (c !== null) samples.push([m, c])
  }
  if (!samples.length) return null
  let k = 0
  for (let j = 1; j < samples.length; j++) if (samples[j]![1] > samples[k]![1]) k = j
  const deepest = samples[k]![1]
  if (deepest < 12) return null
  let i = k
  let j = k
  while (i > 0 && samples[i - 1]![1] > deepest * 0.65) i--
  while (j < samples.length - 1 && samples[j + 1]![1] > deepest * 0.65) j++
  const [fromM, under0] = samples[i]!
  const [toM, under1] = samples[j]!
  const span = toM - fromM
  if (span < 40) return null
  const mid = (fromM + toM) / 2
  return span / deepest > 5
    ? { fromM, toM, through: true, spring: Math.min(deck(fromM), deck(toM)) - Math.min(20, deepest * 0.35), crown: deck(mid) + span * 0.17 }
    : { fromM, toM, through: false, spring: Math.min(deck(fromM) - under0, deck(toM) - under1) - 2, crown: deck(mid) - depth - 0.6 }
}

/** The suspension cable's height at `m`, from the towers along it (each span sags to just over the deck). */
function cableAt(b: Bridge, towers: readonly Tower[], deck: (m: number) => number, m: number): number {
  const first = towers[0]!
  const last = towers[towers.length - 1]!
  // out from the end towers to the bridge's ends, where the cable comes down to the deck (the anchorage, or the middle of a
  // span the road starts or ends in)
  if (m <= first.atM) {
    const u = first.atM > b.fromM ? (m - b.fromM) / (first.atM - b.fromM) : 1
    const low = deck(b.fromM) + 1.2
    return low + (first.topEle - 1 - low) * u * u
  }
  if (m >= last.atM) {
    const u = b.toM > last.atM ? (b.toM - m) / (b.toM - last.atM) : 1
    const low = deck(b.toM) + 1.2
    return low + (last.topEle - 1 - low) * u * u
  }
  // between two towers: lowest in the middle
  for (let i = 1; i < towers.length; i++) {
    const a = towers[i - 1]!
    const c = towers[i]!
    if (m > c.atM) continue
    const mid = (a.atM + c.atM) / 2
    const u = (m - mid) / ((c.atM - a.atM) / 2)
    const low = deck(mid) + 2
    const top = a.topEle + (c.topEle - a.topEle) * ((m - a.atM) / (c.atM - a.atM)) - 1
    return low + (top - low) * u * u
  }
  return last.topEle
}

/** Vertices (and their colours) into one geometry, flat shaded. */
class Builder {
  readonly pos: number[] = []
  readonly col: number[] = []
  private readonly c = new THREE.Color()
  /** Two triangles: a, b along one edge, d, c along the other. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour?: string): void {
    for (const v of [a, b, c, a, c, d]) this.pos.push(v.x, v.y, v.z)
    if (colour) {
      this.c.set(colour)
      for (let k = 0; k < 6; k++) this.col.push(this.c.r, this.c.g, this.c.b)
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.computeVertexNormals()
    return g
  }
}

/** A box, `w` across the road, `h` high and `l` along it, its bottom middle at `at`, turned to the road (`right` across it). */
function box(w: number, h: number, l: number, at: THREE.Vector3, right: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l)
  // across, up, along: right-handed (across × up), so the faces stay facing out
  const m = new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-right.z, 0, right.x))
  m.setPosition(at.x, at.y + h / 2, at.z)
  return g.applyMatrix4(m)
}

/** Ready to merge with the rest: unindexed, positions and normals only. */
function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g
  out.deleteAttribute('uv')
  return out
}

/**
 * Builds one bridge (`towers` from the map for a suspension bridge; see towersFrom). A long plain one is built only
 * `within` a stretch of the road (the Astoria-Megler Bridge is 6.6 km), its piers where they'd stand on the whole of it.
 */
export function buildBridge(b: Bridge, road: BridgeRoad, towers: readonly Tower[] = [], within?: readonly [number, number]): BuiltBridge {
  const hung = suspended(b, towers)
  // a suspension or arch bridge's shape depends on all of it: built whole
  const clip = hung || b.structure === 'arch' ? null : within
  const from = Math.max(b.fromM, clip?.[0] ?? -Infinity)
  const to = Math.max(from, Math.min(b.toM, clip?.[1] ?? Infinity))
  // towers where the map has none: a quarter of the way in from each end, as high over the deck as a span half the bridge needs
  const length = b.toM - b.fromM
  const held: Tower[] = hung
    ? towers.length
      ? [...towers]
      : [0.25, 0.75].map((f) => {
          const atM = b.fromM + length * f
          return { atM, topEle: road.deck(atM) + Math.max(25, length * 0.055), colour: null }
        })
    : []
  const sec = hung ? SUSPENDED : BEAM
  const paint = held.find((t) => t.colour)?.colour ?? (hung ? SUSPENSION_STEEL : null)

  // along the road: where, which way across, and the deck's top
  const ms: number[] = []
  for (let m = from; m < to; m += STEP_M) ms.push(m)
  ms.push(to)
  const centre = ms.map((m) => {
    const [lon, lat] = road.at(m)
    return road.toLocal(lon, lat, road.deck(m) + LIFT_M)
  })
  const rights = ms.map((_, i) => {
    const a = centre[Math.max(0, i - 1)]!
    const c = centre[Math.min(centre.length - 1, i + 1)]!
    const t = new THREE.Vector3(c.x - a.x, 0, c.z - a.z).normalize()
    return new THREE.Vector3(-t.z, 0, t.x)
  })
  const across = (i: number, off: number, up = 0) =>
    centre[i]!.clone()
      .addScaledVector(rights[i]!, off)
      .setY(centre[i]!.y + up)

  // the top: walkways, the grade colour, tarmac, the grade colour, walkways (unlit, as the map paints the road)
  const top = new Builder()
  const bands: [number, number, (m: number) => string][] = [
    [-sec.half, -ROAD_HALF_M, () => WALKWAY],
    [-ROAD_HALF_M, -ROAD_HALF_M + STRIPE_M, road.stripe],
    [-ROAD_HALF_M + STRIPE_M, ROAD_HALF_M - STRIPE_M, () => TARMAC],
    [ROAD_HALF_M - STRIPE_M, ROAD_HALF_M, road.stripe],
    [ROAD_HALF_M, sec.half, () => WALKWAY],
  ]
  for (let i = 1; i < ms.length; i++) for (const [l, r, colour] of bands) top.quad(across(i - 1, l), across(i - 1, r), across(i, r), across(i, l), colour(ms[i - 1]!))
  // the dashed centre line, a hair above the tarmac
  const indexAt = (m: number) => Math.max(0, Math.min(ms.length - 1, Math.round((m - from) / STEP_M)))
  for (let d = b.fromM + DASH_GAP_M / 2; d < to; d += DASH_M + DASH_GAP_M) {
    if (d + DASH_M < from) continue
    const i0 = indexAt(d)
    const i1 = indexAt(Math.min(to, d + DASH_M))
    if (i1 <= i0) continue
    top.quad(across(i0, -CENTRE_HALF_M, 0.01), across(i0, CENTRE_HALF_M, 0.01), across(i1, CENTRE_HALF_M, 0.01), across(i1, -CENTRE_HALF_M, 0.01), CENTRE)
  }

  // the deck under it: a kerb along each edge, its sides and its underside
  const body = new Builder()
  const kerb = 0.28
  for (let i = 1; i < ms.length; i++) {
    for (const s of [-1, 1]) {
      const o = s * sec.half
      const inner = s * (sec.half - 0.3)
      const e = s * sec.edge
      const ring: [number, number][] = [
        [inner, 0],
        [inner, kerb],
        [o, kerb],
        ...(sec.edge > sec.half
          ? ([
              [o, -0.3],
              [e, -0.3],
            ] as [number, number][])
          : []),
        [e, -sec.depth],
      ]
      for (let k = 1; k < ring.length; k++) {
        const [o0, y0] = ring[k - 1]!
        const [o1, y1] = ring[k]!
        body.quad(across(i - 1, o0, y0), across(i - 1, o1, y1), across(i, o1, y1), across(i, o0, y0))
      }
    }
    body.quad(across(i - 1, -sec.edge, -sec.depth), across(i - 1, sec.edge, -sec.depth), across(i, sec.edge, -sec.depth), across(i, -sec.edge, -sec.depth))
  }
  // and its ends (not where it's cut short near the rider)
  for (const i of [...(from === b.fromM ? [0] : []), ...(to === b.toM ? [ms.length - 1] : [])])
    body.quad(across(i, -sec.edge, kerb), across(i, sec.edge, kerb), across(i, sec.edge, -sec.depth), across(i, -sec.edge, -sec.depth))

  // railings: posts, a top rail and a middle one, along both edges
  const steel: THREE.BufferGeometry[] = []
  const rail = new Builder()
  for (const s of [-1, 1]) {
    const o = s * (sec.half - 0.15)
    for (const y of [1.12, 0.62]) {
      for (let i = 1; i < ms.length; i++) {
        const sq: [number, number][] = [
          [o - 0.035, y - 0.035],
          [o + 0.035, y - 0.035],
          [o + 0.035, y + 0.035],
          [o - 0.035, y + 0.035],
          [o - 0.035, y - 0.035],
        ]
        for (let k = 1; k < sq.length; k++) rail.quad(across(i - 1, sq[k - 1]![0], sq[k - 1]![1]), across(i - 1, sq[k]![0], sq[k]![1]), across(i, sq[k]![0], sq[k]![1]), across(i, sq[k - 1]![0], sq[k - 1]![1]))
      }
    }
    for (let m = b.fromM + Math.ceil((from - b.fromM) / POST_M) * POST_M; m <= to; m += POST_M) {
      const i = indexAt(m)
      steel.push(box(0.07, 1.16 - kerb, 0.07, across(i, o, kerb), rights[i]!))
    }
  }
  steel.push(rail.geometry())

  // what holds it up
  let missing = 0
  const structure: THREE.BufferGeometry[] = []
  const piers: number[] = []
  const cable: [number, number][] = []
  let arch: Arch | null = null
  const groundAt = (m: number): number | null => {
    const [lon, lat] = road.at(m)
    return road.ground(lon, lat)
  }
  if (hung) {
    // towers: a leg either side of the deck, from the ground (or the water) to the top, with struts across under the deck,
    // over it with room to ride under, and at the top
    const legOff = CABLE_OFF_M - 0.45 + LEG_M / 2
    for (const t of held) {
      const i = indexAt(t.atM)
      const g = groundAt(t.atM)
      if (g === null) missing++
      const base = (g ?? road.deck(t.atM) - 60) - 4
      const deckY = centre[i]!.y
      const local = (y: number) => y - road.deck(t.atM) - LIFT_M + deckY
      for (const s of [-1, 1]) {
        const foot = across(i, s * legOff).setY(local(base))
        structure.push(box(LEG_M, t.topEle - base, 4.6, foot, rights[i]!))
      }
      const struts = [road.deck(t.atM) - sec.depth - 3.5]
      const clearUp = road.deck(t.atM) + 16
      const n = Math.max(1, Math.round((t.topEle - 6 - clearUp) / 45))
      for (let k = 0; k <= n; k++) struts.push(clearUp + ((t.topEle - 4 - clearUp) * k) / n)
      for (const y of struts) if (y > base + 3) structure.push(box(legOff * 2, 3, 3.6, centre[i]!.clone().setY(local(y)), rights[i]!))
    }
    // the main cables over the tower tops, sagging between, and hangers down to the deck's edge every 12 m
    const sorted = [...held].sort((x, y) => x.atM - y.atM)
    const hang: THREE.BufferGeometry[] = []
    for (const s of [-1, 1]) {
      const pts: THREE.Vector3[] = []
      for (let k = 0; k < ms.length; k += 2) {
        const m = ms[k]!
        const y = cableAt(b, sorted, road.deck, m)
        if (s === 1) cable.push([m, y])
        pts.push(across(k, s * CABLE_OFF_M).setY(centre[k]!.y + (y - road.deck(m) - LIFT_M)))
      }
      if (pts.length >= 2) structure.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.42, 6, false))
      for (let m = b.fromM + 6; m < b.toM - 2; m += 12) {
        if (sorted.some((t) => Math.abs(t.atM - m) < 6)) continue
        const i = indexAt(m)
        const rise = cableAt(b, sorted, road.deck, m) - road.deck(m)
        if (rise < 1.5) continue
        hang.push(box(0.09, rise, 0.09, across(i, s * CABLE_OFF_M, -0.3), rights[i]!))
      }
    }
    structure.push(...hang)
  } else {
    if (b.structure === 'arch')
      arch = archOf(
        b,
        (m) => {
          const g = groundAt(m)
          return g === null ? null : road.deck(m) - g
        },
        road.deck,
        sec.depth,
      )
    // piers: closer together on a low bridge, up to 45 m apart on a high one; two columns and a cap under the deck
    // (a long one cut short near the rider keeps 40 m spans, so its piers stay put as it's built again further on)
    const mid = (b.fromM + b.toM) / 2
    const gMid = clip ? null : groundAt(mid)
    const high = gMid === null ? 20 : road.deck(mid) - gMid
    const span = clip ? 40 : Math.max(18, Math.min(45, high * 1.2))
    const n = Math.max(1, Math.round(length / span))
    for (let k = 1; k < n; k++) {
      const m = b.fromM + (length * k) / n
      if (m < from || m > to) continue
      // the arch holds up its span
      if (arch && m > arch.fromM - 8 && m < arch.toM + 8) continue
      const g = groundAt(m)
      if (g === null) {
        missing++
        continue
      }
      const i = indexAt(m)
      const underside = centre[i]!.y - sec.depth
      const groundY = g - road.deck(m) - LIFT_M + centre[i]!.y
      // nothing to stand on below (the ground comes up to the deck here)
      if (underside - groundY < 1.2) continue
      piers.push(m)
      const foot = groundY - 3
      for (const s of [-1, 1]) structure.push(box(1.4, underside - 1 - foot, 1.4, across(i, s * (sec.half - 1.3)).setY(foot), rights[i]!))
      structure.push(box(sec.half * 2 - 0.4, 1, 1.6, across(i, 0).setY(underside - 1), rights[i]!))
    }
    if (arch) {
      // two ribs, a parabola from foot to foot: outside the deck when it rises over it, under it otherwise
      const { fromM: a, toM: e, spring, crown, through } = arch
      const mid = (a + e) / 2
      const curve = (m: number) => spring + (crown - spring) * (1 - ((m - mid) / ((e - a) / 2)) ** 2)
      const off = through ? sec.half + 1.5 : sec.half - 1.2
      // a long span's arch is a deep truss (Sydney's is 18 m at its crown), a gorge's a heavy concrete rib (Bixby Creek's):
      // deeper with the span
      const [w, h] = through ? [Math.min(4, Math.max(2.4, (e - a) * 0.006)), Math.min(14, Math.max(3.4, (e - a) * 0.025))] : [2.4, Math.min(5, Math.max(2.6, (e - a) * 0.035))]
      // how far over (or under) the deck's top, at the road's sample i
      const rel = (i: number) => curve(ms[i]!) - road.deck(ms[i]!) - LIFT_M
      const rib = new Builder()
      for (const s of [-1, 1]) {
        let prev: THREE.Vector3[] | null = null
        for (let i = indexAt(a); i <= indexAt(e); i++) {
          const corners = (
            [
              [-w / 2, -h / 2],
              [w / 2, -h / 2],
              [w / 2, h / 2],
              [-w / 2, h / 2],
            ] as const
          ).map(([dx, dy]) => across(i, s * off + dx, rel(i) + dy))
          if (prev) for (let k = 0; k < 4; k++) rib.quad(prev[k]!, prev[(k + 1) % 4]!, corners[(k + 1) % 4]!, corners[k]!)
          prev = corners
        }
      }
      structure.push(rib.geometry())
      // hangers down to the deck where the arch is over it, columns up to it where it's under
      for (let m = a + 6; m < e - 3; m += through ? 12 : 9) {
        const i = indexAt(m)
        const r = rel(i)
        for (const s of [-1, 1]) {
          if (r - h / 2 > 1.5) structure.push(box(0.2, r - h / 2 + 0.3, 0.2, across(i, s * off, -0.3), rights[i]!))
          else if (r + h / 2 < -sec.depth - 1) structure.push(box(1.4, -sec.depth - (r + h / 2), 1.4, across(i, s * (sec.half - 1.2), r + h / 2), rights[i]!))
        }
      }
      // a through arch's feet stand in pylons either side of the deck
      if (through)
        for (const m of [a, e]) {
          const g = groundAt(m)
          if (g === null) continue
          const i = indexAt(m)
          const foot = g - road.deck(m) - LIFT_M - 3
          const tall = (crown - road.deck(m)) * 0.35
          for (const s of [-1, 1]) structure.push(box(6, tall - foot, 16, across(i, s * (off + 2), foot), rights[i]!))
        }
    }
  }

  const group = new THREE.Group()
  const materials: THREE.Material[] = []
  const add = (geometry: THREE.BufferGeometry | null, material: THREE.Material) => {
    materials.push(material)
    if (!geometry) return
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    group.add(mesh)
  }
  const lit = (colour: string) => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.82, metalness: 0.05, side: THREE.DoubleSide })
  add(top.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  add(body.geometry(), lit(paint ?? CONCRETE))
  add(mergeGeometries(steel.map(plain)), lit(paint ?? STEEL))
  if (structure.length) add(mergeGeometries(structure.map(plain)), lit(paint ?? CONCRETE))
  return {
    group,
    missing,
    cable,
    piers,
    arch,
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose()
      })
      for (const m of materials) m.dispose()
    },
  }
}
