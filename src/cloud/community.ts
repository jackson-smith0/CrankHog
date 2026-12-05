// Friends, the feed, kudos, comments and challenge entries
// (supabase/migrations/*_community.sql), and reports and blocks
// (*_community_safety.sql). Row-level security decides what a rider can see:
// their own things, and their friends', less anything reported or blocked.
// Whatever riders wrote goes through the word filter on its way down too, so
// text from an older app or straight from the API is masked the same.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ActivityPush, FeedActivity, SharedActivity } from '@core/community/activity'
import { cleanText, hasBlockedWords } from '@core/community/filter'
import type { ReportKind, ReportReason } from '@core/community/safety'
import type { SharedRide } from '@core/community/share'

export interface MyProfile {
  userId: string
  displayName: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
  friendCode: string
  shareRides: boolean
}

export type ProfilePush = Omit<MyProfile, 'friendCode' | 'userId'>

export interface FriendRow {
  userId: string
  name: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
  direction: 'friend' | 'incoming' | 'outgoing'
  since: number
}

/** Why a comment with a listed word (core/community/filter.ts) isn't posted. */
export const COMMENT_REFUSED = 'Community doesn’t allow one of the words in that comment. Change it and post again.'

export type AddFriendResult = 'requested' | 'accepted' | 'pending' | 'already' | 'self' | 'not_found' | 'no_profile' | 'blocked' | 'banned'

/** A rider this rider blocked (Settings → Community). */
export interface BlockedRider {
  userId: string
  name: string
  photo: string | null
  since: number
}

export interface Kudos {
  activityId: string
  userId: string
}

export interface Comment {
  id: string
  activityId: string
  userId: string
  body: string
  at: number
}

export interface Feed {
  activities: FeedActivity[]
  kudos: Kudos[]
  comments: Comment[]
}

const ACTIVITY_COLUMNS = 'id,user_id,ride_id,started_at,name,kind,moving_s,distance_m,climb_m,kj,tss,avg_power,np,avg_hr,ftp_w,weight_kg,power_trace,has_detail,streams_path'

interface ActivityRow {
  id: string
  user_id: string
  ride_id: string
  started_at: string
  name: string
  kind: string
  moving_s: number
  distance_m: number
  climb_m: number | null
  kj: number
  tss: number | null
  avg_power: number | null
  np: number | null
  avg_hr: number | null
  ftp_w: number | null
  weight_kg: number | null
  power_trace: number[] | null
  has_detail: boolean
  streams_path: string | null
}

const fromActivity = (r: ActivityRow): FeedActivity => ({
  id: r.id,
  userId: r.user_id,
  rideId: r.ride_id,
  startedAt: Date.parse(r.started_at),
  name: cleanText(r.name),
  kind: r.kind,
  movingS: r.moving_s,
  distanceM: r.distance_m,
  climbM: r.climb_m,
  kj: r.kj,
  tss: r.tss,
  avgPower: r.avg_power,
  np: r.np,
  avgHr: r.avg_hr,
  ftpW: r.ftp_w,
  weightKg: r.weight_kg,
  powerTrace: r.power_trace,
  hasDetail: r.has_detail,
  hasStreams: r.streams_path !== null,
})

/** A shared ride page with what its rider wrote masked. */
function cleanDetail(d: SharedRide | null): SharedRide | null {
  if (!d) return d
  const out: SharedRide = { ...d }
  if (typeof out.name === 'string') out.name = cleanText(out.name)
  if (typeof out.workoutName === 'string') out.workoutName = cleanText(out.workoutName)
  if (typeof out.notes === 'string') out.notes = cleanText(out.notes)
  if (typeof out.debrief === 'string') out.debrief = cleanText(out.debrief)
  return out
}

const toActivity = (a: ActivityPush, userId: string) => ({
  user_id: userId,
  ride_id: a.rideId,
  started_at: new Date(a.startedAt).toISOString(),
  name: a.name,
  kind: a.kind,
  moving_s: a.movingS,
  distance_m: a.distanceM,
  climb_m: a.climbM,
  kj: a.kj,
  tss: a.tss,
  avg_power: a.avgPower,
  np: a.np,
  avg_hr: a.avgHr,
  ftp_w: a.ftpW,
  weight_kg: a.weightKg,
  power_trace: a.powerTrace,
  detail: a.detail,
  // in the rider's own folder: the community migration lets friends read only this exact path
  streams_path: a.streamsPath ? `${userId}/${a.streamsPath}` : null,
  updated_at: new Date().toISOString(),
})

