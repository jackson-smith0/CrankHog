// Scores one ride, or one planned workout, for each progression category.
//
// The input is power as a fraction of FTP, one sample per second, null where
// power was missing. For each category the scorer finds the work done at or
// above the band's floor, groups repeated efforts into sets, and turns them
// into an effective time E. Longer sets, more of them, higher intensity within
// the band and shorter recoveries all raise E. E then maps to a level from 0 to
// 10. The constants are CrankHog's own, calibrated against the built-in
// workouts (see calibration.test.ts), so 2×20 min at threshold is about 5.5.

import { isValidSample, type Sample } from '../metrics/sample'
import { BANDS, CATEGORIES, levelsOf, mapLevels, bandOf, type Category, type Levels } from './bands'

/** Bump when the scoring changes, so cached ride scores are recomputed. */
export const SCORER_VERSION = 1

export interface RideScore {
  /** Level per category, 0–10 (0: none of that work). */
  levels: Levels
  /** Seconds in each band, from the raw 1 s values. */
  bandS: Levels
  /** Seconds with power below the endurance band. */
  belowS: number
  /** Number of sprint efforts. */
  sprints: number
  /** Highest 1 s power as a fraction of FTP, or null with no power. */
  peak: number | null
  /** Effective time per category, before mapping to a level. For tuning and tests. */
  effective: Levels
}

interface Params {
  /** Centred rolling mean window, seconds. */
  window: number
  /** Efforts this close (seconds) are one effort. */
  dip: number
  /** Efforts join a set when the gap is at most min(setGap, setRatio × previous effort). */
  setGap: number
  setRatio: number
  /** Sets with less time on than this don't count. */
  minS: number
  /** Reference set length: longer sets are worth more than their seconds. */
  refS: number
  beta: number
  /** Exponent on the set's on-time fraction (work ÷ span). */
  gamma: number
  /** Short-recovery bonus: up to +alpha when recovery ÷ work is under r0. */
  alpha: number
  r0: number
  /** Effective time at level 1. */
  e1: number
  /**
   * An effort only counts when the rest after it is at least this many times
   * its length (or it is the last one). Anaerobic capacity needs full recovery;
   * short-rest surges (30/30s) train VO2 max instead.
   */
  minRecRatio?: number
}

const P: Readonly<Record<Exclude<Category, 'endurance' | 'sprint'>, Params>> = {
  tempo: { window: 30, dip: 20, setGap: 120, setRatio: 1, minS: 300, refS: 1800, beta: 0.6, gamma: 0.5, alpha: 0.2, r0: 0.5, e1: 850 },
  sweetSpot: { window: 30, dip: 15, setGap: 120, setRatio: 1, minS: 180, refS: 1200, beta: 0.6, gamma: 0.5, alpha: 0.2, r0: 0.5, e1: 800 },
  threshold: { window: 30, dip: 15, setGap: 240, setRatio: 1, minS: 120, refS: 1200, beta: 0.6, gamma: 0.5, alpha: 0.2, r0: 0.5, e1: 675 },
  vo2max: { window: 5, dip: 5, setGap: 60, setRatio: 1.5, minS: 30, refS: 180, beta: 0.5, gamma: 0.5, alpha: 0.2, r0: 1.5, e1: 560 },
  anaerobic: { window: 3, dip: 3, setGap: 0, setRatio: 1, minS: 15, refS: 60, beta: 0.3, gamma: 0.5, alpha: 0, r0: 1, e1: 185, minRecRatio: 2 },
}

const ENDURANCE = { window: 60, dip: 120, setGap: 300, minS: 600, perLevelS: 1800, rampS: 1800 } as const
const SPRINT = { dip: 2, minS: 5, capS: 20, e1: 50 } as const

/** A run of missing power longer than this always ends an effort. */
const MAX_NULL_GAP_S = 5
/** Slope of the log mapping: E10 ≈ 12.2 × E1. */
const LOG_SLOPE = 3.6

