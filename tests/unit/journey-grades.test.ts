// The grade a shipped journey shows (the readout, the road ahead, the grade in the
// ride's file) has to look like the real road. (A journey never changes the
// trainer: SIM mode keeps the slope the rider or the workout sets.) The shipped
// elevation comes from satellite data, which on a road cut into a steep hillside
// picks up the slope above and below it, so before it was smoothed for that the
// Stelvio read 18 % (the real road tops out at 12-14 %) and the number on screen
// jumped 15 points within 100 m.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { courseFromData, type JourneyData } from '../../src/core/journeys/course'

const load = (id: string) => courseFromData(JSON.parse(readFileSync(join(import.meta.dirname, `../../src/renderer/src/journeys/data/${id}.json`), 'utf8')) as JourneyData)

describe('shipped journey grades', () => {
  it.each([
    ['stelvio', 14],
    ['ventoux', 14],
    ['big-sur', 12],
  ])('%s never reads steeper than the real road', (id, maxPct) => {
    const grades = load(id).route.profile.map((p) => p.gradePct)
    expect(Math.max(...grades)).toBeLessThan(maxPct)
  })

  it('changes no faster than a real road does', () => {
    const profile = load('stelvio').route.profile
    for (let i = 10; i < profile.length; i += 10) expect(Math.abs(profile[i]!.gradePct - profile[i - 10]!.gradePct)).toBeLessThanOrEqual(4.01)
  })

  it('keeps the climb as steep as it is: the Stelvio from Bormio still averages over 7 %, with kilometres near 10 %', () => {
    const course = load('stelvio')
    const summit = course.milestones.find((m) => m.kind === 'summit')!.atM
    const climb = course.route.profile.filter((p) => p.distM <= summit)
    expect((climb.at(-1)!.ele - climb[0]!.ele) / summit).toBeGreaterThan(0.07)
    let steepestKm = 0
    for (let k = 0; (k + 1) * 1000 <= summit; k++) {
      const a = climb.find((p) => p.distM >= k * 1000)!
      const b = climb.find((p) => p.distM >= (k + 1) * 1000)!
      steepestKm = Math.max(steepestKm, ((b.ele - a.ele) / (b.distM - a.distM)) * 100)
    }
    expect(steepestKm).toBeGreaterThan(9)
  })
})
