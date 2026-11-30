import { describe, expect, it } from 'vitest'
import { planPull, planPush, stateAfterPull, maxRev, MASS_DELETE_MIN, type SyncEntry, type LocalItem } from './plan'
import { recordId, type CloudRecord } from './records'
import { contentHash, hashValue, stableStringify } from './hash'

const entry = (kind: string, key: string, hash: string, rev = 1, extra: Partial<SyncEntry> = {}): SyncEntry => ({ id: recordId(kind, key), kind, key, hash, rev, ...extra })
const item = (kind: string, key: string, hash: string, changedAt = 1000): LocalItem => ({ kind, key, hash, changedAt })
const rec = (kind: string, key: string, hash: string | null, rev: number, extra: Partial<CloudRecord> = {}): CloudRecord => ({
  scope: 'data',
  kind,
  key,
  data: {},
  blobPath: null,
  deleted: false,
  hash,
  changedAt: 2000,
  deviceId: 'other',
  rev,
  ...extra,
})

describe('stableStringify and contentHash', () => {
  it('ignores key order, keeps array order, and drops undefined like JSON', () => {
    expect(stableStringify({ b: 1, a: { d: [1, 2], c: 'x' }, u: undefined })).toBe('{"a":{"c":"x","d":[1,2]},"b":1}')
    expect(hashValue({ a: 1, b: 2 })).toBe(hashValue({ b: 2, a: 1 }))
    expect(hashValue([1, 2])).not.toBe(hashValue([2, 1]))
    expect(stableStringify([undefined, Number.NaN])).toBe('[null,null]')
  })

  it('is 16 hex digits and tells near texts apart', () => {
    expect(contentHash('abc')).toMatch(/^[0-9a-f]{16}$/)
    expect(contentHash('abc')).not.toBe(contentHash('abd'))
    expect(contentHash('')).not.toBe(contentHash(' '))
  })
})

describe('planPush', () => {
  it('pushes new and changed rows, skips unchanged ones', () => {
    const plan = planPush({
      local: [item('db:rides', 'a', 'h1'), item('db:rides', 'b', 'h2-new'), item('db:rides', 'c', 'h3')],
      state: [entry('db:rides', 'a', 'h1'), entry('db:rides', 'b', 'h2')],
      kinds: ['db:rides'],
    })
    expect(plan.upserts.map((u) => u.key)).toEqual(['b', 'c'])
    expect(plan.deletes).toEqual([])
  })

  it('sends a tombstone for a synced row that is gone, only for kinds it read', () => {
    const plan = planPush({
      local: [],
      state: [entry('db:rides', 'a', 'h1'), entry('db:plans', 'p', 'h'), entry('db:rides', 'gone', '', 3, { deleted: true })],
      kinds: ['db:rides'],
    })
    expect(plan.deletes).toEqual([{ kind: 'db:rides', key: 'a' }])
  })

  it('pushes again a row that came back after a delete synced', () => {
    const plan = planPush({ local: [item('db:rides', 'a', 'h1')], state: [entry('db:rides', 'a', 'h1', 4, { deleted: true })], kinds: ['db:rides'] })
    expect(plan.upserts).toHaveLength(1)
  })

  it('a device with no sync state never deletes anything', () => {
    expect(planPush({ local: [], state: [], kinds: ['db:rides'] }).deletes).toEqual([])
  })

  it('holds a mass delete back until the rider allows it', () => {
    const state = Array.from({ length: 100 }, (_, i) => entry('db:rides', `r${i}`, 'h'))
    const local = state.slice(0, 60).map((e) => item(e.kind, e.key, 'h'))
    const held = planPush({ local, state, kinds: ['db:rides'] })
    expect(held.deletes).toEqual([])
    expect(held.held).toEqual([expect.objectContaining({ kind: 'db:rides', count: 40, of: 100 })])
    const allowed = planPush({ local, state, kinds: ['db:rides'], allowMassDelete: new Set(['db:rides']) })
    expect(allowed.deletes).toHaveLength(40)
    expect(allowed.held).toEqual([])
  })

  it('lets a handful of deletes through even when they are a big share', () => {
    const state = Array.from({ length: MASS_DELETE_MIN }, (_, i) => entry('db:plans', `p${i}`, 'h'))
    const plan = planPush({ local: [], state, kinds: ['db:plans'] })
    expect(plan.deletes).toHaveLength(MASS_DELETE_MIN)
    expect(plan.held).toEqual([])
  })
})

