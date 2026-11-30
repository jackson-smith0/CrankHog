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

async function signUp(cfg: CloudConfig & { mail: string }, email: string): Promise<CloudApi> {
  const api = new CloudApi(cfg, memoryStorage())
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
