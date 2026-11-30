import { useCloud } from '../cloud/runtime'
import { useCommunity } from '../community/runtime'
import { NAV, type NavItem } from './nav'

/** The nav for this build: Community only where accounts exist, with a count of friend requests waiting. */
export function useNavItems(): (NavItem & { badge: number })[] {
  const available = useCloud((s) => s.status.available)
  const waiting = useCommunity((s) => s.friends.filter((f) => f.direction === 'incoming').length)
  return NAV.filter((n) => !n.cloud || available).map((n) => ({ ...n, badge: n.to === '/community' ? waiting : 0 }))
}
