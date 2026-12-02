// The map's folded credits, the (i) in the corner. MapLibre opens them by
// itself when it first has credits to show (photo sources often arrive after
// the style) and when the map's box changes size, so on its own the bubble
// would be open over the picture at the start of every ride. Here it stays
// closed until the rider presses the (i).

/** How long after a press on the (i) an opening counts as the rider's own, ms. */
const PRESS_MS = 1_000

/** Keeps the credits bubble of the map in `root` closed unless the rider opened it. Returns the undo. */
export function keepCreditsFolded(root: HTMLElement): () => void {
  const credits = root.querySelector('.maplibregl-ctrl-attrib')
  if (!credits) return () => {}
  let pressedAt = -Infinity
  // capture: noted before MapLibre's own click handler opens it
  const press = (e: Event) => {
    if (e.target instanceof Element && e.target.closest('.maplibregl-ctrl-attrib-button')) pressedAt = performance.now()
  }
  const fold = () => {
    if (!credits.classList.contains('maplibregl-compact-show') || performance.now() - pressedAt < PRESS_MS) return
    // MapLibre's own closed state: the class off, the <details> marked open
    credits.classList.remove('maplibregl-compact-show')
    credits.setAttribute('open', '')
  }
  credits.addEventListener('click', press, true)
  const watch = new MutationObserver(fold)
  watch.observe(credits, { attributes: true, attributeFilter: ['class'] })
  fold()
  return () => {
    watch.disconnect()
    credits.removeEventListener('click', press, true)
  }
}
