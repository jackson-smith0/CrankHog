// Dev only (photo-lab.html): the 3D view's aerial photos at a place, through the
// same code the ride view uses (photos.ts), so every service can be checked: which
// sent tiles, how deep, and how much of the picture came out solid white or black.
import 'maplibre-gl/dist/maplibre-gl.css'
import { Map as MapLibre, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { MAP_STYLE_BASE, TERRAIN_MAX_ZOOM, TERRAIN_TILES } from '@shared/map-tiles'
import { addPhotoLayers } from './photos'

setWorkerUrl(workerUrl)

export interface Shot {
  id: string
  lon: number
  lat: number
  zoom: number
  pitch: number
  bearing?: number
}

interface TileStats {
  loaded: number
  errored: number
  maxZ: number
}

let map: MapLibre | null = null

/** Until the tiles in view have all come in (or failed), and a frame more; false if `ms` runs out first. */
const settle = async (m: MapLibre, ms: number) => {
  const until = performance.now() + ms
  // a moment for the first tiles to be asked for at all
  await new Promise((r) => setTimeout(r, 1_500))
  while (performance.now() < until) {
    if (m.areTilesLoaded()) {
      await new Promise((r) => setTimeout(r, 400))
      if (m.areTilesLoaded()) return true
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  return false
}

/** What each photo source holds in view (MapLibre's own tile bookkeeping, dev only). */
function tileStats(m: MapLibre): Record<string, TileStats> {
  const managers = (m.style as unknown as { tileManagers?: Record<string, { _inViewTiles: unknown }>; sourceCaches?: Record<string, { _inViewTiles: unknown }> }).tileManagers ?? {}
  const out: Record<string, TileStats> = {}
  for (const [id, mgr] of Object.entries(managers)) {
    if (!id.startsWith('ch-photo-')) continue
    const v = mgr._inViewTiles as Map<string, unknown> | Record<string, unknown>
    const all = v instanceof Map ? [...v.values()] : Object.values((v as { _tiles?: object })._tiles ?? v)
    const st: TileStats = { loaded: 0, errored: 0, maxZ: 0 }
    for (const t of all as { state?: string; tileID?: { overscaledZ: number } }[]) {
      if (!t?.tileID) continue
      if (t.state === 'loaded') {
        st.loaded++
        st.maxZ = Math.max(st.maxZ, t.tileID.overscaledZ)
      } else if (t.state === 'errored') st.errored++
    }
    out[id.slice('ch-photo-'.length)] = st
  }
  return out
}

/** How much of the lower part of the picture (the ground) is solid white or solid black, %. */
function fillShare(canvas: HTMLCanvasElement): { white: number; black: number } {
  const c = document.createElement('canvas')
  c.width = 240
  c.height = 150
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(canvas, 0, 0, c.width, c.height)
  const d = ctx.getImageData(0, 60, c.width, 90).data
  let white = 0
  let black = 0
  const n = d.length / 4
  for (let i = 0; i < d.length; i += 4) {
    const lo = Math.min(d[i]!, d[i + 1]!, d[i + 2]!)
    const hi = Math.max(d[i]!, d[i + 1]!, d[i + 2]!)
    if (lo >= 245) white++
    if (hi <= 10) black++
  }
  return { white: Math.round((white / n) * 1000) / 10, black: Math.round((black / n) * 1000) / 10 }
}

async function shoot(s: Shot) {
  map?.remove()
  const started = performance.now()
  const m = new MapLibre({
    container: 'map',
    style: `${MAP_STYLE_BASE}/liberty`,
    center: [s.lon, s.lat],
    zoom: s.zoom,
    pitch: s.pitch,
    bearing: s.bearing ?? 0,
    maxPitch: 85,
    maxZoom: 22,
    pixelRatio: 1,
    interactive: false,
    attributionControl: false,
    canvasContextAttributes: { preserveDrawingBuffer: true },
  })
  map = m
  await new Promise<void>((resolve) => m.once('style.load', () => resolve()))
  m.addSource('ch-dem-3d', { type: 'raster-dem', tiles: [TERRAIN_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: TERRAIN_MAX_ZOOM })
  m.setTerrain({ source: 'ch-dem-3d', exaggeration: 1 })
  const layers = m.getStyle().layers
  const buildings = layers.find((l) => (l as { 'source-layer'?: string })['source-layer'] === 'building')?.id
  // the photos alone: no labels, roads or buildings on top
  for (const l of layers) if (l.type === 'symbol' || l.type === 'line' || l.type === 'fill-extrusion') m.setLayoutProperty(l.id, 'visibility', 'none')
  addPhotoLayers(m, [s.lon - 0.01, s.lat - 0.01, s.lon + 0.01, s.lat + 0.01], buildings)
  const settled = await settle(m, 30_000)
  m.triggerRepaint()
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const canvas = m.getCanvas()
  return { id: s.id, settled, ms: Math.round(performance.now() - started), sources: tileStats(m), fill: fillShare(canvas), image: canvas.toDataURL('image/jpeg', 0.72) }
}

Object.assign(window, { lab: { shoot } })
