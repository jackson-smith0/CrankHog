import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudStatus, CrankHogBridge } from '@shared/ipc/contract'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { db } from '../../db/db'
import { saveRider } from '../../db/rider'
import { recordFtp, updateProfile } from '../../db/athlete-repo'
import { cloudStore } from '../../cloud/runtime'
import { settingsStore } from '../../stores/settings'
import { AccountDialog, AccountRow } from './AccountButton'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))

const invoke = vi.fn(async () => ({ ok: true }))
const status = (patch: Partial<CloudStatus>): CloudStatus => ({ available: true, signedIn: false, email: null, syncing: false, lastSyncAt: null, lastError: null, held: [], ...patch })

beforeEach(async () => {
  await db().delete()
  await db().open()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  settingsStore.setState({ ...DEFAULT_SETTINGS, weightUnit: 'kg' }, true)
  cloudStore.setState({ status: status({}), syncing: false, lastSyncAt: null, lastError: null, held: [] })
  invoke.mockClear()
  navigate.mockReset()
})
afterEach(() => cleanup())

describe('the account button', () => {
  it('shows the rider as Local until they sign in, then Hosted', async () => {
    await saveRider({ name: 'Ray' })
    render(<AccountRow onClick={() => undefined} />)
    await screen.findByText('Ray')
    expect(screen.getByTestId('tier-badge').textContent).toBe('Local')
    act(() => cloudStore.setState({ status: status({ signedIn: true, email: 'ray@example.com' }) }))
    expect(screen.getByTestId('tier-badge').textContent).toBe('Hosted')
  })

  it('says You before the rider has a name', () => {
    render(<AccountRow onClick={() => undefined} />)
    expect(screen.getAllByText('You')).toHaveLength(2) // the initials in the face, and the name
  })
})

describe('the account panel', () => {
  it('shows the athlete, and offers going Hosted to a Local rider', async () => {
    await saveRider({ name: 'Ray' })
    await recordFtp({ date: Date.now() - 1000, ftpW: 250, source: 'manual' })
    await updateProfile({ weightKg: 80 })
    render(<AccountDialog open onOpenChange={() => undefined} />)
    await screen.findByText('250')
    await screen.findByText('3.13')
    expect(screen.getByText('Everything stays on this device.')).toBeDefined()
    await act(async () => fireEvent.click(screen.getByTestId('account-sign-in')))
    expect(navigate).toHaveBeenCalledWith({ to: '/settings', search: { tab: 'account' } })
  })

  it('shows a Hosted rider their email and sync, and signs out', async () => {
    cloudStore.setState({ status: status({ signedIn: true, email: 'ray@example.com', lastSyncAt: Date.now() }) })
    render(<AccountDialog open onOpenChange={() => undefined} />)
    expect(screen.getByText('ray@example.com')).toBeDefined()
    expect(screen.getByTestId('account-sync').textContent).toContain('Up to date')
    expect(screen.queryByTestId('account-sign-in')).toBeNull()
    await act(async () => fireEvent.click(screen.getByText('Sign out')))
    expect(invoke).toHaveBeenCalledWith('cloud.signOut', {})
  })

  it('offers no sign-in in a build without a cloud project', () => {
    cloudStore.setState({ status: status({ available: false }) })
    render(<AccountDialog open onOpenChange={() => undefined} />)
    expect(screen.queryByTestId('account-sign-in')).toBeNull()
    expect(screen.queryByText('Account settings')).toBeNull()
  })
})
