// What one ride did to the progression levels, in words.
import { CATEGORIES, CATEGORY_IN_TEXT, CATEGORY_LABEL, type Category } from '@core/progression/bands'
import type { Contribution } from '@core/progression/progression'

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
  if (c.halved && ch.some((x) => x.to > x.from)) parts.push('half credit for RPE 9 or more')
  return parts.join('; ')
}

