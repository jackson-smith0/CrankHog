import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { Bridge } from '@core/journeys/course'
import { buildBridge, suspended, towersFrom, type BridgeRoad } from './bridges'

const LAT0 = 37.82
const LON0 = -122.48
const M_PER_DEG = 111_319.49
const COS = Math.cos((LAT0 * Math.PI) / 180)

/** A straight road due north from (LON0, LAT0), its deck at `deck(m)`, over ground at `ground`. */
const road = (deck: (m: number) => number, ground: number | null): BridgeRoad => ({
  at: (m) => [LON0, LAT0 + m / M_PER_DEG],
  deck,
  ground: () => ground,
  toLocal: (lon, lat, ele) => new THREE.Vector3((lon - LON0) * M_PER_DEG * COS, ele, -(lat - LAT0) * M_PER_DEG),
  stripe: () => '#d9534f',
})
const beam: Bridge = { fromM: 100, toM: 400 }
const golden: Bridge = { fromM: 0, toM: 983, name: 'Golden Gate Bridge East Sidewalk', structure: 'suspension' }

const heights = (g: THREE.BufferGeometry) => {
  const p = g.getAttribute('position')
  const ys: number[] = []
  for (let i = 0; i < p.count; i++) ys.push(p.getY(i))
  return ys
}

