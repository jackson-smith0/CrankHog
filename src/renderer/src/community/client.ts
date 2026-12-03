// The community calls, through the bridge: main relays them on the Mac, the
// page makes them itself on the web and iPhone (platform/web-cloud.ts).
import type { ActivityPush, FeedActivity, SharedActivity } from '@core/community/activity'
import type { AddFriendResult, BlockedRider, Comment, Feed, FriendRow, MyProfile, ProfilePush } from '@cloud/community'
import type { ReportKind, ReportReason } from '@core/community/safety'
import type { CommunityOp } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'

async function call<T>(op: CommunityOp): Promise<T> {
  const r = await bridge().invoke('community', op)
  if (!r.ok) throw new Error(r.error ?? 'The cloud refused that.')
  return r.data as T
}

export const community = {
  profile: () => call<MyProfile | null>({ op: 'profile' }),
  saveProfile: (profile: ProfilePush) => call<MyProfile>({ op: 'saveProfile', profile }),
  friends: () => call<FriendRow[]>({ op: 'friends' }),
  addFriend: (who: string) => call<AddFriendResult>({ op: 'addFriend', who }),
  answerFriend: (from: string, accept: boolean) => call<void>({ op: 'answerFriend', from, accept }),
  removeFriend: (other: string) => call<void>({ op: 'removeFriend', other }),
  publish: (activities: ActivityPush[]) => call<void>({ op: 'publish', activities }),
  unpublish: (rideIds: string[]) => call<void>({ op: 'unpublish', rideIds }),
  activities: (from: number, to: number) => call<FeedActivity[]>({ op: 'activities', from, to }),
  feed: (limit = 30, before?: number) => call<Feed>({ op: 'feed', limit, ...(before !== undefined ? { before } : {}) }),
  ride: (activityId: string) => call<SharedActivity | null>({ op: 'ride', activityId }),
  rideStreams: (activityId: string) => call<Uint8Array | null>({ op: 'rideStreams', activityId }),
  kudos: (activityId: string, on: boolean) => call<void>({ op: 'kudos', activityId, on }),
  comment: (activityId: string, body: string) => call<Comment>({ op: 'comment', activityId, body }),
  deleteComment: (id: string) => call<void>({ op: 'deleteComment', id }),
  entries: (challengeIds: string[]) => call<{ challengeId: string; userId: string }[]>({ op: 'entries', challengeIds }),
  join: (challengeId: string, on: boolean) => call<void>({ op: 'join', challengeId, on }),
  report: (kind: ReportKind, targetId: string, reason: ReportReason, note: string | null) => call<void>({ op: 'report', kind, targetId, reason, note }),
  block: (other: string) => call<void>({ op: 'block', other }),
  unblock: (other: string) => call<void>({ op: 'unblock', other }),
  blocks: () => call<BlockedRider[]>({ op: 'blocks' }),
  agreeToTerms: (version: string) => call<void>({ op: 'agreeToTerms', version }),
}

export type CommunityClient = typeof community
