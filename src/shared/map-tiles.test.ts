import { describe, expect, it } from 'vitest'
import { IMAGERY, MAP_TILE_ORIGINS, originOf } from './map-tiles'

describe('aerial photo sources', () => {
  it('each has its own id', () => {
    expect(new Set(IMAGERY.map((s) => s.id)).size).toBe(IMAGERY.length)
  })

  it.each(IMAGERY.map((s) => [s.id, s] as const))('%s is https, allowed by the security policy, and shaped for MapLibre', (_id, s) => {
    expect(s.tiles.startsWith('https://')).toBe(true)
    expect(MAP_TILE_ORIGINS).toContain(originOf(s.tiles))
    expect(/\{z\}.*\{x\}.*\{y\}|\{z\}.*\{y\}.*\{x\}|\{bbox-epsg-3857\}/.test(s.tiles)).toBe(true)
    expect(s.maxzoom).toBeGreaterThanOrEqual(10)
    expect(s.maxzoom).toBeLessThanOrEqual(22)
    expect(s.attribution.trim()).not.toBe('')
  })

  it.each(IMAGERY.filter((s) => s.bounds).map((s) => [s.id, s.bounds!] as const))('%s has a box the right way round', (_id, [w, s, e, n]) => {
    expect(w).toBeLessThan(e)
    expect(s).toBeLessThan(n)
    expect(w).toBeGreaterThanOrEqual(-180)
    expect(e).toBeLessThanOrEqual(180)
    expect(s).toBeGreaterThanOrEqual(-85.06)
    expect(n).toBeLessThanOrEqual(85.06)
  })

  it('lists each host once, as a bare origin', () => {
    expect(new Set(MAP_TILE_ORIGINS).size).toBe(MAP_TILE_ORIGINS.length)
    for (const o of MAP_TILE_ORIGINS) expect(o).toMatch(/^https:\/\/[a-z0-9.-]+(:\d+)?$/)
  })
})
