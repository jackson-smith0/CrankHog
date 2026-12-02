// The Fitness tab's training levels: the seven levels with their change
// over four weeks, what is about to slip, the level history one category at a
// time, a plain-language read, and what each recent ride did to the levels.
import { Link } from '@tanstack/react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import type uPlot from 'uplot'
import { CATEGORIES, CATEGORY_LABEL, CATEGORY_ZONE, type Category } from '@core/progression/bands'
import { levelsOn, type Contribution, type ProgressionState } from '@core/progression/progression'
import { progressionOverview } from '@core/progression/overview'
import type { RiderType } from '@core/progression/power-skills'
import { addDays } from '@core/workout/schedule'
import { axis } from '../../charts/style'
import { UPlot } from '../../charts/UPlot'
import { loadLibrary } from '../../workouts/library'
import { useCloud } from '../../cloud/runtime'
import type { ProgressionData } from '../../db/progression'
import { streamsMayStillSync, useBackfillProgress } from '../../db/use-progression'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Segmented } from '../../ui/Segmented'
import { formatDate } from '../../ui/format'
import { zoneHex } from '../../ui/zones'
import { contributionText, formatLevel } from './contribution-text'
import { LevelBars } from './LevelBars'

const HISTORY_DAYS = 180
const upperFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const CHANGE_DAYS = 28

/** Levels four weeks ago, when the history reaches back that far. */
function useLevelsBefore(state: ProgressionState | undefined) {
  return useMemo(() => (state && state.history.length > CHANGE_DAYS ? levelsOn(state, addDays(state.history.at(-1)!.date, -CHANGE_DAYS)) : null), [state])
}

/** The seven levels: shares a row with the power skills radar. */
export function ProgressionCard({ data, riderType }: { data: ProgressionData | undefined; riderType: RiderType | null }) {
  const backfill = useBackfillProgress()
  const ftpW = data?.state.ftpW ?? null
  const library = useLiveQuery(() => (ftpW ? loadLibrary(ftpW) : Promise.resolve([])), [ftpW])
  const state = data?.state
  const before = useLevelsBefore(state)
  const overview = useMemo(() => {
    if (!data) return null
    return progressionOverview({
      levels: data.state.levels,
      levels28dAgo: before,
      graceDays: data.state.graceDays,
      scored: data.scored,
      riderType,
      workouts: (library ?? []).filter((e) => e.levels?.primary && !e.workout.tags.includes('fun')).map((e) => ({ name: e.workout.name, primary: e.levels!.primary, level: e.levels!.levels[e.levels!.primary!] })),
    })
  }, [data, before, riderType, library])

  const note = (c: Category): string | null => {
    if (!state) return null
    const lvl = state.levels[c]
    const grace = state.graceDays[c]
    if (lvl > 1.05 && grace <= 0) return 'Slipping'
    if (lvl > 1.05 && grace <= 3) return `Slips in ${grace} day${grace === 1 ? '' : 's'}`
    if (before) {
      const d = lvl - before[c]
      if (Math.abs(d) >= 0.05) return `${d > 0 ? '+' : '−'}${formatLevel(Math.abs(d))} in 4 weeks`
    }
    return null
  }

  return (
    <Card data-testid="progression">
      <CardHeader
        title="Training levels"
        subtitle={
          ftpW
            ? `Based on ${Math.round(ftpW)} W FTP. Each ride raises the levels it trains; two weeks without a ride near a level lets it slip.`
            : 'Set your FTP to start: levels are measured against it.'
        }
      />
      <CardBody className="space-y-4">
        {backfill && (
          <div className="text-xs text-ink-faint" role="status">
            Scoring past rides: {backfill.done} of {backfill.total}
          </div>
        )}
        {state ? <LevelBars levels={state.levels} note={note} /> : <div className="h-48" />}
        {data && <LeftOut data={data} />}
        {overview && <p className="border-t border-line pt-4 text-sm leading-relaxed text-ink-dim">{overview}</p>}
      </CardBody>
    </Card>
  )
}

