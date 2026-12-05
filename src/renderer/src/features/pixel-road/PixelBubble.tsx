import { forwardRef } from 'react'
import { useBubble } from '../../coach/ride-along/use-bubble'

// The coach's speech bubble on the Pixel Road, drawn like a 16-bit game's: a
// square white box with a notched two-pixel outline and a stepped tail. The
// frame loop moves it over the coach's head every frame (use-pixel-loop), so
// React only renders it when the line changes. It keeps the night colours in
// both themes, like the metric boxes, because it floats over the scene.

const EDGE = 'var(--color-hud-panel)'
const FILL = 'var(--color-hud-ink)'
/** A pixel outline: the four sides drawn by shadows, so the corners stay notched. */
const OUTLINE = `0 -2px 0 0 ${EDGE}, 0 2px 0 0 ${EDGE}, -2px 0 0 0 ${EDGE}, 2px 0 0 0 ${EDGE}`

export const PixelBubble = forwardRef<HTMLDivElement, { personaId: string; coachOn: boolean; muted: boolean }>(function PixelBubble({ personaId, coachOn, muted }, ref) {
  const line = useBubble(personaId, coachOn)
  if (!line) return null
  return (
    <div
      ref={ref}
      key={line.id}
      role="status"
      aria-live="polite"
      className={`pointer-events-none absolute left-0 top-0 max-w-[16rem] px-2.5 py-1.5 font-display text-sm font-semibold leading-snug text-[var(--color-hud-panel)] ${muted ? 'opacity-60' : ''}`}
      // parked off the panel until the loop places it over the coach's head
      style={{ background: FILL, boxShadow: OUTLINE, transform: 'translate(-9999px, 0)' }}
      data-testid="pixel-bubble"
      data-speaking={line.speaking || undefined}
    >
      {line.text}
      {/* the tail: two steps down towards the coach */}
      <span aria-hidden className="absolute left-4 top-full block h-1 w-2" style={{ background: FILL, boxShadow: `-2px 0 0 0 ${EDGE}, 2px 0 0 0 ${EDGE}` }} />
      <span aria-hidden className="absolute left-4 top-[calc(100%+4px)] block h-1 w-1" style={{ background: FILL, boxShadow: `-2px 0 0 0 ${EDGE}, 2px 0 0 0 ${EDGE}, 0 2px 0 0 ${EDGE}` }} />
    </div>
  )
})
