import type { Rider } from '@core/community/boards'
import type { CommunityState } from './runtime'

/** This rider and their friends (accepted), for boards and challenges. */
export function ridersOf(s: Pick<CommunityState, 'profile' | 'friends'>): Rider[] {
  const me: Rider[] = s.profile ? [{ userId: s.profile.userId, name: s.profile.displayName, photo: s.profile.photo, ftpW: s.profile.ftpW, weightKg: s.profile.weightKg }] : []
  return [...me, ...s.friends.filter((f) => f.direction === 'friend').map((f) => ({ userId: f.userId, name: f.name, photo: f.photo, ftpW: f.ftpW, weightKg: f.weightKg }))]
}

/** Anyone the feed may name: friends, request senders, and this rider. */
export function namesOf(s: Pick<CommunityState, 'profile' | 'friends'>): Map<string, Rider> {
  const m = new Map<string, Rider>()
  for (const f of s.friends) m.set(f.userId, { userId: f.userId, name: f.name, photo: f.photo, ftpW: f.ftpW, weightKg: f.weightKg })
  for (const r of ridersOf(s)) m.set(r.userId, r)
  return m
}
