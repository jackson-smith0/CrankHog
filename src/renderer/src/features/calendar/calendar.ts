// The Calendar's grids: a month (weeks Monday to Sunday covering the whole
// month) or a single week, each day with its rides, other sports, planned
// workouts and marks (events and days off), and each week with its totals.
// Local calendar days throughout, so a clock change never moves anything.
import type { RideSummary } from '@core/ride/types'
import { activityGroup } from '@core/sport/group'
import { weekdayOf, type DayMark } from '@core/workout/plan'
import { addDays, completions, dateKey, dateKeyToMs, scheduleStatus, type DateKey, type ScheduleStatus, type ScheduledWorkout } from '@core/workout/schedule'
import type { OtherActivity } from '../../db/db'

/** A planned workout on the calendar. Done ones show as their ride or activity instead (see plannedRideIds, plannedActivityIds). */
export interface PlannedOnDay {
  entry: ScheduledWorkout
  status: Exclude<ScheduleStatus, 'done'>
}

export interface CalendarDay {
  /** Local midnight, epoch ms. */
  date: number
  key: DateKey
  day: number
  /** In the month on screen; every day of a week is. */
  inMonth: boolean
  isToday: boolean
  isPast: boolean
  rides: RideSummary[]
  /** Runs, swims, squash and everything that isn't a ride in the history. */
  activities: OtherActivity[]
  tss: number
  planned: PlannedOnDay[]
  /** Rides that completed a planned workout. */
  plannedRideIds: string[]
  /** Activities that completed a planned session. */
  plannedActivityIds: string[]
  marks: DayMark[]
}

export interface CalendarWeek {
  days: CalendarDay[]
  startKey: DateKey
  endKey: DateKey
  /** Totals of real rides: simulated ones show on their day but don't count. */
  rides: number
  movingS: number
  tss: number
  /** Workouts planned in the week, done or not. */
  planned: number
}

export interface CalendarMonth {
  year: number
  /** 0-11. */
  month: number
  weeks: CalendarWeek[]
  rides: number
  movingS: number
  tss: number
  /** Workouts planned in the month, done or not. */
  planned: number
}

export interface CalendarInput {
  rides: readonly RideSummary[]
  schedule?: readonly ScheduledWorkout[]
  activities?: readonly OtherActivity[]
  marks?: readonly DayMark[]
  now?: number
}

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const it of items) {
    const k = key(it)
    const list = m.get(k)
    if (list) list.push(it)
    else m.set(k, [it])
  }
  return m
}

/** A day of the grid from the inputs, worked out once for the whole range. */
function dayMaker(input: CalendarInput): (d: Date, inMonth: boolean) => CalendarDay {
  const { rides, schedule = [], activities = [], marks = [], now = Date.now() } = input
  const ridesByDay = groupBy(rides, (r) => dateKey(r.startedAt))
  const activitiesByDay = groupBy(activities, (a) => dateKey(a.startedAt))
  const marksByDay = groupBy(marks, (m) => m.date)
  const today = dateKey(now)
  const done = completions(
    schedule,
    rides.map((r) => ({ id: r.id, startedAt: r.startedAt, workoutId: r.workoutId, simulated: r.simulated })),
    activities.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a) })),
  )
  const doneRides = new Set(done.values())
  const plannedByDay = groupBy(
    schedule.filter((e) => !done.has(e.id)).map((entry) => ({ entry, status: scheduleStatus(entry, false, today) as PlannedOnDay['status'] })),
    (p) => p.entry.date,
  )
  return (d, inMonth) => {
    const key = dateKey(d.getTime())
    const list = (ridesByDay.get(key) ?? []).slice().sort((a, b) => a.startedAt - b.startedAt)
    const dayActivities = (activitiesByDay.get(key) ?? []).slice().sort((a, b) => a.startedAt - b.startedAt)
    return {
      date: d.getTime(),
      key,
      day: d.getDate(),
      inMonth,
      isToday: key === today,
      isPast: key < today,
      rides: list,
      activities: dayActivities,
      tss: list.reduce((s, r) => s + (r.tss ?? 0), 0),
      planned: plannedByDay.get(key) ?? [],
      plannedActivityIds: dayActivities.filter((a) => doneRides.has(a.id)).map((a) => a.id),
      plannedRideIds: list.filter((r) => doneRides.has(r.id)).map((r) => r.id),
      marks: marksByDay.get(key) ?? [],
    }
  }
}

