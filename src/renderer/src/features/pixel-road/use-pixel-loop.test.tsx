import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pixelLayout } from '@core/pixel-road'
import type { CrankHogBridge, EventMap } from '@shared/ipc/contract'
import { startWindowShown } from '../../stores/window-shown'
import { pixelCacheSizes, releasePixelCaches, usePixelLoop } from './use-pixel-loop'

/** A bridge that only carries main's window.shown event, sent by the test. */
function fakeBridge() {
  const heard = new Set<(p: EventMap['window.shown']) => void>()
  window.crankhog = {
    platform: 'electron',
    on: (_event: string, l: (p: EventMap['window.shown']) => void) => {
      heard.add(l)
      return () => heard.delete(l)
    },
  } as unknown as CrankHogBridge
  return (shown: boolean) => heard.forEach((l) => l({ shown }))
}

/** A canvas whose 2D context only counts the frames put on it. */
function fakeCanvas() {
  const putImageData = vi.fn()
  const el = document.createElement('canvas')
  el.getContext = (() => ({ putImageData })) as unknown as HTMLCanvasElement['getContext']
  return { ref: { current: el }, frames: () => putImageData.mock.calls.length }
}

let stopShown = () => {}
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  if (typeof ImageData === 'undefined')
    vi.stubGlobal(
      'ImageData',
      class {
        data: Uint8ClampedArray
        constructor(
          readonly width: number,
          readonly height: number,
        ) {
          this.data = new Uint8ClampedArray(width * height * 4)
        }
      },
    )
  releasePixelCaches()
})
afterEach(() => {
  cleanup()
  stopShown()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const options = { ftpW: 250, coachHue: 160, reduced: false, onPlace: () => {} }

describe('the Pixel Road loop', () => {
  it('draws at up to 30 fps, and lets its sprites and skies go when the view closes', () => {
    const canvas = fakeCanvas()
    const { unmount } = renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    vi.advanceTimersByTime(1000)
    expect(canvas.frames()).toBeGreaterThanOrEqual(15)
    expect(canvas.frames()).toBeLessThanOrEqual(31)
    expect(pixelCacheSizes().sprites).toBeGreaterThan(0)
    expect(pixelCacheSizes().skies).toBeGreaterThan(0)

    unmount()
    expect(pixelCacheSizes()).toEqual({ sprites: 0, skies: 0 })
    const after = canvas.frames()
    vi.advanceTimersByTime(1000)
    expect(canvas.frames()).toBe(after)
  })

  it('draws nothing while main says nobody can see the window, and picks up again when they can', () => {
    const send = fakeBridge()
    stopShown = startWindowShown()
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), options))
    vi.advanceTimersByTime(500)
    expect(canvas.frames()).toBeGreaterThan(0)

    send(false)
    const hidden = canvas.frames()
    vi.advanceTimersByTime(2000)
    expect(canvas.frames()).toBe(hidden)

    send(true)
    vi.advanceTimersByTime(500)
    expect(canvas.frames()).toBeGreaterThan(hidden)
  })

  it('under Reduce Motion, draws a still once a second, and none while the window is hidden', () => {
    const send = fakeBridge()
    stopShown = startWindowShown()
    const canvas = fakeCanvas()
    renderHook(() => usePixelLoop(canvas.ref, pixelLayout(600, 1), { ...options, reduced: true }))
    vi.advanceTimersByTime(3000)
    expect(canvas.frames()).toBeGreaterThanOrEqual(3)
    expect(canvas.frames()).toBeLessThanOrEqual(4)
    send(false)
    const hidden = canvas.frames()
    vi.advanceTimersByTime(3000)
    expect(canvas.frames()).toBe(hidden)
  })
})
