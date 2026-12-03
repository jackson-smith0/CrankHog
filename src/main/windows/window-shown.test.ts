import { describe, expect, it } from 'vitest'
import { windowShownReporter } from './window-shown'

describe('windowShownReporter', () => {
  it('tells each change once, and the whole state to a page that has just loaded', () => {
    let shown: boolean | null = true
    const sent: boolean[] = []
    const r = windowShownReporter(
      () => shown,
      (s) => sent.push(s),
    )
    // minimized before the page was listening: the page still hears it once it loads
    shown = false
    r.changed()
    r.changed()
    expect(sent).toEqual([false])
    r.loaded()
    expect(sent).toEqual([false, false])
    shown = true
    r.changed()
    r.changed()
    expect(sent).toEqual([false, false, true])
    // a reload while it's in sight hears that too
    r.loaded()
    expect(sent).toEqual([false, false, true, true])
    // and nothing once the window has gone
    shown = null
    r.changed()
    r.loaded()
    expect(sent).toHaveLength(4)
  })
})