describe('buildBridge', () => {
  it("lays the road at the journey's heights, with piers down to the ground below", () => {
    const built = buildBridge(
      beam,
      road(() => 60, 0),
    )
    const top = built.group.children[0] as THREE.Mesh
    for (const y of heights(top.geometry)) {
      expect(y).toBeGreaterThanOrEqual(60)
      expect(y).toBeLessThan(60.1)
    }
    // a high bridge: spans as long as they go (45 m)
    expect(built.piers.length).toBe(Math.round(300 / 45) - 1)
    expect(built.missing).toBe(0)
    // the structure reaches below the ground (footings), and no higher than the deck
    const ys = heights((built.group.children[3] as THREE.Mesh).geometry)
    expect(Math.min(...ys)).toBeLessThan(0)
    expect(Math.max(...ys)).toBeLessThan(60)
    built.dispose()
  })

  it('builds a long plain bridge only near the rider, its piers where they stand on the whole of it', () => {
    const long: Bridge = { fromM: 0, toM: 6600, structure: 'truss' }
    const near = buildBridge(
      long,
      road(() => 40, 0),
      [],
      [2000, 3000],
    )
    const further = buildBridge(
      long,
      road(() => 40, 0),
      [],
      [2250, 3250],
    )
    for (const m of near.piers) expect(m).toBeGreaterThanOrEqual(2000)
    for (const m of near.piers) expect(m).toBeLessThanOrEqual(3000)
    // the same piers where the two overlap
    expect(near.piers.filter((m) => m >= 2250)).toEqual(further.piers.filter((m) => m <= 3000))
    const ys = (built: typeof near) => {
      const p = (built.group.children[0] as THREE.Mesh).geometry.getAttribute('position')
      let min = Infinity
      let max = -Infinity
      for (let i = 0; i < p.count; i++) {
        min = Math.min(min, -p.getZ(i))
        max = Math.max(max, -p.getZ(i))
      }
      return [min, max]
    }
    const [south, north] = ys(near)
    expect(south).toBeGreaterThan(1990)
    expect(north).toBeLessThan(3010)
  })

  it('builds no pier where the ground comes up under the deck, and says so where it is not known yet', () => {
    expect(
      buildBridge(
        beam,
        road(() => 60, 59.5),
      ).piers,
    ).toEqual([])
    const unknown = buildBridge(
      beam,
      road(() => 60, null),
    )
    expect(unknown.piers).toEqual([])
    expect(unknown.missing).toBeGreaterThan(0)
  })

  it('hangs a suspension bridge from its towers: over the tower top, down to the deck at its ends', () => {
    const built = buildBridge(
      golden,
      road(() => 60, 0),
      [{ atM: 620, topEle: 225, colour: '#bf4e3b' }],
    )
    const at = (m: number) => built.cable.reduce((a, b) => (Math.abs(b[0] - m) < Math.abs(a[0] - m) ? b : a))[1]
    expect(at(620)).toBeGreaterThan(220)
    expect(at(0)).toBeCloseTo(61.2, 0)
    expect(at(983)).toBeCloseTo(61.2, 0)
    // rising all the way to the tower, and falling after it
    for (let m = 20; m <= 600; m += 20) expect(at(m)).toBeGreaterThan(at(m - 20))
    for (let m = 660; m <= 960; m += 20) expect(at(m)).toBeLessThan(at(m - 20))
    // in the tower's paint
    expect(((built.group.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()).toBe(new THREE.Color('#bf4e3b').getHexString())
  })

  it('sags a span between two towers to just over the deck in its middle', () => {
    const built = buildBridge(
      { fromM: 0, toM: 1000, structure: 'suspension' },
      road(() => 40, 0),
      [
        { atM: 200, topEle: 160, colour: null },
        { atM: 800, topEle: 160, colour: null },
      ],
    )
    const lowest = built.cable.filter(([m]) => m > 200 && m < 800).reduce((a, b) => (b[1] < a[1] ? b : a))
    expect(lowest[0]).toBeGreaterThan(480)
    expect(lowest[0]).toBeLessThan(520)
    expect(lowest[1]).toBeCloseTo(42, 0)
  })
})

describe('arches', () => {
  it('hangs a wide, shallow span from an arch over the deck, with no piers in the water under it', () => {
    // 1.2 km at 49 m over the water, the middle 500 m deep water and the approaches over land 20 m up
    const sydney: BridgeRoad = { ...road(() => 49, 0), ground: (_lon, lat) => (Math.abs((lat - LAT0) * M_PER_DEG - 600) < 250 ? 0 : 29) }
    const built = buildBridge({ fromM: 0, toM: 1200, structure: 'arch' }, sydney)
    expect(built.arch?.through).toBe(true)
    expect(built.arch!.toM - built.arch!.fromM).toBeGreaterThan(450)
    expect(built.arch!.crown).toBeGreaterThan(49 + 70)
    expect(built.piers.some((m) => m > built.arch!.fromM && m < built.arch!.toM)).toBe(false)
    expect(built.piers.length).toBeGreaterThan(0)
  })

  it('carries the deck over a gorge on an arch under it', () => {
    const gorge: BridgeRoad = { ...road(() => 85, 0), ground: (_lon, lat) => Math.abs((lat - LAT0) * M_PER_DEG - 110) * 0.9 }
    const built = buildBridge({ fromM: 0, toM: 220, structure: 'arch' }, gorge)
    expect(built.arch?.through).toBe(false)
    expect(built.arch!.crown).toBeLessThan(85)
    expect(built.arch!.spring).toBeLessThan(40)
  })

  it('builds a plain bridge where nothing under it is deep enough for an arch', () => {
    expect(
      buildBridge(
        { fromM: 0, toM: 200, structure: 'arch' },
        road(() => 6, 0),
      ).arch,
    ).toBeNull()
  })
})

describe('suspended', () => {
  it('hangs a bridge from cables only where the map says it is a suspension bridge, and it has towers or the length for them', () => {
    expect(suspended(golden, [])).toBe(true)
    expect(suspended({ fromM: 1073, toM: 1423, structure: 'suspension' }, [])).toBe(false)
    expect(suspended({ fromM: 1073, toM: 1423, structure: 'suspension' }, [{ atM: 1200, topEle: 150, colour: null }])).toBe(true)
    expect(suspended({ fromM: 0, toM: 2000, structure: 'arch' }, [])).toBe(false)
  })
})

describe('towersFrom', () => {
  it('finds the towers among the tall shapes along a bridge, one per group, as high as the tallest of it', () => {
    const towers = towersFrom(
      [
        { m: 610, top: 225, colour: '#bf4e3b' },
        { m: 630, top: 200, colour: '#bf4e3b' },
        { m: 625, top: 30, colour: null },
        { m: 50, top: 70, colour: null },
      ],
      () => 60,
    )
    expect(towers).toHaveLength(1)
    expect(towers[0]!.atM).toBeCloseTo(620, 0)
    expect(towers[0]!.topEle).toBe(225)
    expect(towers[0]!.colour).toBe('#bf4e3b')
  })
})
