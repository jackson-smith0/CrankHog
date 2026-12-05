import { challengesFor } from '../community/boards'
import { distanceUnit, elevationUnit, type UnitSystem } from '../units'
import type { Unlock } from './unlock'

// How to earn an item, in a line, for its card.

const KM_PER_MI = 1.609344
const FT_PER_M = 3.28084

const grouped = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const km = (n: number, u: UnitSystem): string => `${grouped(u === 'imperial' ? n / KM_PER_MI : n)} ${distanceUnit(u)}`
const metres = (n: number, u: UnitSystem): string => `${grouped(u === 'imperial' ? n * FT_PER_M : n)} ${elevationUnit(u)}`

const ACHIEVEMENTS: Record<string, string> = {
  'ftp-test': 'Finish an FTP test',
  'wkg-4': 'Reach 4 W/kg',
  'early-bird,night-owl': 'Ride before 6 am and after 10 pm',
}

const SOLO: Record<Extract<Unlock, { kind: 'solo' }>['id'], (u: UnitSystem) => string> = {
  journey: () => 'Finish a journey',
  'workout-2h': () => 'Finish a workout of 2 h or more',
  'climb-2000': (u) => `Climb ${metres(2000, u)} in one ride`,
  'streak-7': () => 'Ride 7 days in a row',
}

const goal = (kind: 'distance' | 'time' | 'climb'): number => challengesFor('2000-01').find((c) => c.kind === kind)!.goal

export function unlockLabel(rule: Unlock, units: UnitSystem): string {
  switch (rule.kind) {
    case 'free':
      return 'Free'
    case 'rides':
      return rule.count === 1 ? 'Finish your first ride' : `Finish ${grouped(rule.count)} rides`
    case 'hours':
      return `Ride ${grouped(rule.hours)} h in total`
    case 'distance':
      return `Ride ${km(rule.km, units)} in total`
    case 'achievement':
      return ACHIEVEMENTS[rule.ids.join(',')] ?? `Earn ${rule.ids.join(' and ')}`
    case 'month-goal':
      if (rule.goal === 'distance') return `Ride ${km(goal('distance') / 1000, units)} in a month`
      if (rule.goal === 'time') return `Ride ${grouped(goal('time') / 3600)} h in a month`
      return `Climb ${metres(goal('climb'), units)} in a month`
    case 'solo':
      return SOLO[rule.id](units)
    case 'secret':
      return 'Hidden'
  }
}