/** Workouts planned on the days, done or not. */
const plannedOn = (days: readonly CalendarDay[]) => days.reduce((n, d) => n + d.planned.length + d.plannedRideIds.length + d.plannedActivityIds.length, 0)

/** Seven days and their totals. The totals count real riding only, as the volume beside them does. */
function weekOf(days: CalendarDay[]): CalendarWeek {
  const inWeek = days.flatMap((d) => d.rides).filter((r) => !r.simulated)
  return {
    days,
    startKey: days[0]!.key,
    endKey: days[6]!.key,
    rides: inWeek.length,
    movingS: inWeek.reduce((s, r) => s + r.movingS, 0),
    tss: inWeek.reduce((s, r) => s + (r.tss ?? 0), 0),
    planned: plannedOn(days),
  }
}

/** The grid for one month. */
export function calendarMonth(year: number, month: number, input: CalendarInput): CalendarMonth {
  const makeDay = dayMaker(input)
  const lead = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const weeksCount = Math.ceil((lead + daysInMonth) / 7)
  const weeks: CalendarWeek[] = []
  for (let w = 0; w < weeksCount; w++) {
    const days: CalendarDay[] = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(year, month, 1 - lead + w * 7 + i)
      days.push(makeDay(d, d.getMonth() === month))
    }
    weeks.push(weekOf(days))
  }
  const inMonth = weeks.flatMap((w) => w.days).filter((d) => d.inMonth)
  const real = inMonth.flatMap((d) => d.rides).filter((r) => !r.simulated)
  return {
    year,
    month,
    weeks,
    rides: real.length,
    movingS: real.reduce((s, r) => s + r.movingS, 0),
    tss: real.reduce((s, r) => s + (r.tss ?? 0), 0),
    planned: plannedOn(inMonth),
  }
}

/** One week, Monday to Sunday, from the Monday `start`. */
export function calendarWeek(start: DateKey, input: CalendarInput): CalendarWeek {
  const makeDay = dayMaker(input)
  const first = new Date(dateKeyToMs(start))
  return weekOf(Array.from({ length: 7 }, (_, i) => makeDay(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i), true)))
}

export const MARK_NAME: Record<DayMark['kind'], string> = { event: 'Event', rest: 'Rest day', sick: 'Sick', travel: 'Travel' }

/** How strongly to shade a day: 0 (no load) to 3 (a big day), by TSS. */
export function loadBand(tss: number): 0 | 1 | 2 | 3 {
  if (tss <= 0) return 0
  if (tss < 50) return 1
  if (tss < 100) return 2
  return 3
}

/** The month before or after, as [year, month]. */
export function shiftMonth(year: number, month: number, by: number): [number, number] {
  const d = new Date(year, month + by, 1)
  return [d.getFullYear(), d.getMonth()]
}

/** The Monday of the week `key` is in. */
export const weekStart = (key: DateKey): DateKey => addDays(key, -weekdayOf(key))

/**
 * The day the calendar is on after moving to a month: today in this month,
 * otherwise its first Thursday, so the week view then shows its first week
 * that is mostly in the month, not one that is mostly the month before.
 */
export function monthCursor(year: number, month: number, today: DateKey): DateKey {
  const first = dateKey(new Date(year, month, 1).getTime())
  if (first.slice(0, 7) === today.slice(0, 7)) return today
  return addDays(first, (3 - weekdayOf(first) + 7) % 7)
}

/**
 * The day the calendar is on after moving to the week from the Monday `start`:
 * today in this week, otherwise its Thursday, so the month view then shows the
 * month most of the week is in.
 */
export function weekCursor(start: DateKey, today: DateKey): DateKey {
  return weekStart(today) === start ? today : addDays(start, 3)
}
