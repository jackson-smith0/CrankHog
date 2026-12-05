import { describe, expect, it } from 'vitest'
import { knee } from '../toon/motion'
import { HIP, SHIN, THIGH, legLayers, pedal } from './cyclist-geometry'

/** The last point of an "M x y L x y ..." path. */
const end = (d: string) => {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
  return { x: n[n.length - 2]!, y: n[n.length - 1]! }
}
const near = (a: { x: number; y: number }, b: { x: number; y: number }, tol = 0.02) => Math.hypot(a.x - b.x, a.y - b.y) < tol

describe('legLayers', () => {
  const a = 1.1
  const foot = pedal(a)
  const k = knee(HIP, foot, THIGH, SHIN)

  it('runs the whole leg from the hip through the knee to the pedal', () => {
    expect(legLayers(a, 'bibs').leg).toBe(`M${HIP.x.toFixed(2)} ${HIP.y.toFixed(2)} L${k.x.toFixed(2)} ${k.y.toFixed(2)} L${foot.x.toFixed(2)} ${foot.y.toFixed(2)}`)
  })

  it('stops bibs above the knee', () => {
    const e = end(legLayers(a, 'bibs').pants)
    expect(Math.hypot(e.x - HIP.x, e.y - HIP.y)).toBeLessThan(THIGH)
    expect(Math.hypot(e.x - HIP.x, e.y - HIP.y)).toBeGreaterThan(THIGH * 0.8)
  })

  it('takes tights nearly to the ankle, and warmers over the knee', () => {
    const tights = end(legLayers(a, 'tights').pants)
    expect(near(tights, { x: k.x + (foot.x - k.x) * 0.92, y: k.y + (foot.y - k.y) * 0.92 })).toBe(true)
    expect(legLayers(a, 'warmers').pants).toContain(`${k.x.toFixed(2)} ${k.y.toFixed(2)}`)
    expect(legLayers(a, 'bibs').pants).not.toContain(`${k.x.toFixed(2)} ${k.y.toFixed(2)}`)
  })

  it('puts greaves and a knee guard only on greaves', () => {
    expect(legLayers(a, 'greaves').greave).not.toBe('')
    expect(legLayers(a, 'greaves').knee).toContain(`${k.x.toFixed(2)} ${k.y.toFixed(2)}`)
    expect(legLayers(a, 'tights').greave).toBe('')
    expect(legLayers(a, 'tights').knee).toBe('')
  })
})
