// Events and days off on the calendar. Plans on the calendar skip rest, sick
// and travel days and stop before their event, so every change re-lays them.
import type { DayMark } from '@core/workout/plan'
import { dateKey } from '@core/workout/schedule'
import { db } from '../db/db'
import { relayAllPlans } from './plans-repo'

const newId = () => `m${Date.now().toString(36)}${crypto.randomUUID().slice(0, 8)}`

export async function addMark(mark: Omit<DayMark, 'id'>): Promise<DayMark> {
  const m: DayMark = { ...mark, id: newId(), ...(mark.name !== undefined ? { name: mark.name.trim() } : {}) }
  await db().dayMarks.put(m)
  await relayAllPlans()
  return m
}

/** Several marks at once (a week of travel), with one re-lay. */
export async function addMarks(marks: readonly Omit<DayMark, 'id'>[]): Promise<DayMark[]> {
  const rows = marks.map((mark): DayMark => ({ ...mark, id: newId(), ...(mark.name !== undefined ? { name: mark.name.trim() } : {}) }))
  await db().dayMarks.bulkPut(rows)
  await relayAllPlans()
  return rows
}

/** Puts back a mark as it was (an undo), with its id. */
export async function restoreMark(mark: DayMark): Promise<void> {
  await db().dayMarks.put(mark)
  await relayAllPlans()
}

/** Takes several marks off at once, with one re-lay. */
export async function removeMarks(ids: readonly string[]): Promise<void> {
  await db().dayMarks.bulkDelete([...ids])
  await relayAllPlans()
}

export async function updateMark(id: string, patch: Partial<Omit<DayMark, 'id'>>): Promise<void> {
  await db().dayMarks.update(id, patch)
  await relayAllPlans()
}

export async function removeMark(id: string): Promise<void> {
  await db().dayMarks.delete(id)
  // a plan built to this event keeps running, just without an end
  await relayAllPlans()
}

/** Every event from this day on, whatever its priority: the countdown on Home picks from them (`@core/home/countdown`). */
export async function upcomingEvents(now: number): Promise<DayMark[]> {
  return (await db().dayMarks.where('date').aboveOrEqual(dateKey(now)).toArray()).filter((m) => m.kind === 'event')
}
