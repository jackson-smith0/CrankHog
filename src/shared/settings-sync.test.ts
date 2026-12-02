import { describe, expect, it } from 'vitest'
import { AppSettingsSchema, DEFAULT_SETTINGS, mergeSettings } from './settings'
import { SETTINGS_SYNC, deviceSettings, riderSettings } from './settings-sync'

describe('settings sync', () => {
  it('classifies every setting as rider, device or meta', () => {
    expect(Object.keys(SETTINGS_SYNC).sort()).toEqual(Object.keys(AppSettingsSchema.shape).sort())
  })

  it('carries the rider part to another device without its devices, folder or voice', () => {
    const mac = mergeSettings(DEFAULT_SETTINGS, {
      units: 'metric',
      coach: { personaId: 'zen', voiceName: 'Samantha', voiceEngine: 'natural', naturalVoice: 'am_fenrir', notes: 'knees' },
      rememberedDevices: [{ role: 'trainer', chooserId: 'abc', name: 'KICKR', lastConnectedAt: 1 }],
      exportDir: '/Users/ray/Rides',
      cloud: { deviceId: 'mac-1' },
    })
    const phone = mergeSettings(DEFAULT_SETTINGS, { coach: { voiceName: 'Daniel' }, cloud: { deviceId: 'phone-1' } })
    const merged = mergeSettings(phone, riderSettings(mac))
    expect(merged.units).toBe('metric')
    expect(merged.coach.personaId).toBe('zen')
    expect(merged.coach.notes).toBe('knees')
    expect(merged.coach.voiceName).toBe('Daniel')
    // the natural voices are downloaded per Mac; the rider's pick of one follows them
    expect(merged.coach.voiceEngine).toBe('mac')
    expect(merged.coach.naturalVoice).toBe('am_fenrir')
    expect(merged.rememberedDevices).toEqual([])
    expect(merged.exportDir).toBeNull()
    expect(merged.cloud.deviceId).toBe('phone-1')
  })

  it('keeps the device part, including the voice, for the cloud copy', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { coach: { voiceName: 'Samantha' }, exportDir: '/x' })
    const d = deviceSettings(s)
    expect(d.exportDir).toBe('/x')
    expect(d['coach.device']).toEqual({ voiceName: 'Samantha', voiceEngine: 'mac' })
    expect(d.units).toBeUndefined()
  })
})
