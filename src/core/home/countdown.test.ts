import { describe, expect, it } from 'vitest'
import type { DayMark } from '../workout/plan'
import { countdown, daysToGo } from './countdown'

const today = '2026-12-01'
const event = (id: string, date: string, priority?: DayMark['priority'], name: string | undefined = id): DayMark => ({ id, date, kind: 'event', ...(name ? { name } : {}), ...(priority ? { priority } : {}) })

describe('the countdown on Home', () => {
  it('counts down to every race from today on, nearest first, whatever its priority', () => {
    const c = countdown([event('Lake Placid', '2027-07-25', 'A'), event('Dallas', '2027-04-04', 'B'), event('Gone', '2026-11-30', 'A'), event('Today', today, 'C')], today)
    expect(c.events.map((e) => [e.name, e.priority, e.days])).toEqual([
      ['Today', 'C', 0],
      ['Dallas', 'B', 124],
      ['Lake Placid', 'A', 236],
    ])
    expect(c.more).toBe(0)
  })

  it('leaves out days off, and takes an event saved without a priority as an A', () => {
    const c = countdown([{ id: 'r', date: '2026-12-03', kind: 'rest' }, { id: 't', date: '2026-12-04', kind: 'travel' }, event('Fondo', '2026-12-20')], today)
    expect(c.events).toEqual([{ id: 'Fondo', name: 'Fondo', priority: 'A', date: '2026-12-20', days: 19 }])
  })

  it('shows the nearest few, and always the next A race', () => {
    const marks = [event('c1', '2026-12-05', 'C'), event('c2', '2026-12-12', 'C'), event('b1', '2026-12-19', 'B'), event('b2', '2027-01-09', 'B'), event('a1', '2027-02-01', 'A'), event('a2', '2027-06-01', 'A')]
    expect(countdown(marks, today)).toMatchObject({ events: [{ id: 'c1' }, { id: 'c2' }, { id: 'a1' }], more: 3 })
    // with the A among the nearest, nothing is swapped
    expect(countdown(marks.slice(2), today)).toMatchObject({ events: [{ id: 'b1' }, { id: 'b2' }, { id: 'a1' }], more: 1 })
    expect(countdown(marks, today, 6).more).toBe(0)
  })

  it('puts the A first when two races share a day, and counts across a clock change by calendar days', () => {
    // the clocks go forward on 14 March in the US and 28 March in Europe
    const c = countdown([event('b', '2027-04-01', 'B'), event('a', '2027-04-01', 'A')], '2027-03-01')
    expect(c.events.map((e) => [e.id, e.days])).toEqual([
      ['a', 31],
      ['b', 31],
    ])
  })

  it('is empty with nothing ahead', () => {
    expect(countdown([event('Gone', '2026-11-01', 'A')], today)).toEqual({ events: [], more: 0 })
  })

  it('says how long to go', () => {
    expect([daysToGo(0), daysToGo(1), daysToGo(120)]).toEqual(['today', '1 day', '120 days'])
  })
})
