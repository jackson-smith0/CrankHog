// Whether anyone can see the window, as main says (minimized or hidden is no): the page can't tell for itself, since
// with background throttling off it always counts as visible. Listened to from the moment the app starts, before
// anything is drawn, so a window minimized early still counts (main also says how things stand once the page loads).
import { bridge } from '../platform/bridge'

let shown = true

/** Starts listening; call once, as soon as the bridge is there. Returns the way to stop (for tests). */
export function startWindowShown(): () => void {
  shown = true
  return bridge().on('window.shown', (w) => {
    shown = w.shown
  })
}

export const windowShown = (): boolean => shown
