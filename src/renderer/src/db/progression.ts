// Progression levels and power skills from the stored rides. Each ride's
// score lives in the derived rideScores table; ensureRideScores fills in any
// that are missing or stale (a new scorer version, or a different scoring
// FTP), a few rides at a time, never while a ride is recording.
import { foldProgression, scoringFtp, type FtpPoint, type ProgressionRide, type ProgressionState } from '@core/progression/progression'
import { isStale, needsScoring, scoreRide, unscoredReason, type RideScoreRow } from '@core/progression/ride-score'
import { powerSkills, skillsWeightKg, WEIGHT_LOOKAHEAD_DAYS, type PowerSkills, type WeightPoint } from '@core/progression/power-skills'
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

/** The ids of the rides that have streams, without reading the streams. */
async function streamIds(): Promise<Set<string>> {
  return new Set((await db().rideStreams.toCollection().primaryKeys()) as string[])
}

/** The rides that need a score, with the FTP to score each at. */
async function staleRides(streamsMayArrive: boolean): Promise<{ ride: RideSummary; ftpW: number }[]> {
  const [rides, ftp, rows, withStreams] = await Promise.all([db().rides.toArray(), ftpHistory(), db().rideScores.toArray(), streamIds()])
  const points = toPoints(ftp)
  const byId = new Map(rows.map((r) => [r.rideId, r]))
  const out: { ride: RideSummary; ftpW: number }[] = []
  for (const ride of rides) {
    const ftpW = scoringFtp(ride.startedAt, ride.athlete?.ftpW ?? 0, points)
    if (ftpW === null) continue
    const hasStreams = withStreams.has(ride.id)
    if (!needsScoring(byId.get(ride.id), ftpW, hasStreams)) continue
    // cloud sync brings a ride before its streams: wait for the pass to finish
    if (ride.avgPower !== null && !hasStreams && streamsMayArrive) continue
    out.push({ ride, ftpW })
  }
  return out
}

async function backfill(streamsMayArrive: boolean): Promise<void> {
  const todo = await staleRides(streamsMayArrive)
  if (todo.length === 0) return
  report({ done: 0, total: todo.length })
  for (let i = 0; i < todo.length; i += CHUNK) {
    if (rideStore.getState().active) break
    const chunk = todo.slice(i, i + CHUNK)
    const withPower = chunk.filter((t) => t.ride.avgPower !== null)
    const streams = await db().rideStreams.bulkGet(withPower.map((t) => t.ride.id))
    const byId = new Map(withPower.map((t, k) => [t.ride.id, streams[k]]))
    // a ride with power and no streams gets a row with no score, marked so it
    // is scored again if its streams turn up
    const rows: RideScoreRow[] = chunk.map(({ ride, ftpW }) => {
      const s = byId.get(ride.id)
      return scoreRide({ rideId: ride.id, power: s?.power ?? null, ftpW, workoutJson: ride.workoutJson, noStreams: ride.avgPower !== null && !s })
    })
    await db().rideScores.bulkPut(rows)
    report({ done: Math.min(todo.length, i + CHUNK), total: todo.length })
    await yieldToUi()
  }
  report(null)
}

let streamsMayArrive = false

/**
 * Scores every ride that needs it. One run at a time; a call during a run
 * queues one more. `streamsMayArrive` is true while cloud sync has a pass to
 * finish: a ride with power and no streams then waits instead of being marked
 * as having none.
 */
export function ensureRideScores(opts: { streamsMayArrive?: boolean } = {}): Promise<void> {
  streamsMayArrive = opts.streamsMayArrive ?? false
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      do {
        again = false
        await backfill(streamsMayArrive)
      } while (again && !rideStore.getState().active)
    } finally {
      running = null
      report(null)
    }
  })()
  return running
}

/**
 * Where a ride with power stands:
 * - counted: in the levels (simulated: scored, but simulated rides never count);
 * - no-ftp: left out, because no FTP was set near it;
 * - pending: waiting to be scored, or scored again;
 * - awaiting-streams: waiting to be scored, and its streams aren't here (cloud sync may still bring them);
 * - no-streams: not scored, because no streams were stored with it;
 * - no-power: not scored, because its streams have no power readings.
 */
export type RideStatus = 'counted' | 'simulated' | 'no-ftp' | 'pending' | 'awaiting-streams' | 'no-streams' | 'no-power'

