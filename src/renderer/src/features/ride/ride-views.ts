// The ride screen's big panel: the coach's road (the ride-along), the Pixel
// Road, and on a journey the map, flat or in 3D. One shows at a time, switched
// by tabs, and the choice is kept in settings. Pure, so it is tested without a DOM.
import type { AppSettings } from '@shared/settings'

/** The Pixel Road is stored as its own flag (journeys.pixel), so it is added to the stored views here. */
export type PanelView = AppSettings['journeys']['view'] | 'pixel'

/** The tab the rider chose, from the stored settings. */
export function chosenView(j: Pick<AppSettings['journeys'], 'view' | 'pixel'>): PanelView {
  return j.pixel ? 'pixel' : j.view
}
type RealMap = AppSettings['journeys']['realMap']

/** Whether a course gets the real map: imported routes ("route:<id>") are the rider's own and stay offline unless they say so. */
export function realMapAllowed(setting: RealMap, courseId: string): boolean {
  if (setting === 'off') return false
  return setting === 'all' || !courseId.startsWith('route:')
}

/** The views this ride can show, in tab order. */
export function panelViews(o: { rideAlong: boolean; journey: boolean; tiles: boolean }): PanelView[] {
  const views: PanelView[] = []
  // the Pixel Road is the ride-along drawn in pixels, so the same switch in Settings offers it
  if (o.rideAlong) views.push('road', 'pixel')
  if (o.journey) views.push('map')
  if (o.journey && o.tiles) views.push('3d')
  return views
}

/** What goes in the chosen view's place when the ride can't show it: the nearest thing to it. */
const STAND_INS: Record<PanelView, PanelView[]> = {
  road: ['3d', 'map'],
  map: ['3d', 'road'],
  '3d': ['map', 'road'],
  pixel: ['road', '3d', 'map'],
}

/** The view to show: the rider's choice when this ride has it, otherwise its nearest stand-in, or null for none at all. */
export function shownView(chosen: PanelView, views: readonly PanelView[]): PanelView | null {
  if (views.includes(chosen)) return chosen
  return STAND_INS[chosen].find((v) => views.includes(v)) ?? null
}

export const VIEW_LABELS: Record<PanelView, { label: string; hint: string }> = {
  road: { label: 'Ride-along', hint: 'You and your coach on the road' },
  map: { label: 'Map', hint: 'The journey on a map' },
  '3d': { label: '3D', hint: 'The journey in 3D, hills and all' },
  pixel: { label: 'Pixel road', hint: 'You, your coach and Sir Loin in a 16-bit world' },
}
