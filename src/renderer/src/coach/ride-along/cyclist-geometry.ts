import type { PantsLook } from '@core/wardrobe'
import { knee } from '../toon/motion'

// Where everything is on the ride-along cyclist, in its 140×150 viewBox
// (ground at y 140, riding to the right), and the legs worked out from the
// crank angle: one path for a bare leg, or the layers a kit is drawn in.

export const GROUND = 140
export const R = 14
export const REAR = { x: 30, y: GROUND - R }
export const FRONT = { x: 108, y: GROUND - R }
export const BB = { x: 62, y: 127 }
export const CRANK = 8
export const SEAT = { x: 53, y: 104 }
export const HT_TOP = { x: 96, y: 103 }
export const HT_BOT = { x: 99, y: 112 }
export const HIP = { x: 53, y: 97 }
export const SHOULDER = { x: 83, y: 84 }
export const ELBOW = { x: 95, y: 95 }
export const HAND = { x: 103, y: 103 }
export const HEAD = { x: 93, y: 70, r: 12 }
export const THIGH = 22
export const SHIN = 21
export const CYCLIST_VIEW = { w: 140, h: 150 }

export type Pt = { x: number; y: number }

export const pt = (p: Pt) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
export const pedal = (a: number): Pt => ({ x: BB.x + CRANK * Math.cos(a), y: BB.y + CRANK * Math.sin(a) })

/** A bare leg, hip to knee to pedal, at crank angle `a`. */
export const leg = (a: number) => {
  const foot = pedal(a)
  return `M${pt(HIP)} L${pt(knee(HIP, foot, THIGH, SHIN))} L${pt(foot)}`
}

export interface LegLayers {
  /** The whole leg, hip to pedal: the edge and the skin are drawn along it. */
  leg: string
  /** What the pants cover, from the hip. */
  pants: string
  sock: string
  /** The greaves' bronze down the shin, or '' when there are none. */
  greave: string
  /** A dot at the knee (drawn with a fat round cap) for the greaves' knee guard, or ''. */
  knee: string
  shoe: string
}

/** How far down the shin each pattern's pants reach (0 at the knee, 1 at the pedal); below 0 stops on the thigh. */
const PANTS_REACH: Record<PantsLook['pattern'], number> = { bibs: -0.12, panel: -0.12, tights: 0.92, warmers: 0.45, knickers: 0.22, greaves: -0.4 }

/** A kitted leg at crank angle `a`, in the layers it's drawn in. */
export function legLayers(a: number, pattern: PantsLook['pattern']): LegLayers {
  const foot = pedal(a)
  const k = knee(HIP, foot, THIGH, SHIN)
  const reach = PANTS_REACH[pattern]
  const pants = reach < 0 ? `M${pt(HIP)} L${pt(lerp(HIP, k, 1 + reach))}` : `M${pt(HIP)} L${pt(k)} L${pt(lerp(k, foot, reach))}`
  const sockFrom = pattern === 'knickers' ? 0.22 : pattern === 'greaves' ? 0.8 : 0.74
  const roman = pattern === 'greaves'
  return {
    leg: `M${pt(HIP)} L${pt(k)} L${pt(foot)}`,
    pants,
    sock: `M${pt(lerp(k, foot, sockFrom))} L${pt(lerp(k, foot, 0.94))}`,
    greave: roman ? `M${pt(lerp(k, foot, 0.06))} L${pt(lerp(k, foot, 0.78))}` : '',
    knee: roman ? `M${pt(k)} L${pt({ x: k.x + 0.01, y: k.y })}` : '',
    shoe: `M${pt({ x: foot.x - 2.5, y: foot.y })} L${pt({ x: foot.x + 3.5, y: foot.y + 0.4 })}`,
  }
}
