// The cached score of one stored ride: what the scorer made of its power, at
// the FTP it was scored at, plus the levels of the workout it followed. The
// renderer keeps these in a derived table and rebuilds any that are stale.

import type { Workout } from '../workout/model'
import { primaryCategory, workoutLevels } from './workout-levels'
import type { Category, Levels } from './bands'
import { SCORER_VERSION, scoreEffort, toFractions, type RideScore } from './score'

export interface PlannedLevels {
  primary: Category | null
  levels: Levels
}

export interface RideScoreRow {
  rideId: string
  /** SCORER_VERSION at the time; an older row is scored again. */
  version: number
  /** The FTP the ride was scored at; a different scoring FTP means it is scored again. */
  ftpW: number
  /** Null when the ride has no power, or its power has no second-by-second readings to score. */
  score: RideScore | null
  /** The planned workout's levels, when the ride followed one. */
  planned: PlannedLevels | null
  /**
   * True when the ride has power but no streams were stored with it (older
   * versions and some imports kept none). Its score is null, and it is scored
   * again if streams turn up later, as cloud sync can bring them after the ride.
   */
  noStreams?: boolean
}

/** Why a ride with power has no score: no streams at all, or streams whose power has no readings. */
export type Unscored = 'no-streams' | 'no-power'

/** The levels of the workout a ride carried (its frozen JSON copy), or null when there was none or it can't be read. */
export function plannedLevels(workoutJson: string | undefined, ftpW: number): PlannedLevels | null {
  if (!workoutJson) return null
  try {
    const w = JSON.parse(workoutJson) as Workout
    if (!w || !Array.isArray(w.segments) || w.ftpTest) return null
    const r = workoutLevels(w, ftpW)
    return { primary: primaryCategory(r.levels), levels: r.levels }
  } catch {
    return null
  }
}

/** `noStreams` marks a ride with power whose streams weren't stored. */
export function scoreRide(input: { rideId: string; power: ArrayLike<number | null> | null; ftpW: number; workoutJson?: string; noStreams?: boolean }): RideScoreRow {
  const fractions = input.power ? toFractions(input.power, input.ftpW) : []
  const hasPower = fractions.some((v) => v !== null)
  return {
    rideId: input.rideId,
    version: SCORER_VERSION,
    ftpW: input.ftpW,
    score: hasPower ? scoreEffort(fractions) : null,
    planned: plannedLevels(input.workoutJson, input.ftpW),
    ...(input.noStreams ? { noStreams: true } : {}),
  }
}

/** True when a cached row must be scored again: missing, an older scorer, or a different scoring FTP. */
export function isStale(row: RideScoreRow | undefined, ftpW: number): boolean {
  return !row || row.version !== SCORER_VERSION || row.ftpW !== ftpW
}

/** True when a ride must be scored (again): its row is stale, or it was scored without streams that are here now. */
export function needsScoring(row: RideScoreRow | undefined, ftpW: number, hasStreams: boolean): boolean {
  return isStale(row, ftpW) || (row!.noStreams === true && hasStreams)
}

/** Why a scored row has no score, or null when it has one. */
export function unscoredReason(row: RideScoreRow): Unscored | null {
  if (row.score) return null
  return row.noStreams ? 'no-streams' : 'no-power'
}