const rides = (n: number) => `${n} ride${n === 1 ? '' : 's'}`

/** The rides with power that aren't in the levels, or aren't yet, and why. */
function LeftOut({ data }: { data: ProgressionData }) {
  const mayArrive = useCloud(streamsMayStillSync)
  const syncing = mayArrive ? data.awaitingStreams : 0
  const toScore = data.pending - syncing
  const lines = [
    data.uncounted > 0 && `${rides(data.uncounted)} not counted: no FTP was set near ${data.uncounted === 1 ? 'it' : 'them'}.`,
    data.unscorable > 0 && `${rides(data.unscorable)} not scored: no second-by-second power was saved with ${data.unscorable === 1 ? 'it' : 'them'}.`,
    syncing > 0 && `${rides(syncing)} waiting for ${syncing === 1 ? 'its' : 'their'} second-by-second power to sync.`,
    toScore > 0 && `${rides(toScore)} still to score.`,
  ].filter((x): x is string => typeof x === 'string')
  if (lines.length === 0) return null
  return (
    <div className="text-xs text-ink-faint" data-testid="levels-left-out">
      {lines.join(' ')}
    </div>
  )
}

/** The levels' history one category at a time, and what each recent ride did to them. */
export function ProgressionDetailsCard({ data }: { data: ProgressionData | undefined }) {
  const state = data?.state
  if (!state || state.contributions.length === 0) return null
  return (
    <Card data-testid="progression-details">
      <CardHeader title="Level history" subtitle="How each level has moved over six months, and what each recent ride did to them." />
      <CardBody className="space-y-5">
        {state.history.length > 1 && <LevelHistory state={state} />}
        <Contributions rows={state.contributions} />
      </CardBody>
    </Card>
  )
}

function LevelHistory({ state }: { state: ProgressionState }) {
  const [cat, setCat] = useState<Category>('threshold')
  const rows = useMemo(() => state.history.slice(-HISTORY_DAYS), [state])
  const data = useMemo<uPlot.AlignedData>(() => [rows.map((r) => new Date(`${r.date}T12:00:00`).getTime() / 1000), rows.map((r) => r.levels[cat])], [rows, cat])
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="eyebrow text-ink-faint">History</div>
        <Segmented
          ariaLabel="Category"
          value={cat}
          onChange={setCat}
          className="flex-wrap"
          options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))}
        />
      </div>
      <UPlot
        ariaLabel={`${CATEGORY_LABEL[cat]} level over the last ${HISTORY_DAYS} days`}
        optsKey={`levels-${cat}`}
        data={data}
        height={180}
        options={() => ({
          scales: { x: { time: true }, y: { range: [0, 10] } },
          axes: [axis(), axis({ label: 'Level', labelSize: 14, splits: () => [0, 2, 4, 6, 8, 10] })],
          series: [{}, { label: CATEGORY_LABEL[cat], stroke: zoneHex(CATEGORY_ZONE[cat]), width: 2, points: { show: false }, value: (_u, v) => (v == null ? '' : formatLevel(v)) }],
          legend: { show: false },
          cursor: { points: { size: 8 } },
        })}
      />
    </div>
  )
}

function Contributions({ rows }: { rows: readonly Contribution[] }) {
  const recent = rows.slice(-10).reverse()
  if (recent.length === 0) return null
  return (
    <div>
      <div className="eyebrow mb-2 text-ink-faint">Recent rides</div>
      <ul className="divide-y divide-line text-sm" data-testid="contributions">
        {recent.map((c) => (
          <li key={c.rideId} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2">
            <span className="tabular w-24 shrink-0 text-ink-faint">{formatDate(c.startedAt)}</span>
            <Link to="/history/$rideId" params={{ rideId: c.rideId }} className="min-w-0 flex-1 truncate font-medium hover:underline">
              {c.name}
            </Link>
            <span className="text-ink-dim">{upperFirst(contributionText(c))}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

