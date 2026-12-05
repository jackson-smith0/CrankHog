import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { RideSummary } from '@core/ride/types'
import { addDays, dateKey, dateKeyToMs, isDateKey, type DateKey } from '@core/workout/schedule'
import type { ProjectedPmcRow } from '@core/metrics/pmc'
import { volumeBetween, type VolumeTotals } from '@core/workout/volume'
import type { AppSettings } from '@shared/settings'
import type { OtherActivity } from '../../db/db'
import { moveScheduled } from '../../plan/schedule-repo'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Segmented, type SegmentedOption } from '../../ui/Segmented'
import { formatDurationShort } from '../../ui/format'
import { useNow } from '../../ui/useNow'
import { PlannedWorkoutDialog } from '../plan/PlannedWorkoutDialog'
import { ActivityDialog } from './ActivityDialog'
import { calendarMonth, calendarWeek, monthCursor, shiftMonth, weekCursor, weekStart, type CalendarDay, type CalendarMonth, type CalendarWeek, type PlannedOnDay } from './calendar'
import { DayCell, type DayCellProps } from './DayCell'
import type { DayMode } from './DayDialog'
import { useCalendarData } from './use-calendar-data'
import { PeriodVolume, WeekVolume } from './VolumePane'

type CalendarView = AppSettings['calendar']['view']

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
const WEEK = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const WEEK_OF = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const VIEWS: SegmentedOption<CalendarView>[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
]

/** What a card's click does, and where a day's click goes: the same in the month and the week. */
type CardHandlers = Pick<DayCellProps, 'planNames' | 'previews' | 'stats' | 'onRide' | 'onPlanned' | 'onActivity' | 'onDay'>

/**
 * The training calendar, a month or a week at a time (the rider's choice,
 * kept for this device): rides, other sports and planned workouts on each day,
 * with today highlighted and past days greyed. Done workouts go green and
 * missed ones red. Each planned workout shows its length, its average planned
 * power and its shape. Beside each week of the month, and at the top of a
 * week, planned against completed volume and fitness at the week's end. Drag
 * a planned workout to another day to move it, or click it to ride it, move
 * it or remove it. Click a day itself to put a workout on it (`onDay`), or its
 * event or day off to change those.
 */
