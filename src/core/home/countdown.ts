// The countdown on Home: every event on the calendar from today on, nearest
// first, whatever its priority, so a B race on the way to the A is counted
// down too. A long season shows the nearest few, and always the next A event,
// the one the plan builds to.
import type { DayMark } from '../workout/plan'
import { dateKeyToMs, type DateKey } from '../workout/schedule'

export interface CountdownEvent {
  id: string
  name?: string
  priority: NonNullable<DayMark['priority']>
  date: DateKey
  /** Days from today; 0 is today. */
  days: number
}

export interface Countdown {
  events: CountdownEvent[]
  /** Events further on that the countdown leaves out. */
  more: number
}

/** How many events the countdown shows at most. */
export const COUNTDOWN_MAX = 3
const DAY_MS = 86_400_000
const RANK = { A: 0, B: 1, C: 2 } as const

export function countdown(marks: readonly DayMark[], today: DateKey, max = COUNTDOWN_MAX): Countdown {
  const all = marks
    .filter((m) => m.kind === 'event' && m.date >= today)
    // an event saved without a priority is an A, as everywhere else
    .map((m): CountdownEvent => ({ id: m.id, ...(m.name ? { name: m.name } : {}), priority: m.priority ?? 'A', date: m.date, days: Math.round((dateKeyToMs(m.date) - dateKeyToMs(today)) / DAY_MS) }))
    .sort((a, b) => a.date.localeCompare(b.date) || RANK[a.priority] - RANK[b.priority])
  let events = all.slice(0, max)
  const nextA = all.find((e) => e.priority === 'A')
  // the A event is the reason for the season: it takes the last place rather than drop out
  if (nextA && !events.includes(nextA)) events = [...events.slice(0, max - 1), nextA]
  return { events, more: all.length - events.length }
}

/** "today", "1 day", "120 days". */
export function daysToGo(days: number): string {
  return days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'}`
}
