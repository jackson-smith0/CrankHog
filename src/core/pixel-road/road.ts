// The drawn road. It rolls for looks only: the trainer never feels these hills,
// and the ride's real grade is what the metrics show. The slope here only
// tilts the riders and stands them up on the steep bits.
import { BIOMES, biomeAt, weightOf, type World } from './biomes'
import { clamp, fbm, lerp, smooth } from './noise'

/** Art pixels per metre of road. */
export const PX_PER_M = 10
/** The road never strays further than this from its base line, art px (proved by a test). */
export const ROAD_HEIGHT_MAX = 20
/** The bridge deck's height, art px above the base line. */
const DECK = 6
/** Each city biome has one bridge this long, eased onto over this much road. */
const BRIDGE_M = 220
const BRIDGE_EASE_M = 26

/** Height of the road above its base line at a distance, art px (up is positive). */
export function roadHeight(world: World, m: number): number {
  const mix = biomeAt(world, m)
  const amp = lerp(BIOMES[mix.a].hill, BIOMES[mix.b].hill, mix.t)
  const wx = m * PX_PER_M
  const p1 = (world.seed % 997) / 97
  const p2 = (world.seed % 991) / 61
  const h = amp * (0.55 * Math.sin(wx / 230 + p1) + 0.3 * Math.sin(wx / 97 + p2) + 0.6 * (fbm(wx / 310, world.seed) - 0.5))
  const f = cityBridgeAt(world, m)
  return f > 0 ? lerp(h, DECK, f) : h
}

/** Slope of the drawn road, art px per art px (positive is uphill). */
export function roadSlope(world: World, m: number): number {
  return (roadHeight(world, m + 0.6) - roadHeight(world, m - 0.6)) / (1.2 * PX_PER_M)
}

/** The drawn gradient in percent, with the usual side-view exaggeration. For the riders' pose only, never for the metrics. */
export function visualGradePct(world: World, m: number): number {
  return roadSlope(world, m) * 80
}

/** How far onto the city's bridge a distance is: 0 off it, 1 on the deck. */
export function cityBridgeAt(world: World, m: number): number {
  const s = world.segmentAt(m)
  if (s.biome !== 'city') return 0
  const mid = s.startM + s.lengthM * 0.45
  const b0 = mid - BRIDGE_M / 2
  const b1 = mid + BRIDGE_M / 2
  if (m <= b0 || m >= b1) return 0
  // stay clear of the blends, where the next biome takes over
  if (weightOf(biomeAt(world, m), 'city') < 1) return 0
  return smooth(clamp(Math.min(m - b0, b1 - m) / BRIDGE_EASE_M, 0, 1))
}
