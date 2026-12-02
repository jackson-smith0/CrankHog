// Progression levels: replayed from the ride history every time, like the PMC,
// so deleting or importing a ride simply changes the answer. Nothing here is
// stored.
//
// Rules (CrankHog's own):
// - Every category starts at 1.
// - A ride that scores above your level raises it: all the way for a small
//   gap, half the gap for a big one (at least 1.2), never more than 2.5 at once.
// - A ride you rated very hard (RPE 9 or more) or that felt poor raises it half as much.
// - Missing a planned workout by more than a level costs 0.2 in its category.
// - FTP tests hold levels but never raise them.
// - Each level keeps the FTP it was earned at. Whenever FTP changes, the level
//   is rescaled from that FTP to the new one, in proportion: a higher FTP
//   lowers it (the same level is harder work now), a lower FTP raises it.
// - With no ride near your level in a category for 14 days, it starts to slip.

import { addDays, dateKey, dateKeyToMs, type DateKey } from '../workout/schedule'
import { CATEGORIES, levelsOf, mapLevels, type Category, type Levels } from './bands'
import { MAX_LEVEL } from './score'

export interface ProgressionRide {
  id: string
  startedAt: number
  name: string
  kind: 'free' | 'workout' | 'route' | 'ftp-test'
  /** The FTP the ride was scored at (see scoringFtp). */
  ftpW: number
  /** The ride's own level in each category. */
  levels: Levels
  /** The planned workout's levels, when the ride followed one. */
  planned: { primary: Category | null; levels: Levels } | null
  rpe?: number
  feel?: number
}

export interface FtpPoint {
  date: number
  ftpW: number
}

export interface Contribution {
  rideId: string
  date: DateKey
  startedAt: number
  name: string
  rideLevels: Levels
  before: Levels
  after: Levels
  /** The category of the planned workout that was missed, if any. */
  missed: Category | null
  /** Why the gain was halved: an RPE of 9 or more, or a poor feel. Null when it wasn't. */
  halved: 'rpe' | 'feel' | null
  /** False for FTP tests, which hold levels but never raise them. */
  counts: boolean
}

export interface ProgressionDay {
  date: DateKey
  levels: Levels
}

export interface ProgressionState {
  levels: Levels
  history: ProgressionDay[]
  contributions: Contribution[]
  /** Days until each category starts to slip; 0 or less means it is slipping now. */
  graceDays: Levels
  /** Latest FTP, the one the levels are measured against. Null with no FTP history. */
  ftpW: number | null
}

export const START_LEVEL = 1
export const GRACE_DAYS = 14
/** Daily slip after the grace period. Aerobic fitness fades slower than top-end power. */
export const DECAY_PER_DAY: Readonly<Levels> = { endurance: 0.03, tempo: 0.04, sweetSpot: 0.05, threshold: 0.05, vo2max: 0.07, anaerobic: 0.07, sprint: 0.05 }
/** How strongly an FTP change moves each level. */
export const FTP_EXPONENT: Readonly<Levels> = { endurance: 1, tempo: 3, sweetSpot: 4, threshold: 4, vo2max: 3, anaerobic: 2, sprint: 1 }
/** A ride this close below your level still keeps it from slipping. */
const MAINTAIN_MARGIN = 0.5
const MIN_STEP = 1.2
const MAX_STEP = 2.5
const MISS_PENALTY = 0.2
const MISS_MARGIN = 1
const HARD_RPE = 9
const POOR_FEEL = 2
/** How far after a ride the first FTP entry may be and still score it. */
const EARLIEST_FTP_LOOKAHEAD_MS = 90 * 86_400_000

/**
 * The FTP to score a ride at: its own snapshot when an FTP was set by then;
 * otherwise the first FTP entry if it came within 90 days; otherwise null, and
 * the ride is left out (its snapshot is only the 200 W default).
 */
export function scoringFtp(startedAt: number, snapshotFtpW: number, history: readonly FtpPoint[]): number | null {
  if (history.length === 0) return null
  let earliest: FtpPoint | null = null
  for (const p of history) {
    if (p.date <= startedAt && snapshotFtpW > 0) return snapshotFtpW
    if (!earliest || p.date < earliest.date) earliest = p
  }
  if (earliest && earliest.date - startedAt <= EARLIEST_FTP_LOOKAHEAD_MS && earliest.ftpW > 0) return earliest.ftpW
  return null
}

const clampLevel = (v: number) => Math.min(MAX_LEVEL, Math.max(START_LEVEL, v))
const daysBetween = (a: DateKey, b: DateKey) => Math.round((dateKeyToMs(b) - dateKeyToMs(a)) / 86_400_000)

/**
 * A level earned at `fromW` as it reads at `toW`, before it is held to the
 * 1-10 scale. Above 10 is kept: the replay slips and penalises this value, so
 * a drop in FTP that pushes a level past the top loses nothing when FTP comes
 * back.
 */
function stretch(level: number, c: Category, fromW: number, toW: number): number {
  if (!(fromW > 0) || !(toW > 0) || fromW === toW) return level
  return 1 + (level - 1) * (fromW / toW) ** FTP_EXPONENT[c]
}

/** A level earned at `fromW`, as it reads at `toW`: lower at a higher FTP, higher at a lower one. */
export function rescale(level: number, c: Category, fromW: number, toW: number): number {
  return clampLevel(stretch(level, c, fromW, toW))
}

