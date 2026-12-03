// The seven progression categories and their power bands, as fractions of FTP.
// The bands don't overlap. Endurance, VO2 max, anaerobic and sprint are the
// Coggan zones; tempo and threshold are split at 88 % and 95 % to make room for
// sweet spot, the same split the AI plan import uses (core/ai/prompts.ts).

import { COGGAN_POWER } from '../metrics/zones'

export type Category = 'endurance' | 'tempo' | 'sweetSpot' | 'threshold' | 'vo2max' | 'anaerobic' | 'sprint'

/** Easiest to hardest. */
export const CATEGORIES: readonly Category[] = ['endurance', 'tempo', 'sweetSpot', 'threshold', 'vo2max', 'anaerobic', 'sprint']

/** One number per category: a level, seconds in a band, an effective time. */
export type Levels = Record<Category, number>

export interface Band {
  /** Inclusive lower bound, fraction of FTP. */
  readonly lo: number
  /** Exclusive upper bound, or null for the open top band. */
  readonly hi: number | null
}

const edge = (zoneId: number, side: 'lo' | 'hi'): number => {
  const z = COGGAN_POWER.zones.find((x) => x.id === zoneId)
  const v = z?.[side]
  if (typeof v !== 'number') throw new Error(`Coggan zone ${zoneId} has no ${side} edge`)
  return v
}

/** Where sweet spot starts and threshold starts: the only edges that aren't Coggan's. */
export const SWEET_SPOT_LO = 0.88
export const THRESHOLD_LO = 0.95

export const BANDS: Readonly<Record<Category, Band>> = {
  endurance: { lo: edge(2, 'lo'), hi: edge(2, 'hi') },
  tempo: { lo: edge(3, 'lo'), hi: SWEET_SPOT_LO },
  sweetSpot: { lo: SWEET_SPOT_LO, hi: THRESHOLD_LO },
  threshold: { lo: THRESHOLD_LO, hi: edge(4, 'hi') },
  vo2max: { lo: edge(5, 'lo'), hi: edge(5, 'hi') },
  anaerobic: { lo: edge(6, 'lo'), hi: edge(6, 'hi') },
  sprint: { lo: edge(7, 'lo'), hi: null },
}

export const CATEGORY_LABEL: Readonly<Record<Category, string>> = {
  endurance: 'Endurance',
  tempo: 'Tempo',
  sweetSpot: 'Sweet spot',
  threshold: 'Threshold',
  vo2max: 'VO2 max',
  anaerobic: 'Anaerobic',
  sprint: 'Sprint',
}

/** The label as it reads mid-sentence: lower case, except VO2. */
export const CATEGORY_IN_TEXT: Readonly<Record<Category, string>> = {
  endurance: 'endurance',
  tempo: 'tempo',
  sweetSpot: 'sweet spot',
  threshold: 'threshold',
  vo2max: 'VO2 max',
  anaerobic: 'anaerobic',
  sprint: 'sprint',
}

/** 0-based Coggan zone whose colour a category borrows. Sweet spot and threshold share Z4, so both are always labelled. */
export const CATEGORY_ZONE: Readonly<Record<Category, number>> = {
  endurance: 1,
  tempo: 2,
  sweetSpot: 3,
  threshold: 3,
  vo2max: 4,
  anaerobic: 5,
  sprint: 6,
}

/** The band a fraction of FTP falls in, or null below endurance (recovery). */
export function bandOf(fraction: number): Category | null {
  for (let i = CATEGORIES.length - 1; i >= 0; i--) {
    const c = CATEGORIES[i]
    if (c && fraction >= BANDS[c].lo) return c
  }
  return null
}

/** A Levels record with every category set to `v`. */
export function levelsOf(v: number): Levels {
  return { endurance: v, tempo: v, sweetSpot: v, threshold: v, vo2max: v, anaerobic: v, sprint: v }
}

/** Applies `f` to each category. */
export function mapLevels(f: (c: Category) => number): Levels {
  return {
    endurance: f('endurance'),
    tempo: f('tempo'),
    sweetSpot: f('sweetSpot'),
    threshold: f('threshold'),
    vo2max: f('vo2max'),
    anaerobic: f('anaerobic'),
    sprint: f('sprint'),
  }
}
