// Progression levels and power skills from the stored rides. Each ride's
// score lives in the derived rideScores table; ensureRideScores fills in any
// that are missing or stale (a new scorer version, or a different scoring
// FTP), a few rides at a time, never while a ride is recording.
import { foldProgression, scoringFtp, type FtpPoint, type ProgressionRide, type ProgressionState } from '@core/progression/progression'
import { isStale, scoreRide, type RideScoreRow } from '@core/progression/ride-score'
import { powerSkills, type PowerSkills } from '@core/progression/power-skills'
import type { RideSummary } from '@core/ride/types'
import { rideStore } from '../stores/ride'
import { currentProfile, ftpHistory } from './athlete-repo'
import { db } from './db'
import { realRides } from './fitness'

const CHUNK = 10

export interface BackfillProgress {
  done: number
  total: number
}

type Listener = (p: BackfillProgress | null) => void
const listeners = new Set<Listener>()
let progress: BackfillProgress | null = null
let running: Promise<void> | null = null
let again = false

function report(p: BackfillProgress | null): void {
  progress = p
  for (const l of listeners) l(p)
}

/** The backfill's progress while it runs, null otherwise. */
export function backfillProgress(): BackfillProgress | null {
  return progress
}

export function onBackfillProgress(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

const toPoints = (rows: { date: number; ftpW: number }[]): FtpPoint[] => rows.map((r) => ({ date: r.date, ftpW: r.ftpW }))

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** The rides whose score row is missing or stale, with the FTP to score each at. */
async function staleRides(): Promise<{ ride: RideSummary; ftpW: number }[]> {
  const [rides, ftp, rows] = await Promise.all([db().rides.toArray(), ftpHistory(), db().rideScores.toArray()])
  const points = toPoints(ftp)
  const byId = new Map(rows.map((r) => [r.rideId, r]))
  const out: { ride: RideSummary; ftpW: number }[] = []
  for (const ride of rides) {
    const ftpW = scoringFtp(ride.startedAt, ride.athlete?.ftpW ?? 0, points)
    if (ftpW !== null && isStale(byId.get(ride.id), ftpW)) out.push({ ride, ftpW })
  }
  return out
}

async function backfill(): Promise<void> {
  const todo = await staleRides()
  if (todo.length === 0) return
  report({ done: 0, total: todo.length })
  for (let i = 0; i < todo.length; i += CHUNK) {
    if (rideStore.getState().active) break
    const chunk = todo.slice(i, i + CHUNK)
    const withPower = chunk.filter((t) => t.ride.avgPower !== null)
    const streams = await db().rideStreams.bulkGet(withPower.map((t) => t.ride.id))
    const byId = new Map(withPower.map((t, k) => [t.ride.id, streams[k]]))
    // a ride with power whose streams haven't arrived yet (cloud sync brings
    // the ride first) stays unscored, so it is scored once they are here
    const rows: RideScoreRow[] = chunk
      .filter(({ ride }) => ride.avgPower === null || byId.get(ride.id))
      .map(({ ride, ftpW }) => scoreRide({ rideId: ride.id, power: byId.get(ride.id)?.power ?? null, ftpW, workoutJson: ride.workoutJson }))
    await db().rideScores.bulkPut(rows)
    report({ done: Math.min(todo.length, i + CHUNK), total: todo.length })
    await yieldToUi()
  }
  report(null)
}

/** Scores every ride that needs it. One run at a time; a call during a run queues one more. */
export function ensureRideScores(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      do {
        again = false
        await backfill()
      } while (again && !rideStore.getState().active)
    } finally {
      running = null
      report(null)
    }
  })()
  return running
}

export interface ProgressionData {
  state: ProgressionState
  /** Real rides that count. */
  scored: number
  /** Rides with power left out because no FTP was set near them. */
  uncounted: number
  /** Rides still waiting for a score. */
  pending: number
}

/** The ride a progression replay sees, or null when it doesn't count. */
export function progressionRide(ride: RideSummary, row: RideScoreRow | undefined, ftpW: number | null): ProgressionRide | null {
  if (ftpW === null || !row?.score || isStale(row, ftpW)) return null
  return {
    id: ride.id,
    startedAt: ride.startedAt,
    name: ride.name,
    kind: ride.kind,
    ftpW,
    levels: row.score.levels,
    planned: row.planned,
    rpe: ride.rpe,
    feel: ride.feel,
  }
}

export async function progressionData(now = Date.now()): Promise<ProgressionData> {
  const [rides, ftp, rows] = await Promise.all([realRides(0), ftpHistory(), db().rideScores.toArray()])
  const points = toPoints(ftp)
  const byId = new Map(rows.map((r) => [r.rideId, r]))
  const counted: ProgressionRide[] = []
  let uncounted = 0
  let pending = 0
  for (const ride of rides) {
    const ftpW = scoringFtp(ride.startedAt, ride.athlete?.ftpW ?? 0, points)
    if (ftpW === null) {
      if (ride.avgPower !== null) uncounted++
      continue
    }
    const row = byId.get(ride.id)
    if (isStale(row, ftpW)) {
      pending++
      continue
    }
    const p = progressionRide(ride, row, ftpW)
    if (p) counted.push(p)
  }
  return { state: foldProgression({ rides: counted, ftpHistory: points, now }), scored: counted.length, uncounted, pending }
}

export interface PowerSkillsData {
  skills: PowerSkills
  sex: 'female' | 'male' | null
}

/** Power skills from each real ride's mean-max power and weight on the day. No streams needed. */
export async function powerSkillsData(now = Date.now()): Promise<PowerSkillsData> {
  const [rides, profile] = await Promise.all([realRides(0), currentProfile()])
  const sex = profile?.sex ?? null
  const skills = powerSkills({
    rides: rides.map((r) => ({ startedAt: r.startedAt, weightKg: r.athlete?.weightKg ?? 0, mmp: r.mmp ?? [] })),
    sex: sex ?? 'male',
    now,
  })
  return { skills, sex }
}