export interface ProgressionData {
  state: ProgressionState
  /** Real rides that count. */
  scored: number
  /** Real rides with power left out because no FTP was set near them. */
  uncounted: number
  /** Real rides with power still waiting for a score. */
  pending: number
  /** Of those, the ones whose streams aren't here yet. */
  awaitingStreams: number
  /** Real rides with power that can't be scored: no second-by-second power readings. */
  unscorable: number
  /** Every ride with power, simulated or not, by id. */
  status: Record<string, RideStatus>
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

/** Where one ride with power stands (see RideStatus), and its replay entry when it counts. */
function rideStatus(ride: RideSummary, row: RideScoreRow | undefined, ftpW: number | null, hasStreams: boolean): { status: RideStatus; counted: ProgressionRide | null } {
  if (ftpW === null) return { status: 'no-ftp', counted: null }
  if (needsScoring(row, ftpW, hasStreams)) return { status: hasStreams ? 'pending' : 'awaiting-streams', counted: null }
  const why = unscoredReason(row!)
  if (why) return { status: why, counted: null }
  if (ride.simulated) return { status: 'simulated', counted: null }
  return { status: 'counted', counted: progressionRide(ride, row, ftpW) }
}

export async function progressionData(now = Date.now()): Promise<ProgressionData> {
  const [rides, ftp, rows, withStreams] = await Promise.all([db().rides.toArray(), ftpHistory(), db().rideScores.toArray(), streamIds()])
  const points = toPoints(ftp)
  const byId = new Map(rows.map((r) => [r.rideId, r]))
  const counted: ProgressionRide[] = []
  const status: Record<string, RideStatus> = {}
  const tally: Record<RideStatus, number> = { counted: 0, simulated: 0, 'no-ftp': 0, pending: 0, 'awaiting-streams': 0, 'no-streams': 0, 'no-power': 0 }
  for (const ride of rides) {
    // a ride without power has nothing to count or explain
    if (ride.avgPower === null) continue
    const ftpW = scoringFtp(ride.startedAt, ride.athlete?.ftpW ?? 0, points)
    const r = rideStatus(ride, byId.get(ride.id), ftpW, withStreams.has(ride.id))
    status[ride.id] = r.status
    if (ride.simulated) continue
    tally[r.status]++
    if (r.counted) counted.push(r.counted)
  }
  return {
    state: foldProgression({ rides: counted, ftpHistory: points, now }),
    scored: counted.length,
    uncounted: tally['no-ftp'],
    pending: tally.pending + tally['awaiting-streams'],
    awaitingStreams: tally['awaiting-streams'],
    unscorable: tally['no-streams'] + tally['no-power'],
    status,
  }
}

export interface PowerSkillsData {
  skills: PowerSkills
  sex: 'female' | 'male' | null
  /** False until the rider sets a weight: W/kg needs a real one, not the 75 kg default. */
  weightSet: boolean
  /** Real rides with power left out because no weight was set near them. */
  unweighed: number
  /** Of those, the ones a weight set now would bring in: the last WEIGHT_LOOKAHEAD_DAYS days. */
  unweighedRecent: number
}

/** Power skills from each real ride's mean-max power and weight on the day. No streams needed. */
export async function powerSkillsData(now = Date.now()): Promise<PowerSkillsData> {
  const [rides, profile, profiles] = await Promise.all([realRides(0), currentProfile(now), db().profile.toArray()])
  const sex = profile?.sex ?? null
  const weights: WeightPoint[] = profiles.flatMap((p) => (p.weightKg && p.weightKg > 0 ? [{ date: p.from, weightKg: p.weightKg }] : []))
  const recentFrom = now - WEIGHT_LOOKAHEAD_DAYS * 86_400_000
  let unweighed = 0
  let unweighedRecent = 0
  const skills = powerSkills({
    rides: rides.map((r) => {
      const weightKg = skillsWeightKg(r.startedAt, r.athlete?.weightKg ?? 0, weights)
      if (weightKg === null && r.avgPower !== null && (r.mmp?.length ?? 0) > 0) {
        unweighed++
        if (r.startedAt >= recentFrom) unweighedRecent++
      }
      return { startedAt: r.startedAt, weightKg: weightKg ?? 0, mmp: r.mmp ?? [] }
    }),
    sex: sex ?? 'male',
    now,
  })
  return { skills, sex, weightSet: (profile?.weightKg ?? 0) > 0, unweighed, unweighedRecent }
}
