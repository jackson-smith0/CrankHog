import { afterEach, describe, expect, it } from 'vitest'
import type { CrankHogBridge, EventMap } from '@shared/ipc/contract'
import { startWindowShown } from '../../stores/window-shown'
import { currentPace, frameDue, framePace } from './frame-pace'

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

let stop = () => {}
afterEach(() => stop())

describe('framePace', () => {
  it('rests while nobody can see the window, and slows while another app is in use', () => {
    expect(framePace({ shown: true, hidden: false, focused: true })).toBe('full')
    expect(framePace({ shown: true, hidden: false, focused: false })).toBe('reduced')
    expect(framePace({ shown: false, hidden: false, focused: false })).toBe('paused')
    expect(framePace({ shown: true, hidden: true, focused: true })).toBe('paused')
  })

  it('draws every frame, every other frame, or none', () => {
    const drawn = (pace: Parameters<typeof frameDue>[0]) => {
      let last = -Infinity
      let n = 0
      // a second of frames at 60 Hz
      for (let k = 0; k < 60; k++) {
        const t = (k * 1000) / 60
        if (!frameDue(pace, t, last)) continue
        last = t
        n++
      }
      return n
    }
    expect(drawn('full')).toBe(60)
    expect(drawn('reduced')).toBe(30)
    expect(drawn('paused')).toBe(0)
  })

  it('hears a window minimized from the start, before the 3D view drew anything', () => {
    const main = fakeBridge()
    stop = startWindowShown()
    // main tells the page how things stand once it loads: already minimized
    main(false)
    expect(currentPace()).toBe('paused')
    main(true)
    expect(currentPace()).not.toBe('paused')
  })
})
