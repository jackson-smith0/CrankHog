// Deciding what to send up and what to take down. Pure: the callers read the
// local rows, hash them, keep the sync state and do the writes.
//
// The sync state remembers, per record, the hash and rev it had when it last
// synced. A local row whose hash differs from that has changed here; a record
// whose rev is above it has changed elsewhere. Nothing here trusts updatedAt
// fields, which most tables don't keep reliably.

import { recordId, type CloudRecord } from './records'

export interface SyncEntry {
  /** recordId(kind, key) */
  id: string
  kind: string
  key: string
  /** The local content's hash when it last synced. */
  hash: string
  /** The record's rev when it last synced (0 before the server answered). */
  rev: number
  /** The record was a tombstone when it last synced. */
  deleted?: boolean
  /** For auto-numbered tables (ftpHistory, profile): this device's row id. */
  localId?: number
}

/** A local row as sync sees it. */
export interface LocalItem {
  kind: string
  key: string
  hash: string
  /** When it changed, epoch ms: its own updatedAt if it keeps one, else when sync noticed. */
  changedAt: number
}

export interface HeldDelete {
  kind: string
  /** How many records this pass would delete… */
  count: number
  /** …out of how many it last synced. */
  of: number
  keys: string[]
}

export interface PushPlan {
  upserts: LocalItem[]
  deletes: { kind: string; key: string }[]
  /** Kinds whose deletes were held back: too many at once. The rider decides. */
  held: HeldDelete[]
}

/** A pass that would delete more than this share of a kind… */
export const MASS_DELETE_SHARE = 0.25
/** …and more than this many records is held until the rider says so. */
export const MASS_DELETE_MIN = 20

/**
 * What to push: rows whose hash moved since they last synced, and tombstones
 * for rows that synced once and are gone now. Deletes are only planned for
 * `kinds`, the kinds this pass read in full, so a pass over one table never
 * deletes another's records. A device with an empty sync state (new, or
 * wiped) has nothing to delete.
 */
export function planPush(opts: { local: readonly LocalItem[]; state: readonly SyncEntry[]; kinds: readonly string[]; allowMassDelete?: ReadonlySet<string> }): PushPlan {
  const state = new Map(opts.state.map((e) => [e.id, e]))
  const upserts: LocalItem[] = []
  const present = new Set<string>()
  for (const item of opts.local) {
    const id = recordId(item.kind, item.key)
    present.add(id)
    const st = state.get(id)
    if (!st || st.deleted || st.hash !== item.hash) upserts.push(item)
  }
  const scanned = new Set(opts.kinds)
  const byKind = new Map<string, { keys: string[]; of: number }>()
  for (const e of opts.state) {
    if (!scanned.has(e.kind) || e.deleted) continue
    const k = byKind.get(e.kind) ?? { keys: [], of: 0 }
    k.of++
    if (!present.has(e.id)) k.keys.push(e.key)
    byKind.set(e.kind, k)
  }
  const deletes: { kind: string; key: string }[] = []
  const held: HeldDelete[] = []
  for (const [kind, { keys, of }] of byKind) {
    if (keys.length === 0) continue
    const mass = keys.length > MASS_DELETE_MIN && keys.length / of > MASS_DELETE_SHARE
    if (mass && !opts.allowMassDelete?.has(kind)) held.push({ kind, count: keys.length, of, keys })
    else for (const key of keys) deletes.push({ kind, key })
  }
  return { upserts, deletes, held }
}

export type PullAction =
  /** Write the remote content here. */
  | 'put'
  /** Delete the row here. */
  | 'delete'
  /** Both sides changed and this side's change is newer: keep it; the next push sends it. */
  | 'keep-local'
  /** Nothing to write: the content here is already the same. */
  | 'same'
  /** Nothing to do at all: this device already handled this change (its own push coming back, say). */
  | 'seen'

export interface PullDecision {
  record: CloudRecord
  action: PullAction
}

/** The local side of a pulled record: its current hash and when it changed, or undefined when the row isn't here. */
export type LocalLookup = (id: string) => { hash: string; changedAt: number } | undefined

/**
 * What to do with each pulled record.
 *
 * - Seen before (rev at or below the synced rev): nothing, not even the state.
 * - Unchanged here since the last sync: take the remote side.
 * - Changed on both sides: the later change wins, the device id breaks a tie.
 * - Edited elsewhere after this device deleted it: the edit wins, so a change
 *   is never lost to a delete.
 */
export function planPull(opts: { remote: readonly CloudRecord[]; local: LocalLookup; state: ReadonlyMap<string, SyncEntry>; deviceId: string }): PullDecision[] {
  const wins = (r: CloudRecord, localChangedAt: number) => r.changedAt > localChangedAt || (r.changedAt === localChangedAt && r.deviceId > opts.deviceId)
  return opts.remote.map((r) => {
    const id = recordId(r.kind, r.key)
    const st = opts.state.get(id)
    if (st && r.rev > 0 && r.rev <= st.rev) return { record: r, action: 'seen' }
    const cur = opts.local(id)
    const changedHere = cur !== undefined && (!st || st.deleted === true || st.hash !== cur.hash)
    if (r.deleted) {
      if (!cur) return { record: r, action: 'same' }
      if (!changedHere) return { record: r, action: 'delete' }
      return { record: r, action: wins(r, cur.changedAt) ? 'delete' : 'keep-local' }
    }
    if (cur && r.hash !== null && cur.hash === r.hash) return { record: r, action: 'same' }
    if (!cur) return { record: r, action: 'put' }
    if (!changedHere) return { record: r, action: 'put' }
    return { record: r, action: wins(r, cur.changedAt) ? 'put' : 'keep-local' }
  })
}

/** The state entry after a pulled record was handled; undefined when it stays as it was (seen), or stays dirty so it pushes (keep-local). */
export function stateAfterPull(d: PullDecision, localHash: string | undefined, prev: SyncEntry | undefined): SyncEntry | undefined {
  if (d.action === 'keep-local' || d.action === 'seen') return undefined
  const r = d.record
  return {
    id: recordId(r.kind, r.key),
    kind: r.kind,
    key: r.key,
    hash: r.deleted ? '' : (localHash ?? r.hash ?? ''),
    rev: Math.max(r.rev, prev?.rev ?? 0),
    deleted: r.deleted || undefined,
    localId: r.deleted ? undefined : prev?.localId,
  }
}

/** The highest rev in a page, for the pull cursor. */
export const maxRev = (records: readonly CloudRecord[], since: number) => records.reduce((m, r) => Math.max(m, r.rev), since)
