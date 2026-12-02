import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { unzipSync } from 'fflate'
import { beforeEach, describe, expect, it } from 'vitest'
import type { RideRecord } from '@core/ride/recorder'
import { recordsToStreams } from '@core/ride/streams'
import type { RideSummary } from '@core/ride/types'
import { SCORER_VERSION } from '@core/progression/score'
import { currentProfile, updateProfile } from './athlete-repo'
import { createBackup, restoreBackup } from './backup'
import { CrankHogDb, db } from './db'
import { ensureRideScores, onBackfillProgress, powerSkillsData, progressionData } from './progression'
import { deleteRide } from './rides-repo'

// the schema 1.5.0 shipped with
const V7 = {
  rides: 'id, startedAt, kind, simulated, workoutId',
  rideStreams: 'rideId',
  workouts: 'id, name, source, updatedAt, favorite, *tags',
  ftpHistory: '++id, date, source',
  profile: '++id, from',
  kv: 'key',
  routes: 'id, name, importedAt',
  routeRides: 'rideId, routeId, startedAt',
  journeys: 'id, courseId, updatedAt',
  schedule: 'id, date, source',
  plans: 'id, updatedAt',
  activities: 'id, startedAt, sport, source, externalId',
  dayMarks: 'id, date, kind',
  sessionWorkouts: 'id, sport, name, updatedAt',
  syncState: 'id, kind',
}

const DAY = 86_400_000
const NOW = Date.now()
const T0 = NOW - 3 * DAY

/** 10 min easy, 2×20 at 97.5 % of 250 W with 5 min between, 10 min easy. */
const watts = (): (number | null)[] => [
  ...Array<number>(600).fill(150),
  ...Array<number>(1200).fill(244),
  ...Array<number>(300).fill(135),
  ...Array<number>(1200).fill(244),
  ...Array<number>(600).fill(125),
]

const rec = (t: number, power: number | null, startedAt: number): RideRecord => ({
  t, ts: startedAt + (t + 1) * 1000, power, cadence: 90, hr: 140, speed: 9, distance: t * 9,
  altitude: null, grade: null, targetW: null, lrBalance: null, coreTemp: null, skinTemp: null, smo2: null, lap: 0, rr: [],
})

const summary = (id: string, startedAt: number, over: Partial<RideSummary> = {}): RideSummary =>
  ({
    id, name: 'Threshold day', kind: 'free', simulated: false, startedAt, endedAt: startedAt + 3_900_000, elapsedS: 3900, movingS: 3900,
    distanceM: 35_000, elevationGainM: null, avgPower: 200, maxPower: 250, np: 215, intensityFactor: 0.86, tss: 80, kj: 780, vi: 1.07, wkg: 2.7,
    avgHr: 140, maxHr: 160, avgCadence: 90, maxCadence: 95, avgSpeed: 9, maxSpeed: 10, ef: 1.5, decouplingPct: null, powerZonesS: [], hrZonesS: [],
    mmp: [{ durationS: 300, watts: 244 }, { durationS: 1200, watts: 244 }], laps: [], athlete: { ftpW: 250, weightKg: 75 }, createdAt: 1, updatedAt: 1,
    ...over,
  }) as RideSummary

async function seedRide(id: string, startedAt = T0, over: Partial<RideSummary> = {}) {
  await db().rides.put(summary(id, startedAt, over))
  await db().rideStreams.put(recordsToStreams(id, watts().map((p, t) => rec(t, p, startedAt))))
}

beforeEach(async () => {
  await db().delete()
  await db().open()
  await db().ftpHistory.add({ date: T0 - 30 * DAY, ftpW: 250, source: 'manual' })
})

