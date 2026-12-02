import { addProtocol, setMaxParallelImageRequests, type Map as MapLibre } from 'maplibre-gl'
import { IMAGERY } from '@shared/map-tiles'
import { clearFill, type FillColour } from './photo-edges'

// Aerial photos from the regional services come through here. Many answer
// outside their own country with a tiny blank tile instead of nothing, which
// would paint over the photo underneath: a tile that small is taken as no tile,
// so the layer below shows through. Some fill the part of a border tile that's
// outside their country with solid white or black; that is cleared (photo-edges.ts).
const BLANK_TILE_BYTES = 2_500
const photoScheme = (fill: readonly FillColour[] = []) => ['ch-photo', ...fill].join('-')
const clearedFill = async (data: ArrayBuffer, fill: readonly FillColour[]): Promise<ArrayBuffer> => {
  const bitmap = await createImageBitmap(new Blob([data]))
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return data
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  // most tiles are all photo: those go through as they came; one that was all fill is no photo at all
  const cleared = clearFill(pixels.data, canvas.width, canvas.height, fill)
  if (cleared === 0) return data
  if (cleared === canvas.width * canvas.height) throw new Error('no photo here (all fill)')
  ctx.putImageData(pixels, 0, 0)
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()
}
let registered = false
/** The ch-photo protocols, one per fill colour (and none), registered once. */
function registerPhotoProtocols(): void {
  if (registered) return
  registered = true
  // a slow regional service (some take 3 s a tile) mustn't hold up the rest: MapLibre allows 16 at once by default
  setMaxParallelImageRequests(32)
  for (const fill of [[], ['white'], ['black'], ['white', 'black']] as FillColour[][]) {
    const scheme = photoScheme(fill)
    addProtocol(scheme, async (params, abort) => {
      const res = await fetch(`https://${params.url.slice(scheme.length + 3)}`, { signal: abort.signal })
      if (!res.ok) throw new Error(`no photo here (${res.status})`)
      const data = await res.arrayBuffer()
      if (data.byteLength < BLANK_TILE_BYTES) throw new Error('no photo here (blank tile)')
      return { data: fill.length ? await clearedFill(data, fill) : data }
    })
  }
}

/** How far past an area a regional photo service still counts as near it, degrees (40-65 km): the 3D view sees that far. */
export const PHOTO_REACH_DEG = 0.6

/** Whether a regional service's area takes in this spot: sharp photos should come, if slowly from some services. */
export const regionalPhotosCover = (lon: number, lat: number): boolean => IMAGERY.some(({ bounds: b }) => !!b && lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3])

/**
 * The aerial photo layers (src/shared/map-tiles.ts) for an area (west, south, east, north, degrees), under `before`:
 * the global mosaic, and the regional services near the area. Each source MapLibre keeps costs it work every
 * frame, near or not, so the rest are left out.
 */
export function addPhotoLayers(map: MapLibre, [w, s, e, n]: [number, number, number, number], before?: string): void {
  registerPhotoProtocols()
  const near = (b: [number, number, number, number]) => b[0] <= e + PHOTO_REACH_DEG && b[2] >= w - PHOTO_REACH_DEG && b[1] <= n + PHOTO_REACH_DEG && b[3] >= s - PHOTO_REACH_DEG
  for (const src of IMAGERY) {
    if (src.bounds && !near(src.bounds)) continue
    const id = `ch-photo-${src.id}`
    // a service that draws each tile on request (WMS, ArcGIS export) takes about as long for 512 px as for 256,
    // so it's asked for 512 px tiles: a quarter of the requests. A 512 px tile at a zoom is as sharp as a 256 px one
    // a zoom deeper, so its zooms shift down one
    const big = src.tiles.includes('{bbox-epsg-3857}')
    const shift = big ? 1 : 0
    const url = big ? src.tiles.replace('WIDTH=256&HEIGHT=256', 'WIDTH=512&HEIGHT=512').replace('size=256,256', 'size=512,512') : src.tiles
    const tiles = src.bounds ? url.replace('https://', `${photoScheme(src.fill)}://`) : url
    map.addSource(id, {
      type: 'raster',
      tiles: [tiles],
      tileSize: big ? 512 : 256,
      maxzoom: src.maxzoom - shift,
      ...(src.minzoom ? { minzoom: src.minzoom - shift } : {}),
      ...(src.scheme ? { scheme: src.scheme } : {}),
      attribution: src.attribution,
      ...(src.bounds ? { bounds: src.bounds } : {}),
    })
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear', 'raster-contrast': 0.06 } }, before)
  }
}
