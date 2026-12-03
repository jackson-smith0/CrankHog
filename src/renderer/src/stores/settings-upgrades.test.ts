import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { createWebShim } from '../platform/web-shim'
import { patchSettings, settingsStore } from './settings'
import { runSettingsUpgrades, type SettingsUpgrade } from './settings-upgrades'

/** The web shim, with intervals.icu set up or not (the shim itself never has a key). */
function withIntervals(configured: boolean) {
  const shim = createWebShim()
  const invoke: typeof shim.invoke = (channel, req) => (channel === 'intervals.status' ? Promise.resolve({ configured }) : shim.invoke(channel, req)) as never
  window.crankhog = { ...shim, invoke }
}

/** An install from before the change: its settings file says auto-upload to intervals.icu is off. */
async function olderInstall() {
  settingsStore.setState(await patchSettings({ autoUpload: { intervals: false } }), true)
  expect(settingsStore.getState().upgrades).toEqual([])
}

beforeEach(() => {
  localStorage.clear()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

describe('switching intervals.icu auto-upload on once', () => {
  it('turns it on where a key is saved, and only the once: switched back off, it stays off', async () => {
    withIntervals(true)
    await olderInstall()
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload).toEqual({ strava: true, intervals: true })
    expect(settingsStore.getState().upgrades).toEqual(['intervals-auto-upload-on'])

    await patchSettings({ autoUpload: { intervals: false } })
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
  })

  it('leaves it alone without a key, and saving one later is what turns it on (main does that)', async () => {
    withIntervals(false)
    await olderInstall()
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(['intervals-auto-upload-on'])
  })

  it('has nothing to do on a new install, where it is already on', async () => {
    withIntervals(true)
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(true)
    expect(settingsStore.getState().upgrades).toEqual(['intervals-auto-upload-on'])
  })

  it('tries a step again next launch when it fails, and still runs the ones after it', async () => {
    withIntervals(true)
    let fail = true
    const steps: SettingsUpgrade[] = [
      { id: 'flaky', patch: async () => (fail ? Promise.reject(new Error('main did not answer')) : { units: 'metric' }) },
      { id: 'steady', patch: async () => ({ weightUnit: 'kg' }) },
    ]
    await runSettingsUpgrades(steps)
    expect(settingsStore.getState().upgrades).toEqual(['steady'])
    expect(settingsStore.getState().units).toBe('imperial')
    fail = false
    await runSettingsUpgrades(steps)
    expect(settingsStore.getState().upgrades).toEqual(['steady', 'flaky'])
    expect(settingsStore.getState().units).toBe('metric')
  })
})
