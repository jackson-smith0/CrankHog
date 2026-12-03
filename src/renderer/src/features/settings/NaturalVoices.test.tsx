import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CrankHogBridge, NaturalVoicesStatus } from '@shared/ipc/contract'
import { naturalVoicesStore } from '../../audio/natural-voices'
import { VoiceEngineField } from './NaturalVoices'

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))

let calls: { channel: string; req: unknown }[]
beforeEach(() => {
  calls = []
  window.crankhog = {
    platform: 'electron',
    invoke: (channel: string, req: unknown) => {
      calls.push({ channel, req })
      return Promise.resolve(channel === 'voices.warm' ? { ok: true } : ({ state: 'absent', totalBytes: 179_179_843 } satisfies NaturalVoicesStatus))
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as CrankHogBridge
})
afterEach(cleanup)

const show = (status: NaturalVoicesStatus) => {
  naturalVoicesStore.setState(status, true)
  render(<VoiceEngineField engine="natural" status={status} onEngine={() => undefined} />)
}
const channels = () => calls.map((c) => c.channel)

describe('the natural voices in Settings', () => {
  it('offers to resume a stopped download, or to delete what it left', async () => {
    show({ state: 'absent', totalBytes: 179_179_843, receivedBytes: 120_000_000 })
    expect(screen.getByTestId('voices-download').textContent).toBe('Resume download (120 of 179 MB)')
    fireEvent.click(screen.getByTestId('voices-remove'))
    await flush()
    expect(channels()).toEqual(['voices.remove'])
  })

  it('offers only the download when nothing is here yet', () => {
    show({ state: 'absent', totalBytes: 179_179_843 })
    expect(screen.getByTestId('voices-download').textContent).toBe('Download natural voices (179 MB)')
    expect(screen.queryByTestId('voices-remove')).toBeNull()
  })

  it('stops a download without deleting it', async () => {
    show({ state: 'downloading', receivedBytes: 50_000_000, totalBytes: 179_179_843 })
    fireEvent.click(screen.getByTestId('voices-stop'))
    await flush()
    expect(channels()).toEqual(['voices.stop'])
  })

  it('says when the voices failed to load, and tries again on request', async () => {
    show({ state: 'error', error: "phonemizer-1.2.1.cjs doesn't match its checksum.", totalBytes: 179_179_843 })
    expect(screen.getByTestId('voices-error').textContent).toContain("The natural voices didn't load, so the coach is using a Mac voice.")
    expect(screen.getByTestId('voices-error').textContent).toContain('checksum')
    fireEvent.click(screen.getByTestId('voices-retry'))
    await flush()
    expect(calls).toEqual([{ channel: 'voices.warm', req: { retry: true } }])
  })
})
