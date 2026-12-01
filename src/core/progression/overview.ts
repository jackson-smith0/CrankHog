// A plain-language read of the progression levels and power skills: where you
// are strongest and weakest, what is about to slip, what kind of rider the
// power skills say you are, and a workout or two that would move you on.

import { CATEGORIES, CATEGORY_LABEL, type Category, type Levels } from './bands'
import { difficulty } from './difficulty'
import { RIDER_TYPE_LABEL, type RiderType } from './power-skills'

export interface ProgressionFacts {
  levels: Levels
  /** Levels four weeks ago, or null when the history doesn't reach back that far. */
  levels28dAgo: Levels | null
  graceDays: Levels
  /** Rides that count. */
  scored: number
  riderType: RiderType | null
  /** Library workouts with their primary category and level there. */
  workouts: readonly { name: string; primary: Category | null; level: number }[]
}

const f1 = (v: number) => v.toFixed(1)

/** Productive workouts in a category, nearest to one level above yours first. */
export function productiveWorkouts(facts: Pick<ProgressionFacts, 'levels' | 'workouts'>, c: Category, limit = 2): string[] {
  return facts.workouts
    .filter((w) => w.primary === c && difficulty(c, w.level, facts.levels) === 'productive')
    .sort((a, b) => Math.abs(a.level - facts.levels[c] - 0.6) - Math.abs(b.level - facts.levels[c] - 0.6))
    .slice(0, limit)
    .map((w) => w.name)
}

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

export function progressionOverview(f: ProgressionFacts): string {
  if (f.scored === 0) {
    return 'No rides count towards your levels yet. Set your FTP and ride with power, and each ride raises the categories it trains.'
  }
  // sprint and anaerobic levels move on few rides; the aerobic categories say more
  const ranked = [...CATEGORIES].sort((a, b) => f.levels[b] - f.levels[a])
  const top = ranked[0]!
  const low = ranked.at(-1)!
  const parts: string[] = []
  parts.push(`Your strongest category is ${CATEGORY_LABEL[top].toLowerCase()} at ${f1(f.levels[top])}, and your weakest is ${CATEGORY_LABEL[low].toLowerCase()} at ${f1(f.levels[low])}.`)
  if (f.levels28dAgo) {
    const gains = CATEGORIES.map((c) => ({ c, d: f.levels[c] - f.levels28dAgo![c] })).filter((g) => g.d >= 0.3)
    gains.sort((a, b) => b.d - a.d)
    if (gains.length > 0) parts.push(`Over four weeks you gained most in ${list(gains.slice(0, 2).map((g) => `${CATEGORY_LABEL[g.c].toLowerCase()} (+${f1(g.d)})`))}.`)
    else parts.push('Your levels have held steady over the last four weeks.')
  }
  const slipping = CATEGORIES.filter((c) => f.levels[c] > 1.05 && f.graceDays[c] <= 0)
  const soon = CATEGORIES.filter((c) => f.levels[c] > 1.05 && f.graceDays[c] > 0 && f.graceDays[c] <= 3)
  if (slipping.length > 0) parts.push(`${list(slipping.map((c) => CATEGORY_LABEL[c]))} ${slipping.length === 1 ? 'is' : 'are'} slipping: two weeks have passed without a ride near ${slipping.length === 1 ? 'that level' : 'those levels'}.`)
  else if (soon.length > 0) parts.push(`${list(soon.map((c) => CATEGORY_LABEL[c]))} will start to slip within three days unless you ride near ${soon.length === 1 ? 'that level' : 'those levels'}.`)
  if (f.riderType) parts.push(`Your power skills say you are ${f.riderType === 'all-rounder' ? 'an' : 'a'} ${RIDER_TYPE_LABEL[f.riderType]}.`)
  // suggest something for the weakest aerobic category that the library can serve
  for (const c of [...CATEGORIES].filter((x) => x !== 'sprint').sort((a, b) => f.levels[a] - f.levels[b])) {
    const picks = productiveWorkouts(f, c)
    if (picks.length > 0) {
      parts.push(`To raise ${CATEGORY_LABEL[c].toLowerCase()}, try ${list(picks)}: productive for you right now.`)
      break
    }
  }
  return parts.join(' ')
}