/** The level change one ride makes, before the FTP and decay rules. */
export function raise(level: number, rideLevel: number, halved: boolean): number {
  if (!(rideLevel > level)) return level
  const gap = rideLevel - level
  const step = Math.min(gap, Math.max(MIN_STEP, gap / 2), MAX_STEP) * (halved ? 0.5 : 1)
  return clampLevel(level + step)
}

/**
 * A level and the FTP it was earned at (0 for the start level, which reads the
 * same at any FTP). The level may be above 10 (see stretch); it is only held
 * to the scale when shown.
 */
interface Held {
  level: number
  ftpW: number
}

export function foldProgression(input: { rides: readonly ProgressionRide[]; ftpHistory: readonly FtpPoint[]; now: number }): ProgressionState {
  const rides = [...input.rides].sort((a, b) => a.startedAt - b.startedAt)
  const today = dateKey(input.now)
  // FTP changes, collapsed to the last entry of each day
  const ftps = [...input.ftpHistory].sort((a, b) => a.date - b.date)
  const ftpByDay = new Map<DateKey, number>()
  for (const p of ftps) if (p.ftpW > 0) ftpByDay.set(dateKey(p.date), p.ftpW)
  const latestFtp = ftps.at(-1)?.ftpW ?? null

  const contributions: Contribution[] = []
  const history: ProgressionDay[] = []
  const first = rides[0]
  if (!first) return { levels: levelsOf(START_LEVEL), history, contributions, graceDays: levelsOf(GRACE_DAYS), ftpW: latestFtp }

  const held = Object.fromEntries(CATEGORIES.map((c) => [c, { level: START_LEVEL, ftpW: 0 }])) as Record<Category, Held>
  const rawAt = (c: Category, ftpW: number) => stretch(held[c].level, c, held[c].ftpW, ftpW)
  const levelsAt = (ftpW: number): Levels => mapLevels((c) => clampLevel(rawAt(c, ftpW)))
  const start = dateKey(first.startedAt)
  const lastKept = Object.fromEntries(CATEGORIES.map((c) => [c, start])) as Record<Category, DateKey>
  // the FTP in force on the day being replayed; rides before the first entry were scored at it (see scoringFtp)
  let ftpNow = ftpByDay.values().next().value ?? 0
  for (const [d, w] of ftpByDay) if (d <= start) ftpNow = w

  let ri = 0
  for (let d = start; d <= today; d = addDays(d, 1)) {
    ftpNow = ftpByDay.get(d) ?? ftpNow
    while (ri < rides.length && dateKey(rides[ri]!.startedAt) === d) {
      const r = rides[ri++]!
      // read at the FTP the ride was scored at, so its levels and yours compare like for like
      const raw = mapLevels((c) => rawAt(c, r.ftpW))
      const before = mapLevels((c) => clampLevel(raw[c]))
      const next = { ...raw }
      const halved = r.rpe !== undefined && r.rpe >= HARD_RPE ? 'rpe' : r.feel !== undefined && r.feel <= POOR_FEEL ? 'feel' : null
      const counts = r.kind !== 'ftp-test'
      for (const c of CATEGORIES) {
        const l = r.levels[c]
        if (l > 0 && l >= before[c] - MAINTAIN_MARGIN) lastKept[c] = d
        // a raise only happens below 10, where the shown level is the raw one
        const up = counts ? raise(before[c], l, halved !== null) : before[c]
        if (up > before[c]) next[c] = up
      }
      let missed: Category | null = null
      const p = r.planned
      if (counts && p?.primary) {
        const c = p.primary
        const plannedLevel = p.levels[c]
        if (plannedLevel >= before[c] && r.levels[c] < plannedLevel - MISS_MARGIN && next[c] <= raw[c]) {
          next[c] = Math.max(START_LEVEL, raw[c] - MISS_PENALTY)
          missed = c
        }
      }
      // a level this ride moved is now earned at its FTP; the others keep theirs
      for (const c of CATEGORIES) if (next[c] !== raw[c]) held[c] = { level: next[c], ftpW: r.ftpW }
      const after = mapLevels((c) => clampLevel(next[c]))
      contributions.push({ rideId: r.id, date: d, startedAt: r.startedAt, name: r.name, rideLevels: r.levels, before, after, missed, halved, counts })
    }
    for (const c of CATEGORIES) {
      if (daysBetween(lastKept[c], d) < GRACE_DAYS) continue
      // slip the unclamped level, so the part above 10 at a lower FTP survives
      const cur = rawAt(c, ftpNow)
      const next = Math.max(START_LEVEL, cur - DECAY_PER_DAY[c])
      if (next !== cur) held[c] = { level: next, ftpW: ftpNow }
    }
    history.push({ date: d, levels: levelsAt(ftpNow) })
  }
  const graceDays = mapLevels((c) => GRACE_DAYS - daysBetween(lastKept[c], today))
  return { levels: levelsAt(ftpNow), history, contributions, graceDays, ftpW: latestFtp }
}

/** Levels on a given day of the history (or the start levels before it). */
export function levelsOn(state: ProgressionState, date: DateKey): Levels {
  let found: Levels = levelsOf(START_LEVEL)
  for (const day of state.history) {
    if (day.date > date) break
    found = day.levels
  }
  return found
}