export function TrainingCalendar({ onDay }: { onDay?: (day: CalendarDay, mode?: DayMode) => void }) {
  const view = useSettings((s) => s.calendar.view)
  const nowMs = useNow()
  const today = dateKey(nowMs)
  // the day the calendar is on: the month view shows its month, the week view its week
  const [cursor, setCursor] = useState<DateKey>(today)
  // on today at midnight (a week left open into Monday, say): stay on today
  const [seenToday, setSeenToday] = useState(today)
  if (seenToday !== today) {
    setSeenToday(today)
    if (cursor === seenToday) setCursor(today)
  }
  const navigate = useNavigate()
  const [openPlanned, setOpenPlanned] = useState<PlannedOnDay | null>(null)
  const [openActivity, setOpenActivity] = useState<OtherActivity | null>(null)

  const at = new Date(dateKeyToMs(cursor))
  const [year, month] = [at.getFullYear(), at.getMonth()]
  const monday = weekStart(cursor)
  // the month grid reaches a few days into the months either side
  const from = view === 'month' ? new Date(year, month, -7).getTime() : dateKeyToMs(monday)
  const to = view === 'month' ? new Date(year, month + 1, 8).getTime() : dateKeyToMs(addDays(monday, 7))
  const data = useCalendarData(from, to, today)
  const input = { rides: data.rides ?? [], schedule: data.schedule ?? [], activities: data.activities ?? [], marks: data.marks ?? [], now: nowMs }
  const shown: { view: 'month'; grid: CalendarMonth } | { view: 'week'; grid: CalendarWeek } =
    view === 'month' ? { view, grid: calendarMonth(year, month, input) } : { view, grid: calendarWeek(monday, input) }
  const volumeInput = { ...data.volumeInput, today }
  const [firstKey, lastKey] =
    shown.view === 'month' ? [dateKey(new Date(year, month, 1).getTime()), dateKey(new Date(year, month + 1, 0).getTime())] : [shown.grid.startKey, shown.grid.endKey]
  const volume = volumeBetween(firstKey, lastKey, volumeInput)
  const title = shown.view === 'month' ? MONTH.format(new Date(year, month, 1)) : WEEK.formatRange(dateKeyToMs(firstKey), dateKeyToMs(lastKey))
  const isNow = shown.view === 'month' ? cursor.slice(0, 7) === today.slice(0, 7) : monday === weekStart(today)
  const step = (by: number) => setCursor(view === 'month' ? monthCursor(...shiftMonth(year, month, by), today) : weekCursor(addDays(monday, 7 * by), today))

  // a small move first, so a click on a chip still opens it
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor))
  const onDragEnd = (e: DragEndEvent) => {
    const target = e.over?.id
    const p = e.active.data.current as PlannedOnDay | undefined
    if (typeof target === 'string' && isDateKey(target) && p && p.entry.date !== target) void moveScheduled(p.entry.id, target)
  }
  const cards: CardHandlers = {
    planNames: data.planNames,
    previews: data.previews,
    stats: data.stats,
    onRide: (r: RideSummary) => void navigate({ to: '/history/$rideId', params: { rideId: r.id } }),
    onPlanned: setOpenPlanned,
    onActivity: setOpenActivity,
    onDay,
  }

  return (
    <div className="@container rounded-2xl border border-line bg-panel" data-testid="ride-calendar" data-view={view}>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-4 py-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Segmented ariaLabel="Calendar view" value={view} onChange={(v) => void patchSettings({ calendar: { view: v } })} options={VIEWS} />
            <div className="flex items-center gap-1">
              <Button size="iconSm" variant="ghost" onClick={() => step(-1)} aria-label={`Previous ${view}`} data-testid="calendar-prev">
                <ChevronLeft className="size-4" />
              </Button>
              <h2 className="min-w-44 text-center font-display text-lg font-semibold" data-testid={shown.view === 'month' ? 'calendar-month' : 'calendar-week'}>
                {title}
              </h2>
              <Button size="iconSm" variant="ghost" onClick={() => step(1)} aria-label={`Next ${view}`} data-testid="calendar-next">
                <ChevronRight className="size-4" />
              </Button>
              {!isNow && (
                <Button size="sm" variant="ghost" onClick={() => setCursor(today)}>
                  {view === 'month' ? 'Today' : 'This week'}
                </Button>
              )}
            </div>
          </div>
          <div className="pl-2 tabular text-sm text-ink-dim" data-testid="calendar-summary">
            {shown.grid.rides} ride{shown.grid.rides === 1 ? '' : 's'}
            {volume.completed.sessions > shown.grid.rides && ` + ${volume.completed.sessions - shown.grid.rides} other`} · {formatDurationShort(volume.completed.durationS)} ·{' '}
            {Math.round(volume.completed.load)} TSS
            {shown.grid.planned > 0 && ` · ${shown.grid.planned} planned`}
          </div>
        </div>
        <div className="w-full max-w-sm rounded-xl border border-line bg-panel-2 px-4 py-3">
          {shown.view === 'month' ? <PeriodVolume v={volume} /> : <PeriodVolume v={volume} fitness={data.fitness.get(lastKey)} testId="week-summary" />}
        </div>
      </div>

      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        {shown.view === 'month' ? (
          <MonthGrid month={shown.grid} title={title} cards={cards} volume={(w) => volumeBetween(w.startKey, w.endKey, volumeInput)} fitness={data.fitness} />
        ) : (
          <div className="grid grid-cols-1 @5xl:grid-cols-7" role="grid" aria-label={`Calendar for ${title}`}>
            <div className="contents" role="row">
              {shown.grid.days.map((d) => (
                <DayCell key={d.key} day={d} variant="week" {...cards} />
              ))}
            </div>
          </div>
        )}
      </DndContext>

      {openPlanned && <PlannedWorkoutDialog entry={openPlanned.entry} status={openPlanned.status} planName={openPlanned.entry.planId ? data.planNames.get(openPlanned.entry.planId) : undefined} onClose={() => setOpenPlanned(null)} />}
      {openActivity && <ActivityDialog activity={openActivity} onClose={() => setOpenActivity(null)} />}
    </div>
  )
}

/** The month: seven days a row, each week's volume beside it (under the grid, on phones). */
function MonthGrid({
  month: m,
  title,
  cards,
  volume,
  fitness,
}: {
  month: CalendarMonth
  title: string
  cards: CardHandlers
  volume: (w: CalendarWeek) => VolumeTotals
  fitness: ReadonlyMap<DateKey, ProjectedPmcRow>
}) {
  return (
    <>
      <div className="grid grid-cols-7 md:grid-cols-[repeat(7,minmax(0,1fr))_220px]" role="grid" aria-label={`Calendar for ${title}`}>
        {WEEKDAYS.map((d) => (
          <div key={d} className="eyebrow border-b border-line px-2 py-1.5 text-ink-faint" role="columnheader">
            {d}
          </div>
        ))}
        <div className="eyebrow hidden border-b border-line px-3 py-1.5 text-ink-faint md:block" role="columnheader">
          Planned and done
        </div>
        {m.weeks.map((w) => (
          <div key={w.startKey} className="contents" role="row">
            {w.days.map((d) => (
              <DayCell key={d.key} day={d} {...cards} />
            ))}
            <div className="hidden border-b border-line bg-panel p-3 md:block" role="gridcell" aria-label={`Week of ${WEEK_OF.format(w.days[0]!.date)}`}>
              <WeekVolume v={volume(w)} fitness={fitness.get(w.endKey)} testId="week-volume" />
            </div>
          </div>
        ))}
      </div>

      {/* phones: the weeks' volume under the grid */}
      <div className="divide-y divide-line md:hidden">
        {m.weeks.map((w) => (
          <div key={w.startKey} className="px-4 py-3">
            <div className="eyebrow mb-1 text-ink-faint">Week of {WEEK_OF.format(w.days[0]!.date)}</div>
            <WeekVolume v={volume(w)} fitness={fitness.get(w.endKey)} />
          </div>
        ))}
      </div>
    </>
  )
}