describe('planPull', () => {
  const run = (r: CloudRecord, local: { hash: string; changedAt: number } | undefined, st?: SyncEntry) =>
    planPull({ remote: [r], local: () => local, state: new Map(st ? [[st.id, st]] : []), deviceId: 'me' })[0]!.action

  it('takes the remote side when nothing changed here', () => {
    expect(run(rec('db:rides', 'a', 'h2', 5), { hash: 'h1', changedAt: 9999 }, entry('db:rides', 'a', 'h1', 2))).toBe('put')
  })

  it('takes a new remote row', () => {
    expect(run(rec('db:rides', 'a', 'h2', 5), undefined)).toBe('put')
  })

  it('skips records it has already seen, and content that is already the same', () => {
    expect(run(rec('db:rides', 'a', 'h2', 2), { hash: 'h1', changedAt: 0 }, entry('db:rides', 'a', 'h1', 2))).toBe('seen')
    expect(run(rec('db:rides', 'a', 'h1', 9), { hash: 'h1', changedAt: 0 })).toBe('same')
  })

  it('resolves a change on both sides by time, then by device id', () => {
    const st = entry('db:rides', 'a', 'h0', 2)
    expect(run(rec('db:rides', 'a', 'h2', 5, { changedAt: 3000 }), { hash: 'h1', changedAt: 2000 }, st)).toBe('put')
    expect(run(rec('db:rides', 'a', 'h2', 5, { changedAt: 1000 }), { hash: 'h1', changedAt: 2000 }, st)).toBe('keep-local')
    expect(run(rec('db:rides', 'a', 'h2', 5, { changedAt: 2000, deviceId: 'zz' }), { hash: 'h1', changedAt: 2000 }, st)).toBe('put')
    expect(run(rec('db:rides', 'a', 'h2', 5, { changedAt: 2000, deviceId: 'aa' }), { hash: 'h1', changedAt: 2000 }, st)).toBe('keep-local')
  })

  it('deletes here when the row was deleted elsewhere and not changed here', () => {
    expect(run(rec('db:rides', 'a', null, 5, { deleted: true, data: null }), { hash: 'h1', changedAt: 0 }, entry('db:rides', 'a', 'h1', 2))).toBe('delete')
  })

  it('keeps a newer local edit over a remote delete', () => {
    const r = rec('db:rides', 'a', null, 5, { deleted: true, changedAt: 1000 })
    expect(run(r, { hash: 'h9', changedAt: 5000 }, entry('db:rides', 'a', 'h1', 2))).toBe('keep-local')
  })

  it('lets a remote edit win over a delete made here', () => {
    expect(run(rec('db:rides', 'a', 'h2', 5), undefined, entry('db:rides', 'a', 'h1', 2))).toBe('put')
  })

  it('treats a secret (no hash) as changed elsewhere when it is unchanged here', () => {
    const st = { ...entry('secret', 'strava.tokens', 'local-h', 2) }
    expect(run(rec('secret', 'strava.tokens', null, 5, { scope: 'secrets', data: null }), { hash: 'local-h', changedAt: 0 }, st)).toBe('put')
  })
})

describe('stateAfterPull and maxRev', () => {
  it('records the rev and the local hash, and keeps the local id of auto-numbered rows', () => {
    const r = rec('db:ftpHistory', 'dev.3', 'h2', 7)
    const prev = entry('db:ftpHistory', 'dev.3', 'h1', 2, { localId: 12 })
    expect(stateAfterPull({ record: r, action: 'put' }, 'h2', prev)).toEqual(expect.objectContaining({ hash: 'h2', rev: 7, localId: 12 }))
    expect(stateAfterPull({ record: r, action: 'keep-local' }, 'h1', prev)).toBeUndefined()
    // a change seen before leaves the state alone, so an edit made here since still pushes
    expect(stateAfterPull({ record: r, action: 'seen' }, 'h-edited', prev)).toBeUndefined()
    const del = stateAfterPull({ record: { ...r, deleted: true }, action: 'delete' }, undefined, prev)
    expect(del).toEqual(expect.objectContaining({ deleted: true, hash: '', localId: undefined }))
  })

  it('moves the cursor to the highest rev seen', () => {
    expect(maxRev([rec('k', 'a', 'h', 3), rec('k', 'b', 'h', 9)], 2)).toBe(9)
    expect(maxRev([], 4)).toBe(4)
  })
})
