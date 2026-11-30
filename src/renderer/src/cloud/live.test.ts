// @vitest-environment node
// Opt-in: the page's sync engine against a Supabase stack running on this
// machine (never the hosted project). Two devices, one account, real Storage.
//
//   npx supabase start
//   VITE_CRANKHOG_LIVE_SUPABASE=1 VITE_SUPABASE_URL=http://127.0.0.1:54321 \
//     VITE_SUPABASE_KEY=<publishable key from `npx supabase status`> \
//     VITE_MAILPIT_URL=http://127.0.0.1:54324 npx vitest run src/renderer/src/cloud/live.test.ts
import 'fake-indexeddb/auto'
import { afterAll, describe, expect, it } from 'vitest'
import { CloudApi } from '@cloud/api'
import { recordsToStreams } from '@core/ride/streams'
import type { RideRecord } from '@core/ride/recorder'
import { DEFAULT_SETTINGS, mergeSettings, type AppSettings } from '@shared/settings'
import { CrankHogDb } from '../db/db'
import { DataSync, type DataCloud } from './data-sync'

const env = import.meta.env as Record<string, string | undefined>
const LIVE = !!env.VITE_CRANKHOG_LIVE_SUPABASE

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

async function code(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const list = (await (await fetch(`${env.VITE_MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages?: { ID: string; Created: string }[] }
    const m = (list.messages ?? []).find((x) => Date.parse(x.Created) >= after - 1000)
    if (m) {
      const msg = (await (await fetch(`${env.VITE_MAILPIT_URL}/api/v1/message/${m.ID}`)).json()) as { Text?: string }
      const c = /\b(\d{6})\b/.exec(msg.Text ?? '')?.[1]
      if (c) return c
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('no code')
}

async function signIn(email: string): Promise<CloudApi> {
  const api = new CloudApi({ url: env.VITE_SUPABASE_URL!, key: env.VITE_SUPABASE_KEY! }, memory())
  const at = Date.now()
  await api.sendCode(email)
  await api.verifyCode(email, await code(email, at))
  return api
}

const asData = (api: CloudApi): DataCloud => ({
  push: (r) => api.push(r),
  pull: (since, limit) => api.pull('data', since, limit),
  fetch: (kind, keys) => api.fetch(kind, keys),
  putBlob: (p, b) => api.putBlob(p, b),
  getBlob: (p) => api.getBlob(p),
  removeBlobs: (p) => api.removeBlobs(p),
})

const ride = (n: number): RideRecord[] =>
  Array.from({ length: n }, (_, t) => ({ t, ts: 1000 + t * 1000, power: 200 + (t % 40), cadence: 90, hr: 140, speed: 9, distance: t * 9, altitude: null, grade: null, targetW: null, lrBalance: null, coreTemp: null, skinTemp: null, smo2: null, lap: 0, rr: [0.42] }))

describe.skipIf(!LIVE)('page sync, against a local Supabase', () => {
  const dbs: CrankHogDb[] = []
  afterAll(async () => {
    for (const d of dbs) await d.delete()
  })

  it('a ride with an hour of recording, a route and an FTP entry go from one device to the other', async () => {
    const email = `page-${Date.now().toString(36)}@crankhog.test`
    const device = async (name: string) => {
      const db = new CrankHogDb(`live-${name}-${Math.random()}`)
      dbs.push(db)
      let settings: AppSettings = mergeSettings(DEFAULT_SETTINGS, { cloud: { deviceId: name } })
      const sync = new DataSync(db, asData(await signIn(email)), { get: () => settings, patch: async (p) => void (settings = mergeSettings(settings, p)) }, () => name)
      await sync.ensureAccount(email)
      return { db, sync, settings: () => settings }
    }
    const mac = await device('mac')
    const streams = recordsToStreams('r-live', ride(3600))
    await mac.db.rides.put({ id: 'r-live', name: 'Live ride', startedAt: 1, updatedAt: 5 } as never)
    await mac.db.rideStreams.put(streams)
    await mac.db.routes.put({ id: 'gpx-1', name: 'Loop', importedAt: 1, points: { n: 2, lat: new Int32Array([1, 2]), lon: new Int32Array([3, 4]), ele: new Float32Array([5, Number.NaN]), dist: new Float64Array([0, 10]) } } as never)
    await mac.db.ftpHistory.add({ date: 1, ftpW: 251, source: 'manual' })
    const up = await mac.sync.pass()
    expect(up.pushed).toBeGreaterThan(4)

    const phone = await device('phone')
    await phone.sync.pass()
    const got = (await phone.db.rideStreams.get('r-live'))!
    expect(got.length).toBe(3600)
    expect(new Uint8Array(got.power.buffer)).toEqual(new Uint8Array(streams.power.buffer))
    const route = (await phone.db.routes.get('gpx-1')) as unknown as { points: { lat: Int32Array; ele: Float32Array } }
    expect(Array.from(route.points.lat)).toEqual([1, 2])
    expect(Number.isNaN(route.points.ele[1])).toBe(true)
    expect((await phone.db.ftpHistory.toArray()).map((f) => f.ftpW)).toEqual([251])
    expect((await phone.sync.pass()).pushed).toBe(0)
  }, 60_000)
})
