/**
 * Tells the page whether anyone can see its window. The page can't tell for itself: with background throttling off it
 * always counts as visible. Each change is told once (minimizing hides the window too), and a page that's just
 * loaded (or reloaded after a crash) is told how things stand, so a window minimized before the page was listening
 * still counts. `state` is null once the window has gone.
 */
export function windowShownReporter(state: () => boolean | null, send: (shown: boolean) => void): { changed(): void; loaded(): void } {
  let told: boolean | null = null
  const tell = (always: boolean) => {
    const now = state()
    if (now === null || (!always && now === told)) return
    told = now
    send(now)
  }
  return { changed: () => tell(false), loaded: () => tell(true) }
}
