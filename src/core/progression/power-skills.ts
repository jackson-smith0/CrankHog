// Power skills: your best W/kg at twelve durations, grouped into sprint,
// attack and climb, and placed on rider standards (standards.ts). Each ride's
// mean-max power is divided by that ride's own weight, so an old ride keeps
// the weight it was ridden at, and a ride from before the rider ever set a
// weight is left out (see skillsWeightKg). Recent means the last 8 weeks.

import { STANDARD_ANCHORS_S, STANDARDS, type Sex } from './standards'

export type Skill = 'sprint' | 'attack' | 'climb'

export const SKILLS: readonly Skill[] = ['sprint', 'attack', 'climb']

export const SKILL_LABEL: Readonly<Record<Skill, string>> = { sprint: 'Sprint', attack: 'Attack', climb: 'Climb' }

export const SKILL_DURATIONS: Readonly<Record<Skill, readonly number[]>> = {
  sprint: [15, 30, 60],
  attack: [120, 180, 300, 600],
  climb: [900, 1200, 1800, 2700, 3600],
}

/** Clockwise from the top of the chart. */
export const SKILL_ORDER: readonly number[] = SKILLS.flatMap((s) => SKILL_DURATIONS[s])

export const RECENT_DAYS = 56

const DAY = 86_400_000
/** How many days after a ride the first weight the rider set may be and still stand in for its snapshot. */
export const WEIGHT_LOOKAHEAD_DAYS = 90
const EARLIEST_WEIGHT_LOOKAHEAD_MS = WEIGHT_LOOKAHEAD_DAYS * DAY

/** A weight the rider set, from the day it applies. */
export interface WeightPoint {
  date: number
  weightKg: number
}

/**
 * The weight to divide a ride's power by: its own snapshot when the rider had
 * set a weight by then; otherwise the first weight they set, if it came within
 * 90 days; otherwise null, and the ride is left out (its snapshot is only the
 * 75 kg default). The same rule as scoringFtp.
 */
export function skillsWeightKg(startedAt: number, snapshotKg: number, history: readonly WeightPoint[]): number | null {
  let earliest: WeightPoint | null = null
  for (const p of history) {
    if (!(p.weightKg > 0)) continue
    if (p.date <= startedAt && snapshotKg > 0) return snapshotKg
    if (!earliest || p.date < earliest.date) earliest = p
  }
  if (earliest && earliest.date - startedAt <= EARLIEST_WEIGHT_LOOKAHEAD_MS) return earliest.weightKg
  return null
}

export interface SkillRide {
  startedAt: number
  weightKg: number
  mmp: readonly { durationS: number; watts: number }[]
}

export interface Best {
  watts: number
  wkg: number
  startedAt: number
}

export interface DurationSkill {
  durationS: number
  skill: Skill
  recent: Best | null
  allTime: Best | null
  /** Position on the rings, 0 to 8 (ring k is the floor of tier k). Null with no effort. */
  recentTier: number | null
  allTimeTier: number | null
}

export interface PowerSkills {
  durations: DurationSkill[]
  /** Mean tier position of each skill's durations (null with none). */
  skills: Record<Skill, { recent: number | null; allTime: number | null }>
  sex: Sex
}

export const MAX_TIER = 8

/**
 * The W/kg floor of each tier at `durationS`, interpolated on log duration
 * between the table's anchors (5 s, 1 min, 5 min, FT ≈ 60 min).
 */
export function tierFloors(durationS: number, sex: Sex): number[] {
  const table = STANDARDS[sex]
  const xs = STANDARD_ANCHORS_S.map((s) => Math.log(s))
  const x = Math.log(Math.min(Math.max(durationS, STANDARD_ANCHORS_S[0]!), STANDARD_ANCHORS_S.at(-1)!))
  let k = 0
  while (k < xs.length - 2 && x > xs[k + 1]!) k++
  const f = (x - xs[k]!) / (xs[k + 1]! - xs[k]!)
  return table.floors.map((row) => row[k]! + (row[k + 1]! - row[k]!) * f)
}

