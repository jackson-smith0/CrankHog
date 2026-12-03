import type { Map as MapLibre } from 'maplibre-gl'

type RemovableMap = Pick<MapLibre, 'getLayersOrder' | 'getLayer' | 'removeLayer' | 'remove'>

/**
 * Removes a map and what was drawn into it. MapLibre's `remove()` never calls a custom layer's `onRemove`: the 3D
 * riders' layer, still on the map when a ride ends (or the map is made again for 2D or 3D, or the theme), would keep
 * its three.js renderer and scene, and through three's shared textures the whole map, its tiles and its canvas, for
 * as long as the page lives. So custom layers come off first, which calls their `onRemove`.
 */
export function removeMap(map: RemovableMap): void {
  try {
    for (const id of map.getLayersOrder()) if (map.getLayer(id)?.type === 'custom') map.removeLayer(id)
  } finally {
    map.remove()
  }
}
