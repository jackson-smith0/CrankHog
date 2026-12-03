import { useEffect } from 'react'
import { getRuntime } from '../runtime/composition'

const typing = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable)

/**
 * Whether a key press is for a page's own one-key shortcut (F for the whole window): not typed into a field or a
 * select, not held down (a repeat would open and close at once), no modifier, and not pressed in a dialog.
 */
export function isShortcut(e: KeyboardEvent): boolean {
  if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return false
  return !(e.target instanceof Element && e.target.closest('[role="dialog"]'))
}

/** App-wide ride shortcuts: Space pause, L lap, C mute coach. Page-specific keys live on their pages. */
export function useGlobalHotkeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // a held key repeats: one press is one pause, lap or mute
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const rides = getRuntime().rides
      if (e.code === 'Space' && rides.active) {
        rides.command({ type: 'togglePause' })
        e.preventDefault()
      } else if ((e.key === 'l' || e.key === 'L') && rides.active) {
        rides.command({ type: 'lap' })
        e.preventDefault()
      } else if (e.key === 'c' || e.key === 'C') {
        rides.command({ type: 'muteCoach' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
