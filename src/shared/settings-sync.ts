// Which settings follow the rider to every device, and which stay with the
// device they were made on. Both go to the cloud; only the rider's part is
// applied elsewhere. Every top-level key must be listed (the Record type and a
// test make sure), so a new setting can't slip through unclassified.

import type { AppSettings, AppSettingsPatch } from './settings'

type Where = 'rider' | 'device' | 'meta'

export const SETTINGS_SYNC: Record<keyof AppSettings, Where> = {
  version: 'meta',
  // Bluetooth ids, folders and windows only mean something on this device.
  rememberedDevices: 'device',
  autoConnect: 'device',
  exportDir: 'device',
  appearance: 'device',
  hud: 'device',
  fan: 'device',
  updates: 'device',
  whatsNewSeen: 'device',
  rideSnapshots: 'device',
  // The Claude add-on is installed per Mac; two Macs mirroring one Google calendar would race.
  claude: 'device',
  googleCalendar: 'device',
  cloud: 'device',
  // The rider's own choices.
  units: 'rider',
  speedUnit: 'rider',
  weightUnit: 'rider',
  autoUpload: 'rider',
  intervalsSync: 'rider',
  rideDescription: 'rider',
  trainer: 'rider',
  coach: 'rider',
  fueling: 'rider',
  beeps: 'rider',
  journeys: 'rider',
  groupRides: 'rider',
  community: 'rider',
}

/** Fields inside a rider-level group that still belong to the device: the Mac voice, and whether this Mac has the natural voices. */
const DEVICE_FIELDS: Partial<Record<keyof AppSettings, readonly string[]>> = {
  coach: ['voiceName', 'voiceEngine'],
}

function without(o: object, fields: readonly string[] | undefined): Record<string, unknown> {
  const out = { ...(o as Record<string, unknown>) }
  for (const f of fields ?? []) delete out[f]
  return out
}

function only(o: object, fields: readonly string[]): Record<string, unknown> {
  const src = o as Record<string, unknown>
  return Object.fromEntries(fields.filter((f) => f in src).map((f) => [f, src[f]]))
}

/** The settings that follow the rider, as a patch another device merges in (nested groups merge field by field, so its voice stays). */
export function riderSettings(s: AppSettings): AppSettingsPatch {
  const out: Record<string, unknown> = {}
  for (const [k, where] of Object.entries(SETTINGS_SYNC) as [keyof AppSettings, Where][]) {
    if (where !== 'rider') continue
    const v = s[k]
    out[k] = v !== null && typeof v === 'object' && !Array.isArray(v) ? without(v, DEVICE_FIELDS[k]) : v
  }
  return out as AppSettingsPatch
}

/** The settings that stay with this device: uploaded with the rest, applied only back onto this device. */
export function deviceSettings(s: AppSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, where] of Object.entries(SETTINGS_SYNC) as [keyof AppSettings, Where][]) {
    if (where === 'device') out[k] = s[k]
  }
  for (const [k, fields] of Object.entries(DEVICE_FIELDS) as [keyof AppSettings, readonly string[]][]) out[`${k}.device`] = only(s[k] as object, fields)
  return out
}
