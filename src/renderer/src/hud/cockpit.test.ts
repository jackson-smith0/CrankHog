import { describe, expect, it } from 'vitest'
import { AppSettingsSchema } from '@shared/settings'
import { COCKPIT_CENTRES, COCKPIT_DEFAULT, WIDGET_BY_ID } from './catalog'

describe('the full-window cockpit', () => {
  it('only ever names metrics the HUD knows', () => {
    for (const id of [...COCKPIT_DEFAULT.left, ...COCKPIT_DEFAULT.right, ...COCKPIT_CENTRES]) expect(WIDGET_BY_ID.has(id), id).toBe(true)
  })

  it('has power in all its middle choices', () => {
    for (const id of COCKPIT_CENTRES) expect(WIDGET_BY_ID.get(id)!.group).toBe('Power')
  })

  it('reads settings saved before it existed with its defaults', () => {
    const old = AppSettingsSchema.parse({ hud: { free: ['hr'], workout: null, route: null } })
    expect(old.hud.free).toEqual(['hr'])
    expect(old.hud.cockpit).toEqual({ centre: 'power3s', left: null, right: null, roadAhead: true, interval: true, startIn: 'last', lastExpanded: false })
  })

  it('puts the coach beside the rider unless they choose otherwise', () => {
    expect(AppSettingsSchema.parse({}).coach.onRoad).toBe('alongside')
  })
})
