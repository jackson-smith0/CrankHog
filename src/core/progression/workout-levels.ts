// A planned workout's level in each category: the ride scorer run on the
// workout's own targets. Targets in % FTP make the result the same at any FTP;
// targets in watts are read against the FTP given.

import { compileWorkout, type Timeline } from '../workout/compile'
import type { Workout } from '../workout/model'
import { estimatedWatts } from '../workout/stats'
import type { Sample } from '../metrics/sample'
import { CATEGORIES, type Category, type Levels } from './bands'
import { scoreEffort, type RideScore } from './score'

/**
 * What a max effort of this length is likely to average, as a fraction of FTP,
 * for scoring only (TSS estimates keep MAXEFFORT_ESTIMATE_FTP). The 8- and
 * 20-minute rows are the FTP test factors (FTP = 0.9 × 8 min, 0.95 × 20 min).
 */
export function maxEffortFraction(durationS: number): number {
  if (durationS <= 20) return 2.0
  if (durationS <= 60) return 1.6
  if (durationS <= 300) return 1.2
  if (durationS <= 480) return 1.11
  if (durationS <= 1200) return 1.053
  return 1.0
}

/** The workout as fractions of FTP, one per second. Free-ride seconds are null: nothing is known about them. */
export function workoutFractions(input: Workout | Timeline, ftpW: number): Sample[] {
  if (!Number.isFinite(ftpW) || ftpW <= 0) throw new RangeError('ftpW must be a positive number of watts')
  const tl = 'steps' in input ? input : compileWorkout(input)
  const out: Sample[] = []
  let si = 0
  const bins = Math.floor(tl.durationS + 1e-9)
  for (let k = 0; k < bins; k++) {
    const mid = k + 0.5
    while (si < tl.steps.length - 1 && mid >= (tl.steps[si]?.endS ?? Infinity)) si++
    const step = tl.steps[si]
    if (!step) break
    if (step.kind === 'freeride') out.push(null)
    else if (step.kind === 'maxeffort') out.push(maxEffortFraction(step.durationS))
    else out.push(estimatedWatts(step, mid, ftpW) / ftpW)
  }
  return out
}

export interface WorkoutLevels {
  levels: Levels
  /** The category the workout trains, or null for a recovery workout. */
  primary: Category | null
  score: RideScore
}

/** Below this nothing counts as the workout's category. */
const MIN_PRIMARY_LEVEL = 0.25

/**
 * The hardest category whose level is within one of the top level. That makes
 * 2×20 at threshold a threshold workout, though it scores almost as much sweet spot.
 */
export function primaryCategory(levels: Levels): Category | null {
  let top = 0
  for (const c of CATEGORIES) top = Math.max(top, levels[c])
  if (top < MIN_PRIMARY_LEVEL) return null
  for (let i = CATEGORIES.length - 1; i >= 0; i--) {
    const c = CATEGORIES[i]
    if (c && levels[c] >= MIN_PRIMARY_LEVEL && levels[c] >= top - 1) return c
  }
  return null
}

export function workoutLevels(input: Workout | Timeline, ftpW: number): WorkoutLevels {
  const score = scoreEffort(workoutFractions(input, ftpW))
  return { levels: score.levels, primary: primaryCategory(score.levels), score }
}
