// Runs one community op (CommunityOpSchema) against the signed-in rider's
// cloud client. Main (the Mac) and the page (web, iPhone) both answer the
// 'community' channel through here.
import type { CommunityOp } from '@shared/ipc/contract'
import type { ActivityPush } from '@core/community/activity'
import type { CommunityApi } from './community'

export async function runCommunityOp(api: CommunityApi, op: CommunityOp): Promise<unknown> {
  switch (op.op) {
    case 'profile':
      return api.profile()
    case 'saveProfile':
      return api.saveProfile(op.profile)
    case 'friends':
      return api.friends()
    case 'addFriend':
      return api.addFriend(op.who)
    case 'answerFriend':
      return api.answerFriend(op.from, op.accept)
    case 'removeFriend':
      return api.removeFriend(op.other)
    case 'publish':
      // the shape and size are checked by CommunityOpSchema; the ride page is the rider's own
      return api.publish(op.activities as unknown as ActivityPush[])
    case 'unpublish':
      return api.unpublish(op.rideIds)
    case 'activities':
      return api.activities(op.from, op.to)
    case 'feed':
      return api.feed(op.limit, op.before)
    case 'ride':
      return api.ride(op.activityId)
    case 'rideStreams':
      return api.rideStreams(op.activityId)
    case 'kudos':
      return api.kudos(op.activityId, op.on)
    case 'comment':
      return api.comment(op.activityId, op.body)
    case 'deleteComment':
      return api.deleteComment(op.id)
    case 'entries':
      return api.entries(op.challengeIds)
    case 'join':
      return api.join(op.challengeId, op.on)
    case 'report':
      return api.report(op.kind, op.targetId, op.reason, op.note)
    case 'block':
      return api.block(op.other)
    case 'unblock':
      return api.unblock(op.other)
    case 'blocks':
      return api.blocks()
    case 'agreeToTerms':
      return api.agreeToTerms(op.version)
  }
}
