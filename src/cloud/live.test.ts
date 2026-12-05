// Opt-in checks against a real Supabase stack running on this machine, never
// the hosted project. Start it, then run:
//
//   npx supabase start
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/live.test.ts
//
// Codes are read from the stack's mail catcher (Mailpit). The new-rider email
// goes to a catcher this test runs on the host; the database reaches it at
// host.docker.internal.
import { execFileSync } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CloudApi, type CloudConfig } from './api'
import type { RecordPush } from '@core/cloud/records'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE
const DB_CONTAINER = 'supabase_db_crankhog'

function localStack(): CloudConfig & { mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY ?? s.ANON_KEY!, mail: s.MAILPIT_URL ?? s.INBUCKET_URL! }
}

function sql(query: string): string {
  return execFileSync('docker', ['exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', query], { encoding: 'utf8' }).trim()
}

const memoryStorage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

async function codeFor(mail: string, email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const list = (await res.json()) as { messages?: { ID: string; Created: string }[] }
    const fresh = (list.messages ?? []).filter((m) => Date.parse(m.Created) >= after - 1000)
    if (fresh[0]) {
      const msg = (await (await fetch(`${mail}/api/v1/message/${fresh[0].ID}`)).json()) as { Text?: string; HTML?: string }
      const code = /\b(\d{6})\b/.exec(`${msg.Text ?? ''} ${msg.HTML ?? ''}`)?.[1]
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no code arrived for ${email}`)
}

async function signUp(cfg: CloudConfig & { mail: string }, email: string, storage = memoryStorage()): Promise<CloudApi> {
  const api = new CloudApi(cfg, storage)
  const at = Date.now()
  await api.sendCode(email)
  await api.verifyCode(email, await codeFor(cfg.mail, email, at))
  return api
}

const rec = (kind: string, key: string, data: unknown, changedAt = Date.now(), extra: Partial<RecordPush> = {}): RecordPush => ({
  scope: 'data',
  kind,
  key,
  data,
  blobPath: null,
  deleted: false,
  hash: 'h',
  changedAt,
  deviceId: 'live-test',
  ...extra,
})

describe.skipIf(!LIVE)('cloud, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  let catcher: Server
  const caught: { auth: string; body: { subject?: string; to?: string[]; text?: string } }[] = []
  const run = Date.now().toString(36)
  const emailA = `rider-a-${run}@crankhog.test`
  const emailB = `rider-b-${run}@crankhog.test`
  let a: CloudApi
  let b: CloudApi

  beforeAll(async () => {
    cfg = localStack()
    catcher = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        caught.push({ auth: String(req.headers.authorization), body: JSON.parse(body || '{}') })
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"test"}')
      })
    })
    await new Promise<void>((r) => catcher.listen(0, '0.0.0.0', r))
    const port = (catcher.address() as AddressInfo).port
    sql(
      `delete from vault.secrets where name like 'notify.%';` +
        `select vault.create_secret('re_test_key', 'notify.resend_key');` +
        `select vault.create_secret('owner@crankhog.test', 'notify.to');` +
        `select vault.create_secret('http://host.docker.internal:${port}/emails', 'notify.url');`,
    )
    a = await signUp(cfg, emailA)
    b = await signUp(cfg, emailB)
  }, 60_000)

  afterAll(async () => {
    sql(`delete from vault.secrets where name like 'notify.%';`)
    await new Promise<void>((r) => catcher?.close(() => r()))
  })

  it('emails the owner once per new rider, and not when a rider signs in again', async () => {
    for (let i = 0; i < 40 && caught.length < 2; i++) await new Promise((r) => setTimeout(r, 250))
    const subjects = caught.map((c) => c.body.subject)
    expect(subjects).toContain(`New CrankHog rider: ${emailA}`)
    expect(subjects).toContain(`New CrankHog rider: ${emailB}`)
    expect(caught[0]!.auth).toBe('Bearer re_test_key')
    expect(caught[0]!.body.to).toEqual(['owner@crankhog.test'])
    expect(caught.at(-1)!.body.text).toMatch(/\d+ riders? in total/)

    const before = caught.length
    await signUp(cfg, emailA) // signing in again
    await new Promise((r) => setTimeout(r, 2000))
    expect(caught.length).toBe(before)
  }, 30_000)

  it('pushes and pulls records in rev order, and an older change never overwrites a newer one', async () => {
    const t = Date.now()
    const revs = await a.push([rec('db:rides', 'r1', { n: 1 }, t), rec('db:rides', 'r2', { n: 2 }, t)])
    expect(revs.get('db:rides|r1')).toBeGreaterThan(0)
    const pulled = await a.pull('data', 0)
    expect(pulled.map((r) => r.key)).toEqual(['r1', 'r2'])
    expect(pulled[0]!.changedAt).toBe(t)

    const cursor = Math.max(...pulled.map((r) => r.rev))
    const stale = await a.push([rec('db:rides', 'r1', { n: 'old' }, t - 60_000)])
    expect(stale.has('db:rides|r1')).toBe(false)
    expect(await a.pull('data', cursor)).toEqual([])

    await a.push([rec('db:rides', 'r1', { n: 'new' }, t + 1)])
    const next = await a.pull('data', cursor)
    expect(next.map((r) => r.data)).toEqual([{ n: 'new' }])
  })

  it("keeps riders apart: B sees none of A's records, blobs or secrets", async () => {
    await a.putBlob('streams/r1.bin.gz', new Uint8Array([1, 2, 3]))
    await a.putSecret('strava.tokens', '{"refreshToken":"a-secret"}', Date.now(), 'live-test')
    expect(await b.pull('data', 0)).toEqual([])
    expect(await b.pull('secrets', 0)).toEqual([])
    expect((await b.getSecrets(['strava.tokens'])).size).toBe(0)
    await expect(b.getBlob('streams/r1.bin.gz')).rejects.toThrow()
    expect(await a.getBlob('streams/r1.bin.gz')).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('keeps secrets in Vault: the records table has no value, only the rider reads it back', async () => {
    const t = Date.now()
    await a.putSecret('ai.key.anthropic', 'sk-test-123', t, 'live-test')
    const rows = await a.pull('secrets', 0)
    const row = rows.find((r) => r.key === 'ai.key.anthropic')!
    expect(row).toMatchObject({ kind: 'secret', data: null, hash: null, deleted: false })
    expect((await a.getSecrets(['ai.key.anthropic'])).get('ai.key.anthropic')).toBe('sk-test-123')
    expect(sql(`select count(*) from public.records where key = 'ai.key.anthropic' and data::text like '%sk-test%'`)).toBe('0')
    expect(sql(`select count(*) from vault.secrets where name like '%/ai.key.anthropic' and secret like '%sk-test%'`)).toBe('0')

    expect(await a.putSecret('ai.key.anthropic', 'sk-older', t - 1000, 'live-test')).toBeNull()
    expect((await a.getSecrets(['ai.key.anthropic'])).get('ai.key.anthropic')).toBe('sk-test-123')

    await a.deleteSecret('ai.key.anthropic', t + 1, 'live-test')
    expect((await a.getSecrets(['ai.key.anthropic'])).size).toBe(0)
    expect((await a.fetch('secret', ['ai.key.anthropic']))[0]!.deleted).toBe(true)
  })

  it('lets no signed-out caller near records, secrets or Vault', async () => {
    const anon = new CloudApi(cfg, memoryStorage())
    await expect(anon.pull('data', 0)).rejects.toThrow(/Signed out|permission|denied/i)
    const res = await fetch(`${cfg.url}/rest/v1/rpc/get_my_secrets`, {
      method: 'POST',
      headers: { apikey: cfg.key, 'content-type': 'application/json' },
      body: JSON.stringify({ p_names: ['strava.tokens'] }),
    })
    expect(res.status).toBeGreaterThanOrEqual(400)
    const rows = await fetch(`${cfg.url}/rest/v1/records?select=key`, { headers: { apikey: cfg.key } })
    expect(rows.status === 200 ? await rows.json() : []).toEqual([])
  })

  it('deletes a rider’s whole cloud copy and account on request', async () => {
    await b.push([rec('db:plans', 'p1', { x: 1 }, Date.now(), { blobPath: 'db_plans/p1.json.gz', data: null })])
    await b.putBlob('db_plans/p1.json.gz', new Uint8Array([9]))
    await b.putSecret('intervals.config', 'x', Date.now(), 'live-test')
    await b.deleteMe()
    expect(sql(`select count(*) from auth.users where email = '${emailB}'`)).toBe('0')
    expect(sql(`select count(*) from vault.secrets where name like '%/intervals.config' and name not like (select id::text from auth.users where email = '${emailA}') || '%'`)).toBe('0')
    expect(sql(`select count(*) from storage.objects where bucket_id = 'crankhog' and name like '%/db_plans/p1.json.gz'`)).toBe('0')
  })
})

describe.skipIf(!LIVE)('community, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `c${Date.now().toString(36)}`
  const emails = { a: `ray-${run}@crankhog.test`, b: `bo-${run}@crankhog.test`, c: `cy-${run}@crankhog.test` }
  let a: CloudApi
  let b: CloudApi
  let c: CloudApi
  const bStorage = memoryStorage()
  const cStorage = memoryStorage()
  const tokenOf = (s: ReturnType<typeof memoryStorage>) => (JSON.parse(s.getItem('crankhog-cloud')!) as { access_token: string }).access_token
  /** What B gets asking the profiles table directly, past my_friends(). */
  const profilesAsB = async () => {
    const token = (JSON.parse(bStorage.getItem('crankhog-cloud')!) as { access_token: string }).access_token
    const res = await fetch(`${cfg.url}/rest/v1/profiles?select=display_name,ftp_w,weight_kg`, { headers: { apikey: cfg.key, authorization: `Bearer ${token}` } })
    return ((await res.json()) as { display_name: string }[]).map((p) => p.display_name).sort()
  }
  const ride = (rideId: string) => ({ rideId, startedAt: Date.now() - 3_600_000, name: 'Sweet spot', kind: 'workout', movingS: 3600, distanceM: 30_000, climbM: 200, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: 140, ftpW: 250, weightKg: 80, powerTrace: [180, 220, 200], detail: null, streamsPath: null })

  beforeAll(async () => {
    cfg = localStack()
    a = await signUp(cfg, emails.a)
    b = await signUp(cfg, emails.b, bStorage)
    c = await signUp(cfg, emails.c, cStorage)
    await a.community.saveProfile({ displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: true })
    await b.community.saveProfile({ displayName: 'Bo', photo: null, ftpW: 300, weightKg: 75, shareRides: true })
    await c.community.saveProfile({ displayName: 'Cy', photo: null, ftpW: null, weightKg: null, shareRides: true })
  }, 60_000)

  it('shows a ride only to friends, and kudos and comments only on rides you can see', async () => {
    await a.community.publish([ride('r1')])
    expect((await a.community.feed()).activities.map((x) => x.rideId)).toEqual(['r1'])
    expect((await b.community.feed()).activities).toEqual([])

    expect(await a.community.addFriend(emails.b)).toBe('requested')
    expect(await a.community.addFriend(emails.b)).toBe('pending')
    const incoming = await b.community.friends()
    expect(incoming).toEqual([expect.objectContaining({ name: 'Ray', direction: 'incoming', ftpW: null })]) // no numbers before accepting
    expect((await b.community.feed()).activities).toEqual([]) // still pending
    expect(await profilesAsB()).toEqual(['Bo']) // and Ray's FTP and weight stay hidden until B accepts

    const codeA = (await a.community.profile())!.friendCode
    expect(codeA).toMatch(/^[A-Z0-9]{8}$/)
    expect(await b.community.addFriend(`${codeA.slice(0, 4)}-${codeA.slice(4)}`)).toBe('accepted') // they'd asked already
    expect(await b.community.addFriend(emails.a)).toBe('already')
    expect((await a.community.friends())[0]).toEqual(expect.objectContaining({ name: 'Bo', direction: 'friend', ftpW: 300 }))
    expect(await profilesAsB()).toEqual(['Bo', 'Ray'])

    const feed = await b.community.feed()
    expect(feed.activities.map((x) => [x.rideId, x.avgPower])).toEqual([['r1', 200]])
    const id = feed.activities[0]!.id
    await b.community.kudos(id, true)
    await b.community.kudos(id, true) // twice is still once
    const said = await b.community.comment(id, 'Strong finish')
    const seen = await a.community.feed()
    expect(seen.kudos).toEqual([{ activityId: id, userId: expect.any(String) }])
    expect(seen.comments.map((x) => x.body)).toEqual(['Strong finish'])

    // a stranger can't see it, give kudos or comment
    expect((await c.community.feed()).activities).toEqual([])
    await expect(c.community.kudos(id, true)).rejects.toThrow()
    await expect(c.community.comment(id, 'hi')).rejects.toThrow()

    // the ride's owner may delete a friend's comment on it
    await a.community.deleteComment(said.id)
    expect((await a.community.feed()).comments).toEqual([])
  })

  it('lets a friend open the whole ride and its charts, and nobody else, and a ride points only at its own charts', async () => {
    const charts = new Uint8Array([31, 139, 8, 0, 1, 2, 3])
    await a.putBlob('community/r5.json.gz', charts)
    await a.community.publish([{ ...ride('r5'), detail: { name: 'Sweet spot', laps: [{ index: 0 }], notes: 'legs ok' } as never, streamsPath: 'community/r5.json.gz' }])
    const id = (await b.community.feed()).activities.find((x) => x.rideId === 'r5')!.id
    expect((await b.community.feed()).activities.find((x) => x.rideId === 'r5')).toEqual(expect.objectContaining({ hasDetail: true, hasStreams: true }))
    expect((await b.community.ride(id))?.detail).toEqual(expect.objectContaining({ notes: 'legs ok' }))
    expect(await b.community.rideStreams(id)).toEqual(charts)

    // a stranger: no ride, no charts, not even by the exact path
    expect(await c.community.ride(id)).toBeNull()
    expect(await c.community.rideStreams(id)).toBeNull()
    const uidA = (await a.community.profile())!.userId
    const res = await fetch(`${cfg.url}/storage/v1/object/crankhog/${uidA}/community/r5.json.gz`, { headers: { apikey: cfg.key, authorization: `Bearer ${tokenOf(cStorage)}` } })
    expect(res.ok).toBe(false)
    // and nothing else in A's folder opens up to B
    await a.putBlob('streams/private.bin.gz', charts)
    const own = await fetch(`${cfg.url}/storage/v1/object/crankhog/${uidA}/streams/private.bin.gz`, { headers: { apikey: cfg.key, authorization: `Bearer ${tokenOf(bStorage)}` } })
    expect(own.ok).toBe(false)

    // a ride can't point at another file, so it can't open one up to friends
    await expect(a.community.publish([{ ...ride('r6'), streamsPath: 'community/r5.json.gz' }])).rejects.toThrow()
    await a.community.unpublish(['r5'])
  })

  it('stops showing rides when sharing is off, and everything when the friendship ends', async () => {
    await a.community.saveProfile({ displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: false })
    expect((await b.community.feed()).activities).toEqual([])
    expect((await a.community.feed()).activities).toHaveLength(1) // still your own
    await a.community.saveProfile({ displayName: 'Ray', photo: null, ftpW: 250, weightKg: 80, shareRides: true })
    expect((await b.community.feed()).activities).toHaveLength(1)

    await a.community.join('2026-12:distance', true)
    expect(await b.community.entries(['2026-12:distance'])).toHaveLength(1)
    expect(await c.community.entries(['2026-12:distance'])).toEqual([])

    const bo = (await a.community.friends())[0]!
    await a.community.removeFriend(bo.userId)
    expect((await b.community.feed()).activities).toEqual([])
    expect(await b.community.friends()).toEqual([])
    expect(await b.community.entries(['2026-12:distance'])).toEqual([])
  })

  it('says who it could not find, and won’t friend yourself', async () => {
    expect(await a.community.addFriend('nobody-here@crankhog.test')).toBe('not_found')
    expect(await a.community.addFriend('ZZZZZZZZ')).toBe('not_found')
    expect(await a.community.addFriend(emails.a)).toBe('self')
  })

  it('takes a deleted ride off the feed', async () => {
    await a.community.publish([ride('r2')])
    await a.community.unpublish(['r1', 'r2'])
    expect((await a.community.feed()).activities).toEqual([])
  })
})

describe.skipIf(!LIVE)('community safety, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  let catcher: Server
  const caught: { body: { subject?: string; to?: string[]; text?: string } }[] = []
  const run = `s${Date.now().toString(36)}`
  const emails = { a: `ann-${run}@crankhog.test`, b: `bea-${run}@crankhog.test`, c: `cal-${run}@crankhog.test`, d: `dot-${run}@crankhog.test` }
  const stores = { a: memoryStorage(), b: memoryStorage(), c: memoryStorage(), d: memoryStorage() }
  const api: Record<'a' | 'b' | 'c' | 'd', CloudApi> = {} as never
  const uid: Record<'a' | 'b' | 'c' | 'd', string> = {} as never
  const token = (who: keyof typeof stores) => (JSON.parse(stores[who].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const rest = (who: keyof typeof stores, path: string, init: RequestInit = {}) =>
    fetch(`${cfg.url}/rest/v1/${path}`, { ...init, headers: { apikey: cfg.key, authorization: `Bearer ${token(who)}`, 'content-type': 'application/json', ...init.headers } })
  const ride = (rideId: string, name = 'Tempo') => ({ rideId, startedAt: Date.now() - 3_600_000, name, kind: 'workout', movingS: 3600, distanceM: 30_000, climbM: 200, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: 140, ftpW: 250, weightKg: 80, powerTrace: [180, 220, 200], detail: null, streamsPath: null })
  const feedOf = async (who: keyof typeof stores) => api[who].community.feed()
  const rideIdsOf = async (who: keyof typeof stores) => (await feedOf(who)).activities.map((x) => x.rideId).sort()
  const activityId = async (rideId: string) => (await api.b.community.feed()).activities.find((x) => x.rideId === rideId)!.id
  const mailFor = async (n: number) => {
    for (let i = 0; i < 40 && caught.length < n; i++) await new Promise((r) => setTimeout(r, 250))
    return caught
  }
  const reportId = (where: string) => sql(`select id from public.reports where ${where} order by created_at desc limit 1`)

  beforeAll(async () => {
    cfg = localStack()
    catcher = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        caught.push({ body: JSON.parse(body || '{}') })
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"test"}')
      })
    })
    await new Promise<void>((r) => catcher.listen(0, '0.0.0.0', r))
    const port = (catcher.address() as AddressInfo).port
    // no notify.to: sign-ups send nothing, and reports go to the published address
    sql(
      `delete from vault.secrets where name like 'notify.%';` +
        `select vault.create_secret('re_test_key', 'notify.resend_key');` +
        `select vault.create_secret('http://host.docker.internal:${port}/emails', 'notify.url');`,
    )
    for (const who of ['a', 'b', 'c', 'd'] as const) {
      api[who] = await signUp(cfg, emails[who], stores[who])
      await api[who].community.saveProfile({ displayName: { a: 'Ann', b: 'Bea', c: 'Cal', d: 'Dot' }[who], photo: null, ftpW: 250, weightKg: 70, shareRides: true })
      uid[who] = (await api[who].community.profile())!.userId
    }
    // Ann, Bea and Cal are all friends; Dot is a stranger
    for (const [x, y] of [['a', 'b'], ['a', 'c'], ['b', 'c']] as const) {
      expect(await api[x].community.addFriend(emails[y])).toBe('requested')
      expect(await api[y].community.addFriend(emails[x])).toBe('accepted')
    }
    await api.a.community.publish([ride('a1')])
    await api.b.community.publish([ride('b1'), ride('b2', 'Hill repeats')])
    await api.c.community.publish([ride('c1')])
  }, 90_000)

  afterAll(async () => {
    sql(`delete from vault.secrets where name like 'notify.%';`)
    await new Promise<void>((r) => catcher?.close(() => r()))
  })

  it('files a report as the rider who made it, holds the comment back from everyone but its author, and emails the moderator', async () => {
    const b1 = await activityId('b1')
    const said = await api.a.community.comment(b1, 'Nice and slow')
    expect((await feedOf('c')).comments.map((x) => x.body)).toContain('Nice and slow')

    await api.b.community.report('comment', said.id, 'harassment', 'Not the first time')
    expect((await feedOf('b')).comments.map((x) => x.id)).not.toContain(said.id)
    expect((await feedOf('c')).comments.map((x) => x.id)).not.toContain(said.id)
    expect((await feedOf('a')).comments.map((x) => x.id)).toContain(said.id) // its author still sees it

    // stored as Bea's, with whose it is and a copy filled in by the database
    expect(sql(`select reporter = '${uid.b}' and rider = '${uid.a}' and content = 'Nice and slow' and status = 'open' from public.reports where target_id = '${said.id}'`)).toBe('t')
    // Bea reads her own report; Ann reads none
    expect(((await (await rest('b', 'reports?select=kind')).json()) as unknown[]).length).toBe(1)
    expect(await (await rest('a', 'reports?select=kind')).json()).toEqual([])

    const mail = (await mailFor(1)).at(-1)!.body
    expect(mail.to).toEqual(['crankhogapp@gmail.com'])
    expect(mail.subject).toBe('CrankHog report: a comment by Ann')
    expect(mail.text).toContain(emails.b)
    expect(mail.text).toContain(emails.a)
    expect(mail.text).toContain('Bullying or harassment')
    expect(mail.text).toContain('Not the first time')
    expect(mail.text).toContain('Nice and slow')
    const id = reportId(`target_id = '${said.id}'`)
    expect(mail.text).toContain(`select public.moderate('${id}', 'remove');`)

    // the same report again does nothing more, and sends nothing
    const before = caught.length
    await api.b.community.report('comment', said.id, 'spam', null)
    expect(sql(`select count(*) from public.reports where target_id = '${said.id}'`)).toBe('1')
    await new Promise((r) => setTimeout(r, 1500))
    expect(caught.length).toBe(before)

    // dismissed, it shows again; taken down, it's gone
    expect(sql(`select public.moderate('${id}', 'dismiss')`)).toMatch(/Dismissed/)
    expect((await feedOf('c')).comments.map((x) => x.id)).toContain(said.id)
    expect(sql(`select public.moderate('${id}', 'remove')`)).toBe('Taken down.')
    expect(sql(`select count(*) from public.comments where id = '${said.id}'`)).toBe('0')
  })

  it('won’t take a report of something the rider can’t see, of their own, or in someone else’s name', async () => {
    const b1 = await activityId('b1')
    await expect(api.d.community.report('ride', b1, 'spam', null)).rejects.toThrow(/isn.t there to report/)
    await expect(api.b.community.report('ride', b1, 'spam', null)).rejects.toThrow(/isn.t there to report/)
    await expect(api.d.community.report('rider', uid.b, 'spam', null)).rejects.toThrow(/isn.t there to report/)
    // a report sent straight to the API naming Ann as the reporter is still Cal's
    const res = await rest('c', 'reports', { method: 'POST', body: JSON.stringify({ reporter: uid.a, kind: 'ride', target_id: b1, reason: 'other' }) })
    expect(res.status).toBeLessThan(300)
    expect(sql(`select reporter = '${uid.c}' from public.reports where target_id = '${b1}'`)).toBe('t')
    // and no rider can change a report or act as the moderator
    const patch = await rest('c', `reports?target_id=eq.${b1}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) })
    expect(patch.status).toBeGreaterThanOrEqual(400)
    const moderate = await rest('b', 'rpc/moderate', { method: 'POST', body: JSON.stringify({ p_report: reportId(`target_id = '${b1}'`), p_action: 'dismiss' }) })
    expect(moderate.status).toBeGreaterThanOrEqual(400)
    expect(sql(`select status from public.reports where target_id = '${b1}'`)).toBe('open')
  })

  it('holds a reported ride back from its rider’s friends, and keeps a taken-down ride hidden when it’s sent again', async () => {
    // Cal reported b1 in the test before
    expect(await rideIdsOf('c')).not.toContain('b1')
    expect(await rideIdsOf('a')).not.toContain('b1')
    expect(await rideIdsOf('b')).toContain('b1') // still Bea's own
    expect(await api.a.community.ride(await activityId('b1'))).toBeNull()
    sql(`select public.moderate('${reportId(`target_id = '${await activityId('b1')}'`)}', 'remove')`)
    await api.b.community.publish([ride('b1', 'Tempo, renamed')])
    expect(await rideIdsOf('a')).not.toContain('b1')
    expect(await rideIdsOf('a')).toContain('b2')
  })

  it('shows a reported rider as "Rider" with no photo until the moderator decides', async () => {
    await api.c.community.saveProfile({ displayName: 'Cal', photo: 'data:image/jpeg;base64,AAAA', ftpW: 250, weightKg: 70, shareRides: true })
    await api.a.community.report('rider', uid.c, 'offensive', null)
    const cal = (await api.b.community.friends()).find((f) => f.userId === uid.c)!
    expect(cal).toEqual(expect.objectContaining({ name: 'Rider', photo: null }))
    expect(caught.at(-1)!.body.subject).toBe('CrankHog report: a name or photo by Cal')
    sql(`select public.moderate('${reportId(`target_id = '${uid.c}'`)}', 'dismiss')`)
    expect((await api.b.community.friends()).find((f) => f.userId === uid.c)!.name).toBe('Cal')
  })

  it('blocks: the friendship ends, neither sees the other anywhere, and the blocked rider can’t find or add them', async () => {
    const c1 = (await feedOf('a')).activities.find((x) => x.rideId === 'c1')!.id
    const a1 = (await feedOf('b')).activities.find((x) => x.rideId === 'a1')!.id
    await api.b.community.comment(c1, 'From Bea on Cal’s ride')
    await api.b.community.kudos(c1, true)
    await api.a.community.comment(c1, 'From Ann on Cal’s ride')
    await api.b.community.comment(a1, 'From Bea on Ann’s ride')

    await api.a.community.block(uid.b)

    expect((await api.a.community.friends()).map((f) => f.userId)).not.toContain(uid.b)
    expect((await api.b.community.friends()).map((f) => f.userId)).not.toContain(uid.a)
    expect(await rideIdsOf('a')).not.toContain('b2')
    expect(await rideIdsOf('b')).not.toContain('a1')
    // on Cal's ride, which both can see, each loses the other's comments and kudos
    const annSees = await feedOf('a')
    expect(annSees.comments.map((x) => x.body)).not.toContain('From Bea on Cal’s ride')
    expect(annSees.kudos.map((k) => k.userId)).not.toContain(uid.b)
    expect((await feedOf('b')).comments.map((x) => x.body)).not.toContain('From Ann on Cal’s ride')
    expect((await feedOf('c')).comments.map((x) => x.body)).toEqual(expect.arrayContaining(['From Bea on Cal’s ride', 'From Ann on Cal’s ride']))
    // Bea's comment on Ann's own ride is gone altogether
    expect(sql(`select count(*) from public.comments where body = 'From Bea on Ann’s ride'`)).toBe('0')
    // and no way back in
    expect(await api.b.community.addFriend(emails.a)).toBe('not_found')
    expect(await api.a.community.addFriend(emails.b)).toBe('blocked')
    await expect(api.b.community.comment(a1, 'Let me in')).rejects.toThrow()
    // Ann sees whom she blocked; Bea can't see that she was
    expect((await api.a.community.blocks()).map((r) => [r.userId, r.name])).toEqual([[uid.b, 'Bea']])
    expect(await api.b.community.blocks()).toEqual([])
    expect(await (await rest('b', 'blocks?select=blocker')).json()).toEqual([])
    // Ann can still report Bea after blocking her
    await api.a.community.report('rider', uid.b, 'harassment', null)

    await api.a.community.unblock(uid.b)
    expect(await api.a.community.blocks()).toEqual([])
    expect(await rideIdsOf('a')).not.toContain('b2') // unblocking doesn't make them friends again
    expect(await api.a.community.addFriend(emails.b)).toBe('requested')
    expect(await api.b.community.addFriend(emails.a)).toBe('accepted')
    sql(`select public.moderate('${reportId(`target_id = '${uid.b}'`)}', 'dismiss')`)
  })

  it('takes a banned rider out of Community, and leaves their own data alone', async () => {
    await api.c.community.report('rider', uid.d, 'spam', null).catch(() => undefined) // a stranger: refused
    expect(await api.d.community.addFriend(emails.c)).toBe('requested')
    await api.c.community.report('rider', uid.d, 'spam', null) // a request counts
    const id = reportId(`target_id = '${uid.d}'`)
    expect(sql(`select public.moderate('${id}', 'ban')`)).toMatch(/out of Community/)
    expect((await api.c.community.friends()).map((f) => f.userId)).not.toContain(uid.d)
    expect(await api.d.community.addFriend(emails.c)).toBe('banned')
    expect(await api.c.community.addFriend(emails.d)).toBe('not_found')
    await api.d.community.publish([ride('d1')])
    expect(await rideIdsOf('d')).toEqual(['d1'])
    sql(`select public.ban_rider('${uid.d}', null, false)`)
    expect(await api.c.community.addFriend(emails.d)).toBe('requested')
  })

  it('records the terms a rider agreed to, and keeps signed-out callers out', async () => {
    await api.a.community.agreeToTerms('2026-12-02')
    expect(sql(`select version from public.community_terms where user_id = '${uid.a}'`)).toBe('2026-12-02')
    const anon = (path: string, body: unknown) => fetch(`${cfg.url}/rest/v1/${path}`, { method: 'POST', headers: { apikey: cfg.key, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    expect((await anon('rpc/block_rider', { p_other: uid.a })).status).toBeGreaterThanOrEqual(400)
    expect((await anon('reports', { kind: 'rider', target_id: uid.a, reason: 'spam' })).status).toBeGreaterThanOrEqual(400)
    const read = await fetch(`${cfg.url}/rest/v1/reports?select=id`, { headers: { apikey: cfg.key } })
    expect(read.status === 200 ? await read.json() : []).toEqual([])
  })
})
