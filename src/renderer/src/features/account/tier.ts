import { useCloud } from '../../cloud/runtime'

/** Which kind of CrankHog the rider has. Both are free: Local keeps everything on this device; Hosted is signed in to a CrankHog account and syncs. */
export type Tier = 'local' | 'hosted'

export function useTier(): Tier {
  return useCloud((s) => (s.status.signedIn ? 'hosted' : 'local'))
}
