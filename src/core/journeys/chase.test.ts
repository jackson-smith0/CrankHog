import { describe, expect, it } from 'vitest'
import { damp, dampAngle, damped, leanInto, turnTo } from './chase'

describe('damp', () => {
  it('eases toward the target without overshooting, whatever the frame rate', () => {
    for (const dt of [1 / 120, 1 / 30, 0.1]) {
      const s = damped(0)
      let last = 0
      for (let t = 0; t < 3; t += dt) {
        const v = damp(s, 10, 0.5, dt)
        expect(v).toBeGreaterThanOrEqual(last - 1e-9)
        expect(v).toBeLessThanOrEqual(10 + 1e-9)
        last = v
      }
      expect(last).toBeCloseTo(10, 1)
    }
  })

  it('stays put on a zero-length frame', () => {
    const s = damped(3)
    expect(damp(s, 10, 0.5, 0)).toBe(3)
  })
})

describe('dampAngle', () => {
  it('goes the short way round through north', () => {
    const s = damped(350)
    const v = dampAngle(s, 10, 0.3, 0.05)
    expect(v > 350 || v < 10).toBe(true)
    for (let i = 0; i < 100; i++) dampAngle(s, 10, 0.3, 0.05)
    expect(s.value).toBeCloseTo(10, 1)
  })
})

describe('turnTo', () => {
  it('is the shortest signed turn', () => {
    expect(turnTo(350, 10)).toBe(20)
    expect(turnTo(10, 350)).toBe(-20)
    expect(turnTo(0, 180)).toBe(-180)
  })
})

describe('leanInto', () => {
  it('leans into the bend, more when faster, and is capped', () => {
    expect(leanInto(10, 0)).toBe(0)
    expect(leanInto(10, 20)).toBeGreaterThan(0)
    expect(leanInto(10, -20)).toBeLessThan(0)
    expect(leanInto(15, 20)).toBeGreaterThan(leanInto(8, 20))
    expect(leanInto(20, 200)).toBe(30)
  })
})