export class CommunityApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: () => Promise<string>,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  /** This rider's own profile, or null before the app first made one. */
  async profile(): Promise<MyProfile | null> {
    const uid = await this.userId()
    const rows = await this.check(this.client.from('profiles').select('display_name,photo,ftp_w,weight_kg,friend_code,share_rides').eq('user_id', uid).limit(1))
    const r = (rows as { display_name: string; photo: string | null; ftp_w: number | null; weight_kg: number | null; friend_code: string; share_rides: boolean }[])[0]
    return r ? { userId: uid, displayName: r.display_name, photo: r.photo, ftpW: r.ftp_w, weightKg: r.weight_kg, friendCode: r.friend_code, shareRides: r.share_rides } : null
  }

  /** Makes or updates this rider's profile: what friends see. */
  async saveProfile(p: ProfilePush): Promise<MyProfile> {
    const uid = await this.userId()
    const rows = await this.check(
      this.client
        .from('profiles')
        .upsert({ user_id: uid, display_name: p.displayName, photo: p.photo, ftp_w: p.ftpW, weight_kg: p.weightKg, share_rides: p.shareRides, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
        .select('friend_code'),
    )
    return { ...p, userId: uid, friendCode: (rows as { friend_code: string }[])[0]?.friend_code ?? '' }
  }

  async friends(): Promise<FriendRow[]> {
    const rows = (await this.check(this.client.rpc('my_friends'))) as {
      user_id: string
      display_name: string
      photo: string | null
      ftp_w: number | null
      weight_kg: number | null
      direction: FriendRow['direction']
      since: string
    }[]
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: cleanText(r.display_name), photo: r.photo, ftpW: r.ftp_w, weightKg: r.weight_kg, direction: r.direction, since: Date.parse(r.since) }))
  }

  /** By email address or friend code. */
  async addFriend(who: string): Promise<AddFriendResult> {
    return (await this.check(this.client.rpc('add_friend', { p_who: who }))) as AddFriendResult
  }

  async answerFriend(from: string, accept: boolean): Promise<void> {
    await this.check(this.client.rpc('answer_friend', { p_from: from, p_accept: accept }))
  }

  async removeFriend(other: string): Promise<void> {
    await this.check(this.client.rpc('remove_friend', { p_other: other }))
  }

  async publish(activities: readonly ActivityPush[]): Promise<void> {
    if (activities.length === 0) return
    const uid = await this.userId()
    for (let i = 0; i < activities.length; i += 100) {
      await this.check(this.client.from('activities').upsert(activities.slice(i, i + 100).map((a) => toActivity(a, uid)), { onConflict: 'user_id,ride_id' }))
    }
  }

  async unpublish(rideIds: readonly string[]): Promise<void> {
    if (rideIds.length === 0) return
    const uid = await this.userId()
    await this.check(this.client.from('activities').delete().eq('user_id', uid).in('ride_id', [...rideIds]))
  }

  /** Rides started in [from, to), this rider's and their friends', newest first. */
  async activities(from: number, to: number, limit = 1000): Promise<FeedActivity[]> {
    const rows = await this.check(
      this.client.from('activities').select(ACTIVITY_COLUMNS).gte('started_at', new Date(from).toISOString()).lt('started_at', new Date(to).toISOString()).order('started_at', { ascending: false }).limit(limit),
    )
    return (rows as ActivityRow[]).map(fromActivity)
  }

  /** One ride with its page, the rider's own or a friend's; null when it isn't there or isn't yours to see. */
  async ride(activityId: string): Promise<SharedActivity | null> {
    const rows = await this.check(this.client.from('activities').select(`${ACTIVITY_COLUMNS},detail`).eq('id', activityId).limit(1))
    const r = (rows as (ActivityRow & { detail: SharedRide | null })[])[0]
    return r ? { ...fromActivity(r), detail: cleanDetail(r.detail) } : null
  }

  /** A ride's charts (gzipped JSON, share.ts sharedStreams), or null when its rider doesn't share them. */
  async rideStreams(activityId: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const rows = await this.check(this.client.from('activities').select('streams_path').eq('id', activityId).limit(1))
    const path = (rows as { streams_path: string | null }[])[0]?.streams_path
    if (!path) return null
    const blob = await this.check(this.client.storage.from('crankhog').download(path))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  }

  /** The newest rides (before `before`, for more), with their kudos and comments. */
  async feed(limit = 30, before?: number): Promise<Feed> {
    let q = this.client.from('activities').select(ACTIVITY_COLUMNS).order('started_at', { ascending: false }).limit(limit)
    if (before !== undefined) q = q.lt('started_at', new Date(before).toISOString())
    const activities = ((await this.check(q)) as ActivityRow[]).map(fromActivity)
    const ids = activities.map((a) => a.id)
    if (ids.length === 0) return { activities, kudos: [], comments: [] }
    const [kudos, comments] = await Promise.all([
      this.check(this.client.from('kudos').select('activity_id,user_id').in('activity_id', ids)),
      this.check(this.client.from('comments').select('id,activity_id,user_id,body,created_at').in('activity_id', ids).order('created_at', { ascending: true })),
    ])
    return {
      activities,
      kudos: (kudos as { activity_id: string; user_id: string }[]).map((k) => ({ activityId: k.activity_id, userId: k.user_id })),
      comments: (comments as { id: string; activity_id: string; user_id: string; body: string; created_at: string }[]).map((c) => ({ id: c.id, activityId: c.activity_id, userId: c.user_id, body: cleanText(c.body), at: Date.parse(c.created_at) })),
    }
  }

  async kudos(activityId: string, on: boolean): Promise<void> {
    const uid = await this.userId()
    if (on) await this.check(this.client.from('kudos').upsert({ activity_id: activityId, user_id: uid }, { onConflict: 'activity_id,user_id', ignoreDuplicates: true }))
    else await this.check(this.client.from('kudos').delete().eq('activity_id', activityId).eq('user_id', uid))
  }

  async comment(activityId: string, body: string): Promise<Comment> {
    if (hasBlockedWords(body)) throw new Error(COMMENT_REFUSED)
    const uid = await this.userId()
    const rows = await this.check(this.client.from('comments').insert({ activity_id: activityId, user_id: uid, body }).select('id,created_at'))
    const r = (rows as { id: string; created_at: string }[])[0]!
    return { id: r.id, activityId, userId: uid, body, at: Date.parse(r.created_at) }
  }

  async deleteComment(id: string): Promise<void> {
    await this.check(this.client.from('comments').delete().eq('id', id))
  }

  /** Who joined these challenges: this rider and their friends. */
  async entries(challengeIds: readonly string[]): Promise<{ challengeId: string; userId: string }[]> {
    if (challengeIds.length === 0) return []
    const rows = await this.check(this.client.from('challenge_entries').select('challenge_id,user_id').in('challenge_id', [...challengeIds]))
    return (rows as { challenge_id: string; user_id: string }[]).map((r) => ({ challengeId: r.challenge_id, userId: r.user_id }))
  }

  async join(challengeId: string, on: boolean): Promise<void> {
    const uid = await this.userId()
    if (on) await this.check(this.client.from('challenge_entries').upsert({ challenge_id: challengeId, user_id: uid }, { onConflict: 'challenge_id,user_id', ignoreDuplicates: true }))
    else await this.check(this.client.from('challenge_entries').delete().eq('challenge_id', challengeId).eq('user_id', uid))
  }

  /**
   * Reports a ride (activity id), comment (comment id) or rider (user id). It's
   * held back from the reporter at once, and from everyone but its owner until
   * the moderator decides; the database fills in whose it is and emails the
   * moderator. Reporting the same thing again does nothing more.
   */
  async report(kind: ReportKind, targetId: string, reason: ReportReason, note: string | null): Promise<void> {
    await this.check(this.client.from('reports').insert({ kind, target_id: targetId, reason, note: note?.trim() || null }))
  }

  /** Blocks a rider: the friendship ends and neither sees the other's things again. */
  async block(other: string): Promise<void> {
    await this.check(this.client.rpc('block_rider', { p_other: other }))
  }

  async unblock(other: string): Promise<void> {
    await this.check(this.client.rpc('unblock_rider', { p_other: other }))
  }

  async blocks(): Promise<BlockedRider[]> {
    const rows = (await this.check(this.client.rpc('my_blocks'))) as { user_id: string; display_name: string; photo: string | null; since: string }[]
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: cleanText(r.display_name), photo: r.photo, since: Date.parse(r.since) }))
  }

  /** Records that this rider agreed to this version of the Community terms. */
  async agreeToTerms(version: string): Promise<void> {
    await this.check(this.client.rpc('agree_to_community_terms', { p_version: version }))
  }
}