export const MAX_LEVEL = 10

interface Effort {
  start: number
  /** Exclusive. */
  end: number
  /** Sum of valid raw fractions and their count, over the span. */
  sum: number
  n: number
}

/** Maps an effective time to a level: linear up to 1, then logarithmic, capped at 10. */
export function levelFromEffective(e: number, e1: number): number {
  if (!(e > 0)) return 0
  if (e < e1) return e / e1
  return Math.min(MAX_LEVEL, 1 + LOG_SLOPE * Math.log(e / e1))
}

const round2 = (v: number) => Math.round(v * 100) / 100
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export function scoreEffort(fractions: readonly Sample[]): RideScore {
  const n = fractions.length
  const raw = new Float64Array(n)
  const valid = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const v = fractions[i]
    if (isValidSample(v)) {
      raw[i] = v
      valid[i] = 1
    }
  }
  // prefix sums for rolling means and for "is there a long null run in [a, b)"
  const sum = new Float64Array(n + 1)
  const cnt = new Int32Array(n + 1)
  const longNull = new Int32Array(n + 1)
  let run = 0
  const inLongRun = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    sum[i + 1] = (sum[i] ?? 0) + raw[i]!
    cnt[i + 1] = (cnt[i] ?? 0) + valid[i]!
    run = valid[i] ? 0 : run + 1
    if (run > MAX_NULL_GAP_S) for (let k = i - run + 1; k <= i; k++) inLongRun[k] = 1
  }
  for (let i = 0; i < n; i++) longNull[i + 1] = (longNull[i] ?? 0) + inLongRun[i]!
  const brokenBetween = (a: number, b: number) => b > a && (longNull[b] ?? 0) - (longNull[a] ?? 0) > 0

  // band seconds, peak
  const bandS = levelsOf(0)
  let belowS = 0
  let peak: number | null = null
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue
    const v = raw[i]!
    if (peak === null || v > peak) peak = v
    const b = bandOf(v)
    if (b) bandS[b]++
    else belowS++
  }

  const isWork = (i: number, lo: number) => valid[i] === 1 && raw[i]! >= lo

  /**
   * Efforts where the centred mean over `window` seconds stays at or above `lo`.
   * Each run's edges then snap to the raw seconds at or above `lo`, so a
   * structured 5-minute interval is 5 minutes long, not shortened by the
   * smoothing. Efforts within `dip` seconds of each other merge.
   */
  const efforts = (lo: number, window: number, dip: number): Effort[] => {
    const back = Math.floor((window - 1) / 2)
    const fwd = window - 1 - back
    const runs: [number, number][] = []
    let start = -1
    for (let i = 0; i <= n; i++) {
      let work = false
      if (i < n && valid[i] === 1) {
        const a = Math.max(0, i - back)
        const b = Math.min(n, i + fwd + 1)
        const c = (cnt[b] ?? 0) - (cnt[a] ?? 0)
        work = c >= window / 2 && ((sum[b] ?? 0) - (sum[a] ?? 0)) / c >= lo
      }
      if (work && start < 0) start = i
      else if (!work && start >= 0) {
        let s0 = start
        let e0 = i
        while (s0 > 0 && isWork(s0 - 1, lo)) s0--
        while (e0 < n && isWork(e0, lo)) e0++
        while (s0 < e0 && !isWork(s0, lo)) s0++
        while (e0 > s0 && !isWork(e0 - 1, lo)) e0--
        if (e0 > s0) runs.push([s0, e0])
        start = -1
      }
    }
    const out: Effort[] = []
    for (const [s0, e0] of runs) {
      const prev = out.at(-1)
      if (prev && s0 - prev.end <= dip && !brokenBetween(Math.min(prev.end, s0), Math.max(prev.end, s0))) prev.end = Math.max(prev.end, e0)
      else out.push({ start: s0, end: e0, sum: 0, n: 0 })
    }
    for (const e of out) {
      e.sum = (sum[e.end] ?? 0) - (sum[e.start] ?? 0)
      e.n = (cnt[e.end] ?? 0) - (cnt[e.start] ?? 0)
    }
    return out
  }

  interface WorkSet {
    start: number
    end: number
    onS: number
    sum: number
    n: number
  }
  const sets = (list: Effort[], setGap: number, setRatio: number): WorkSet[] => {
    const out: WorkSet[] = []
    let prevLen = 0
    for (const e of list) {
      const len = e.end - e.start
      const cur = out.at(-1)
      if (cur && e.start - cur.end <= Math.min(setGap, setRatio * prevLen) && !brokenBetween(cur.end, e.start)) {
        cur.end = e.end
        cur.onS += len
        cur.sum += e.sum
        cur.n += e.n
      } else out.push({ start: e.start, end: e.end, onS: len, sum: e.sum, n: e.n })
      prevLen = len
    }
    return out
  }

  const intensityWeight = (c: Category, mean: number) => {
    const { lo, hi } = BANDS[c]
    return hi === null ? 1 : 0.9 + 0.2 * clamp01((Math.min(mean, hi) - lo) / (hi - lo))
  }

  const effective = levelsOf(0)
  let sprints = 0

  for (const c of CATEGORIES) {
    const lo = BANDS[c].lo
    if (c === 'sprint') {
      for (const e of efforts(lo, 1, SPRINT.dip)) {
        const len = e.end - e.start
        if (len < SPRINT.minS || e.n === 0) continue
        sprints++
        const mean = e.sum / e.n
        effective.sprint += Math.min(len, SPRINT.capS) * Math.min(2, Math.max(1, mean / lo))
      }
      continue
    }
    if (c === 'endurance') {
      for (const s of sets(efforts(lo, ENDURANCE.window, ENDURANCE.dip), ENDURANCE.setGap, Infinity)) {
        if (s.onS < ENDURANCE.minS || s.n === 0) continue
        effective.endurance += s.onS * intensityWeight(c, s.sum / s.n) * Math.sqrt(Math.min(1, s.onS / ENDURANCE.rampS))
      }
      continue
    }
    const p = P[c]
    let found = efforts(lo, p.window, p.dip)
    const ratio = p.minRecRatio
    if (ratio !== undefined) found = found.filter((e, i) => {
      const next = found[i + 1]
      return !next || next.start - e.end >= ratio * (e.end - e.start)
    })
    const list = sets(found, p.setGap, p.setRatio).filter((s) => s.onS >= p.minS && s.n > 0)
    list.forEach((s, i) => {
      const f = s.onS / (s.end - s.start)
      const base = s.onS * (s.onS / p.refS) ** p.beta * intensityWeight(c, s.sum / s.n) * f ** p.gamma
      const next = list[i + 1]
      const rec = next ? 1 + p.alpha * Math.max(0, 1 - (next.start - s.end) / s.onS / p.r0) : 1
      effective[c] += base * rec
    })
  }

  const levels = mapLevels((c) => {
    const e = effective[c]
    if (c === 'endurance') return round2(Math.min(MAX_LEVEL, e / ENDURANCE.perLevelS))
    if (c === 'sprint') return round2(levelFromEffective(e, SPRINT.e1))
    return round2(levelFromEffective(e, P[c].e1))
  })

  return { levels, bandS, belowS, sprints, peak, effective: mapLevels((c) => Math.round(effective[c])) }
}

/** Power in watts (null or NaN = missing) as fractions of FTP. */
export function toFractions(power: ArrayLike<number | null>, ftpW: number): Sample[] {
  const out: Sample[] = new Array<Sample>(power.length)
  for (let i = 0; i < power.length; i++) {
    const w = power[i]
    out[i] = isValidSample(w ?? null) ? (w as number) / ftpW : null
  }
  return out
}
