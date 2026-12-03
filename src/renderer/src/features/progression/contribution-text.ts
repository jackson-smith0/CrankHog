// What one ride did to the training levels, in words, and why a ride isn't in them.
import { CATEGORIES, CATEGORY_IN_TEXT, CATEGORY_LABEL, type Category } from '@core/progression/bands'
import type { Contribution } from '@core/progression/progression'
import type { RideStatus } from '../../db/progression'

export const formatLevel = (v: number): string => v.toFixed(1)

function changes(c: Contribution): { cat: Category; from: number; to: number }[] {
  return CATEGORIES.filter((k) => Math.abs(c.after[k] - c.before[k]) >= 0.05).map((k) => ({ cat: k, from: c.before[k], to: c.after[k] }))
}

/** What one ride did to the levels, as short phrases. */
export function contributionText(c: Contribution): string {
  const ch = changes(c)
  const parts = ch.map((x) => `${CATEGORY_LABEL[x.cat]} ${formatLevel(x.from)} → ${formatLevel(x.to)}`)
  if (!c.counts) parts.push('FTP test: holds levels, never raises them')
  else if (ch.length === 0) parts.push('no change, but it kept them from slipping')
  if (c.missed) parts.push(`missed the planned ${CATEGORY_IN_TEXT[c.missed]} target, or rode it at reduced intensity`)
  if (c.halved && ch.some((x) => x.to > x.from)) parts.push(c.halved === 'rpe' ? 'half credit, as you rated it RPE 9 or more' : 'half credit, as it felt poor')
  return parts.join('; ')
}

/** Why a ride with power isn't in the levels (or isn't yet), or null when it is or nothing is known. */
export function notCountedText(status: RideStatus | undefined, hasRow: boolean, streamsMayArrive: boolean): string | null {
  switch (status) {
    case 'no-ftp':
      return 'Not counted in your levels: no FTP was set near this ride.'
    case 'no-streams':
      return "Not scored: levels are worked out from second-by-second power, and none was saved with this ride. Older versions and some imports didn't keep it."
    case 'no-power':
      return "Not scored: this ride's second-by-second power has no readings."
    case 'awaiting-streams':
      return streamsMayArrive ? 'Not counted yet: waiting for its second-by-second power to sync.' : 'Not counted yet: waiting to be scored.'
    case 'pending':
      return hasRow ? 'Not counted yet: being scored again.' : 'Not counted yet: waiting to be scored.'
    default:
      return null
  }
}
