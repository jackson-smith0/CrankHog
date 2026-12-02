// The coach's race, shared by the ride-along and the Pixel Road.
//
// One race for the whole app, so folding the panel or switching ride views
// doesn't reset who's ahead. Advanced by whichever scene is on screen, and
// started over for every new ride.
import { RIDE_ALONG_START, coachPaceW, stepRideAlong, type RideAlongState } from '@core/coach'
import { liveStore } from '../../stores/live'
import { rideStore, riderSpeedKmh } from '../../stores/ride'

const race = { state: RIDE_ALONG_START, rideId: null as string | null, last: 0 }

/** Moves the race to `now` (a performance.now() reading) and hands back where it is. */
export function advanceRideAlong(now: number, ftpW: number): RideAlongState {
  const ride = rideStore.getState()
  if (ride.rideId !== race.rideId) {
    race.rideId = ride.rideId
    race.state = RIDE_ALONG_START
  }
  const dt = race.last === 0 ? 0 : (now - race.last) / 1000
  race.last = now
  const f = liveStore.getState()
  // waiting for the first pedal stroke holds still too
  const paused = ride.snapshot?.state === 'paused' || ride.snapshot?.state === 'waiting'
  // nobody is riding: hold still rather than let the coach ride off
  if (paused || (!ride.active && !(f.power3s ?? f.power))) return race.state
  race.state = stepRideAlong(race.state, dt, { watts: f.power3s ?? f.power, kmh: riderSpeedKmh(ride.plan, f.speedKmh) }, coachPaceW(f.trainer.targetW, ftpW))
  return race.state
}

/** Where the race is, without moving it. */
export function rideAlongState(): RideAlongState {
  return race.state
}
