// React access to progression levels and power skills. Opening any view that
// uses them also scores rides that need it, so a new or imported ride counts
// as soon as it is in the history.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useSyncExternalStore } from 'react'
import { db } from './db'
import { backfillProgress, ensureRideScores, onBackfillProgress, powerSkillsData, progressionData, type BackfillProgress, type PowerSkillsData, type ProgressionData } from './progression'

/** Scores rides missing a score whenever the rides, their streams (which sync may bring later) or the FTP history change. */
function useScoring(): void {
  const rides = useLiveQuery(() => db().rides.count(), [])
  const streams = useLiveQuery(() => db().rideStreams.count(), [])
  const ftps = useLiveQuery(() => db().ftpHistory.count(), [])
  useEffect(() => {
    if (rides === undefined || streams === undefined || ftps === undefined) return
    void ensureRideScores()
  }, [rides, streams, ftps])
}

export function useProgression(): ProgressionData | undefined {
  useScoring()
  return useLiveQuery(() => progressionData(), [])
}

export function usePowerSkills(): PowerSkillsData | undefined {
  return useLiveQuery(() => powerSkillsData(), [])
}

/** Past rides being scored, while it happens. */
export function useBackfillProgress(): BackfillProgress | null {
  return useSyncExternalStore(onBackfillProgress, backfillProgress, backfillProgress)
}
