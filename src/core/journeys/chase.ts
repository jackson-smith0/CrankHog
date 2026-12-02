// Smoothing for the 3D view's chase camera and the riders in it: a critically
// damped spring toward a moving target, the way game cameras follow. It eases
// in and out and never overshoots, whatever the frame rate. `smoothS` is about
// how long it takes to catch up.

export interface Damped {
  value: number
  velocity: number
}

export const damped = (value: number): Damped => ({ value, velocity: 0 })

/** Moves `s` toward `target` over `dt` seconds and returns where it got to. */
export function damp(s: Damped, target: number, smoothS: number, dt: number): number {
  if (dt <= 0) return s.value
  const omega = 2 / Math.max(1e-4, smoothS)
  const x = omega * dt
  // a close fit to e^-x that stays stable for long frames
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = s.value - target
  const temp = (s.velocity + omega * change) * dt
  s.velocity = (s.velocity - omega * temp) * decay
  s.value = target + (change + temp) * decay
  return s.value
}

/** The shortest turn from one bearing to another, degrees (-180..180). */
export const turnTo = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180

/** As `damp`, for a compass bearing in degrees: it goes the short way round, and stays in 0..360. */
export function dampAngle(s: Damped, target: number, smoothS: number, dt: number): number {
  const near = s.value + turnTo(s.value, target)
  damp(s, near, smoothS, dt)
  s.value = ((s.value % 360) + 360) % 360
  return s.value
}

/**
 * How far a rider leans into a bend, degrees (positive: to the right), from
 * their speed (m/s) and how fast they're turning (degrees a second, positive
 * clockwise): the angle that balances the bend, capped where tyres would let go.
 */
export function leanInto(speedMps: number, turnDegPerS: number, maxDeg = 30): number {
  const lateral = speedMps * ((turnDegPerS * Math.PI) / 180)
  const lean = (Math.atan(lateral / 9.81) * 180) / Math.PI
  return Math.max(-maxDeg, Math.min(maxDeg, lean))
}
