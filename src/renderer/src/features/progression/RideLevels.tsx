// What one ride did for progression: its own level in each category it
// trained, the time in each band, and how it moved the rider's levels.
import { useLiveQuery } from 'dexie-react-hooks'
import { CATEGORIES, CATEGORY_LABEL, CATEGORY_ZONE } from '@core/progression/bands'
import type { RideSummary } from '@core/ride/types'
import { db } from '../../db/db'
import { useProgression } from '../../db/use-progression'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { formatDuration } from '../../ui/format'
import { zoneVar } from '../../ui/zones'
import { contributionText, formatLevel } from './contribution-text'

/** The change this ride made to the levels, in a line; null until it is scored or when it doesn't count. */
export function RideLevelsLine({ rideId }: { rideId: string }) {
  const progression = useProgression()
  const c = progression?.state.contributions.find((x) => x.rideId === rideId)
  if (!c) return null
  return (
    <p className="mt-2 text-sm text-ink-dim" data-testid="ride-levels-line">
      Progression levels: {contributionText(c)}.
    </p>
  )
}

export function RideLevelsCard({ ride }: { ride: RideSummary }) {
  const row = useLiveQuery(() => db().rideScores.get(ride.id), [ride.id])
  const progression = useProgression()
  const c = progression?.state.contributions.find((x) => x.rideId === ride.id)
  const score = row?.score
  if (ride.avgPower === null) return null
  const trained = score ? CATEGORIES.filter((k) => score.levels[k] >= 0.1 || score.bandS[k] >= 60) : []
  return (
    <Card className="mt-4" data-testid="ride-levels">
      <CardHeader
        title="This ride's levels"
        subtitle={row ? `Scored at ${row.ftpW} W FTP. A ride's level is how hard its work was in each category.` : 'Scoring this ride…'}
      />
      <CardBody className="space-y-3">
        {score && trained.length === 0 && <div className="text-sm text-ink-faint">All easy riding: below the endurance band.</div>}
        {score && trained.length > 0 && (
          <div className="space-y-1.5">
            {trained.map((k) => (
              <div key={k} className="flex items-center gap-3 text-sm">
                <div className="w-24 shrink-0 text-ink-dim">{CATEGORY_LABEL[k]}</div>
                <div className="tabular w-9 shrink-0 text-right font-display font-semibold">{formatLevel(score.levels[k])}</div>
                <div className="h-2.5 flex-1 rounded-full bg-panel-3">
                  <div className="h-2.5 rounded-full" style={{ width: `${(score.levels[k] / 10) * 100}%`, background: zoneVar(CATEGORY_ZONE[k]) }} />
                </div>
                <div className="tabular w-28 text-right text-xs text-ink-faint">{score.bandS[k] > 0 ? `${formatDuration(score.bandS[k])} in band` : 'from harder work'}</div>
              </div>
            ))}
          </div>
        )}
        {ride.simulated ? (
          <div className="text-sm text-ink-faint">Simulated: not counted in your levels.</div>
        ) : c ? (
          <div className="text-sm text-ink-dim">Effect on your levels: {contributionText(c)}.</div>
        ) : row && progression && !progression.state.contributions.some((x) => x.rideId === ride.id) ? (
          <div className="text-sm text-ink-faint">Not counted in your levels: no FTP was set near this ride.</div>
        ) : null}
      </CardBody>
    </Card>
  )
}
