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

/** An install from before the change: its settings file says auto-upload to intervals.icu and Completed activities are off. */
async function olderInstall() {
  settingsStore.setState(await patchSettings({ autoUpload: { intervals: false }, intervalsSync: { activities: false } }), true)
  expect(settingsStore.getState().upgrades).toEqual([])
}

const BOTH = ['intervals-auto-upload-on', 'intervals-activities-on']

beforeEach(() => {
  localStorage.clear()
  settingsStore.setState(DEFAULT_SETTINGS, true)
})

describe('switching intervals.icu auto-upload and Completed activities on once', () => {
  it('turns both on where a key is saved, and only the once: switched back off, they stay off', async () => {
    withIntervals(true)
    await olderInstall()
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload).toEqual({ strava: true, intervals: true })
    expect(settingsStore.getState().intervalsSync.activities).toBe(true)
    expect(settingsStore.getState().upgrades).toEqual(BOTH)

    await patchSettings({ autoUpload: { intervals: false }, intervalsSync: { activities: false } })
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().intervalsSync.activities).toBe(false)
  })

  it('turns Completed activities on for a Mac that already had 1.6.3, where auto-upload was done', async () => {
    withIntervals(true)
    await olderInstall()
    await patchSettings({ autoUpload: { intervals: false }, upgrades: ['intervals-auto-upload-on'] })
    await runSettingsUpgrades()
    // the rider turned auto-upload off after 1.6.3 switched it on: that stays
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().intervalsSync.activities).toBe(true)
    expect(settingsStore.getState().upgrades).toEqual(BOTH)
  })

  it('leaves them alone without a key, and saving one later is what turns them on (main does that)', async () => {
    withIntervals(false)
    await olderInstall()
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(false)
    expect(settingsStore.getState().intervalsSync.activities).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(BOTH)
  })

  it('has nothing to change on a new install without a key', async () => {
    withIntervals(false)
    await runSettingsUpgrades()
    expect(settingsStore.getState().autoUpload.intervals).toBe(true)
    expect(settingsStore.getState().intervalsSync.activities).toBe(false)
    expect(settingsStore.getState().upgrades).toEqual(BOTH)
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