/** Where a W/kg sits on the rings: k + fraction between tier k's floor and the next; under ring 1, a share of it. */
export function tierPosition(durationS: number, wkg: number, sex: Sex): number {
  const floors = tierFloors(durationS, sex)
  const first = floors[0]!
  if (wkg < first) return Math.max(0, wkg / first)
  for (let k = 0; k < floors.length - 1; k++) {
    const lo = floors[k]!
    const hi = floors[k + 1]!
    if (wkg < hi) return k + 1 + (wkg - lo) / (hi - lo)
  }
  return MAX_TIER
}

/** The tier name for a position (Below the first tier under ring 1). */
export function tierName(position: number, sex: Sex): string {
  const names = STANDARDS[sex].tiers
  if (position < 1) return 'Below ' + (names[0] ?? '').toLowerCase()
  return names[Math.min(names.length, Math.floor(position)) - 1] ?? ''
}

export function powerSkills(input: { rides: readonly SkillRide[]; sex: Sex; now: number }): PowerSkills {
  const cut = input.now - RECENT_DAYS * DAY
  const recent = new Map<number, Best>()
  const allTime = new Map<number, Best>()
  const want = new Set(SKILL_ORDER)
  for (const r of input.rides) {
    if (!(r.weightKg > 0)) continue
    for (const p of r.mmp) {
      if (!want.has(p.durationS) || !(p.watts > 0)) continue
      const b: Best = { watts: p.watts, wkg: p.watts / r.weightKg, startedAt: r.startedAt }
      const a = allTime.get(p.durationS)
      if (!a || b.wkg > a.wkg) allTime.set(p.durationS, b)
      if (r.startedAt >= cut) {
        const c = recent.get(p.durationS)
        if (!c || b.wkg > c.wkg) recent.set(p.durationS, b)
      }
    }
  }
  const durations: DurationSkill[] = SKILLS.flatMap((skill) =>
    SKILL_DURATIONS[skill].map((durationS) => {
      const rb = recent.get(durationS) ?? null
      const ab = allTime.get(durationS) ?? null
      return {
        durationS,
        skill,
        recent: rb,
        allTime: ab,
        recentTier: rb ? tierPosition(durationS, rb.wkg, input.sex) : null,
        allTimeTier: ab ? tierPosition(durationS, ab.wkg, input.sex) : null,
      }
    }),
  )
  const mean = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null)
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
  }
  const skills = Object.fromEntries(
    SKILLS.map((s) => {
      const ds = durations.filter((d) => d.skill === s)
      return [s, { recent: mean(ds.map((d) => d.recentTier)), allTime: mean(ds.map((d) => d.allTimeTier)) }]
    }),
  ) as PowerSkills['skills']
  return { durations, skills, sex: input.sex }
}

/** A rider type from the shape of the recent skills (all time when there is nothing recent). */
export type RiderType = 'sprinter' | 'puncheur' | 'climber' | 'all-rounder'

export const RIDER_TYPE_LABEL: Readonly<Record<RiderType, string>> = {
  sprinter: 'sprinter',
  puncheur: 'puncheur',
  climber: 'climber',
  'all-rounder': 'all-rounder',
}

export function riderType(p: PowerSkills): RiderType | null {
  const v = (s: Skill) => p.skills[s].recent ?? p.skills[s].allTime
  const sprint = v('sprint')
  const attack = v('attack')
  const climb = v('climb')
  if (sprint === null || attack === null || climb === null) return null
  const top = Math.max(sprint, attack, climb)
  const low = Math.min(sprint, attack, climb)
  if (top - low < 0.75) return 'all-rounder'
  if (top === sprint) return 'sprinter'
  if (top === attack) return 'puncheur'
  return 'climber'
}

/** "15s", "1m", "60m": the radar's axis labels. */
export function durationLabel(durationS: number): string {
  return durationS < 60 ? `${durationS}s` : `${Math.round(durationS / 60)}m`
}
