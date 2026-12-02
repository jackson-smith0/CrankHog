// React access to progression levels and power skills. Opening any view that
// uses them also scores rides that need it, so a new or imported ride counts
// as soon as it is in the history.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useSyncExternalStore } from 'react'
import { useCloud, type CloudState } from '../cloud/runtime'
import { db } from './db'
import { backfillProgress, ensureRideScores, onBackfillProgress, powerSkillsData, progressionData, type BackfillProgress, type PowerSkillsData, type ProgressionData } from './progression'

/**
 * True while cloud sync may still bring rides' streams: signed in, with no
 * pass finished or failed yet this session. A pass pulls everything new, so
 * once one has finished, a ride with power and no streams has none.
 */
export function streamsMayStillSync(s: CloudState): boolean {
  return s.status.available && s.status.signedIn && s.lastSyncAt === null && s.lastError === null
}

/** Scores rides missing a score whenever the rides, their streams (which sync may bring later), the FTP history or a sync pass change. */
function useScoring(): void {
  const rides = useLiveQuery(() => db().rides.count(), [])
  const streams = useLiveQuery(() => db().rideStreams.count(), [])
  const ftps = useLiveQuery(() => db().ftpHistory.count(), [])
  const mayArrive = useCloud(streamsMayStillSync)
  const lastSyncAt = useCloud((s) => s.lastSyncAt)
  useEffect(() => {
    if (rides === undefined || streams === undefined || ftps === undefined) return
    void ensureRideScores({ streamsMayArrive: mayArrive })
  }, [rides, streams, ftps, mayArrive, lastSyncAt])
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
