import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type JourneyPrefs } from '@shared/settings'
import { settingsStore } from '../stores/settings'
import { chooseJourney } from './choice'
import { prepareRideJourney } from './ride'

const athlete = { ftpW: 250, weightKg: 75 }
const journeys = (p: Partial<JourneyPrefs>) => settingsStore.setState({ ...DEFAULT_SETTINGS, journeys: { ...DEFAULT_SETTINGS.journeys, ...p } }, true)

beforeEach(() => chooseJourney(null))

describe('prepareRideJourney with Journeys off', () => {
  it('goes somewhere at random just for the view, with nothing of where in the ride', async () => {
    journeys({ enabled: false, mode: 'drop', gps: true })
    const rj = await prepareRideJourney({ athlete })
    expect(rj?.scenery).toBe(true)
    expect(rj?.journey).toBeNull()
    expect(rj?.layer.opts).toMatchObject({ scenery: true, gps: false })
  })

  it('shows no map on any ride once the rider has said so in Settings', async () => {
    journeys({ enabled: false, mode: 'none' })
    expect(await prepareRideJourney({ athlete })).toBeNull()
    expect(await prepareRideJourney({ athlete })).toBeNull()
  })

  it('still lets one ride go somewhere when the rider picks it under Where to?', async () => {
    journeys({ enabled: false, mode: 'none' })
    chooseJourney({ kind: 'drop', courseId: null })
    expect((await prepareRideJourney({ athlete }))?.scenery).toBe(true)
    // and only that ride
    expect(await prepareRideJourney({ athlete })).toBeNull()
  })
})