describe('database version 8', () => {
  it('upgrades a 1.5.0 database with an empty score table', async () => {
    const name = 'v8-upgrade-test'
    await Dexie.delete(name)
    const v7 = new Dexie(name)
    v7.version(7).stores(V7)
    await v7.open()
    await v7.table('rides').put(summary('old', T0))
    v7.close()
    const upgraded = new CrankHogDb(name)
    await upgraded.open()
    expect(await upgraded.rides.count()).toBe(1)
    expect(await upgraded.rideScores.count()).toBe(0)
    upgraded.close()
  })

  it('scores past rides from their streams, and scores rides without power as nothing', async () => {
    await seedRide('a')
    await db().rides.put(summary('hr-only', T0 + DAY, { avgPower: null }))
    await ensureRideScores()
    const rows = await db().rideScores.orderBy('rideId').toArray()
    expect(rows.map((r) => r.rideId)).toEqual(['a', 'hr-only'])
    expect(rows[0]!.version).toBe(SCORER_VERSION)
    expect(rows[0]!.ftpW).toBe(250)
    expect(rows[0]!.score!.levels.threshold).toBeGreaterThan(5)
    expect(rows[1]!.score).toBeNull()
    // nothing left to do the second time
    await ensureRideScores()
    expect(await db().rideScores.count()).toBe(2)
  })

  it('waits for the streams of a ride that sync brought without them, while a pass is still to finish', async () => {
    await db().rides.put(summary('synced', T0))
    await ensureRideScores({ streamsMayArrive: true })
    expect(await db().rideScores.get('synced')).toBeUndefined()
    const waiting = await progressionData(NOW)
    expect(waiting.pending).toBe(1)
    expect(waiting.awaitingStreams).toBe(1)
    expect(waiting.status.synced).toBe('awaiting-streams')
    await db().rideStreams.put(recordsToStreams('synced', watts().map((p, t) => rec(t, p, T0))))
    await ensureRideScores({ streamsMayArrive: true })
    expect((await db().rideScores.get('synced'))!.score!.levels.threshold).toBeGreaterThan(5)
    expect((await progressionData(NOW)).status.synced).toBe('counted')
  })

  it('marks a ride with power but no streams as not scored, once, and scores it if its streams turn up', async () => {
    await db().rides.put(summary('old', T0))
    await ensureRideScores()
    const row = (await db().rideScores.get('old'))!
    expect(row.score).toBeNull()
    expect(row.noStreams).toBe(true)
    const p = await progressionData(NOW)
    expect(p.pending).toBe(0)
    expect(p.unscorable).toBe(1)
    expect(p.status.old).toBe('no-streams')
    // nothing to do on the next trigger, so no "Scoring past rides: 0 of 1"
    const seen: number[] = []
    const off = onBackfillProgress((b) => b && seen.push(b.total))
    await ensureRideScores()
    off()
    expect(seen).toEqual([])
    // sync brings the streams late: scored after all
    await db().rideStreams.put(recordsToStreams('old', watts().map((w, t) => rec(t, w, T0))))
    await ensureRideScores()
    expect((await db().rideScores.get('old'))!.score!.levels.threshold).toBeGreaterThan(5)
    expect((await progressionData(NOW)).unscorable).toBe(0)
  })

  it('tells a ride whose streams have no power readings from one with no streams', async () => {
    await db().rides.put(summary('blank', T0))
    await db().rideStreams.put(recordsToStreams('blank', watts().map((_, t) => rec(t, null, T0))))
    await ensureRideScores()
    const p = await progressionData(NOW)
    expect(p.status.blank).toBe('no-power')
    expect(p.unscorable).toBe(1)
  })

  it('rescores a ride when its scoring FTP changes', async () => {
    await seedRide('a')
    await ensureRideScores()
    await db().rides.update('a', { athlete: { ftpW: 300, weightKg: 75 } })
    await ensureRideScores()
    const row = await db().rideScores.get('a')
    expect(row!.ftpW).toBe(300)
    expect(row!.score!.levels.threshold).toBeLessThan(1)
  })

  it('replays levels from real rides only, and counts what it left out', async () => {
    await seedRide('real')
    await seedRide('sim', T0 + DAY, { simulated: true })
    await seedRide('ancient', T0 - 400 * DAY, { athlete: { ftpW: 200, weightKg: 75 } })
    await ensureRideScores()
    const p = await progressionData(NOW)
    expect(p.scored).toBe(1)
    expect(p.uncounted).toBe(1)
    expect(p.pending).toBe(0)
    expect(p.state.levels.threshold).toBeGreaterThan(1)
    expect(p.state.contributions.map((c) => c.rideId)).toEqual(['real'])
    expect(p.status).toEqual({ real: 'counted', sim: 'simulated', ancient: 'no-ftp' })
  })

  it('reports rides still waiting for a score as pending', async () => {
    await seedRide('a')
    const p = await progressionData(NOW)
    expect(p.pending).toBe(1)
    expect(p.scored).toBe(0)
  })

  it('removes a ride’s score with the ride', async () => {
    await seedRide('a')
    await ensureRideScores()
    await deleteRide('a')
    expect(await db().rideScores.count()).toBe(0)
  })

  it('never backs up scores, and scores restored rides again', async () => {
    await seedRide('a')
    await ensureRideScores()
    const zip = await createBackup()
    expect(Object.keys(unzipSync(zip)).some((n) => n.toLowerCase().includes('score'))).toBe(false)
    await restoreBackup(zip)
    expect(await db().rideScores.get('a')).toBeUndefined()
  })

  it('reads power skills from mean-max power and the profile’s standards', async () => {
    await seedRide('a')
    await db().profile.add({ from: 1, weightKg: 75 })
    const unset = await powerSkillsData(NOW)
    expect(unset.sex).toBeNull()
    expect(unset.weightSet).toBe(true)
    await db().profile.add({ from: 2, weightKg: 75, sex: 'female' })
    const set = await powerSkillsData(NOW)
    expect(set.sex).toBe('female')
    const fiveMin = set.skills.durations.find((d) => d.durationS === 300)!
    expect(fiveMin.recent!.wkg).toBeCloseTo(244 / 75)
    expect(fiveMin.recentTier!).toBeGreaterThan(0)
  })

  it('leaves rides out of power skills until a weight is set, rather than using the 75 kg default', async () => {
    await seedRide('a')
    await seedRide('old', T0 - 120 * DAY)
    const none = await powerSkillsData()
    expect(none.weightSet).toBe(false)
    expect(none.unweighed).toBe(2)
    // only the ride from the last 90 days would count if a weight were set now
    expect(none.unweighedRecent).toBe(1)
    expect(none.skills.durations.every((d) => d.allTime === null)).toBe(true)
    // choosing standards before a weight doesn't make one up
    await updateProfile({ sex: 'male' })
    expect((await currentProfile())!.weightKg).toBeUndefined()
    expect((await powerSkillsData()).weightSet).toBe(false)
    // a weight set within 90 days stands in for the ride's default snapshot
    await updateProfile({ weightKg: 70 })
    const set = await powerSkillsData()
    expect(set.weightSet).toBe(true)
    expect(set.unweighed).toBe(1)
    expect(set.unweighedRecent).toBe(0)
    expect(set.skills.durations.find((d) => d.durationS === 300)!.allTime!.wkg).toBeCloseTo(244 / 70)
  })

  it('clears the standards choice', async () => {
    await updateProfile({ weightKg: 70, sex: 'female' })
    await updateProfile({ sex: undefined })
    const p = (await currentProfile())!
    expect('sex' in p).toBe(false)
    expect(p.weightKg).toBe(70)
    expect((await powerSkillsData()).sex).toBeNull()
  })
})
