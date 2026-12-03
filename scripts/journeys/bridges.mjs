// Where a journey's road is a bridge, from OpenStreetMap (Overpass API, © OpenStreetMap contributors, ODbL).
//
// The shipped elevation is SRTM, which has no bridges: under the Golden Gate it reads the sea, so the
// journey dropped to 0 m for a kilometre and climbed 60 m off the far end. Each bridge the road takes
// over something (the ground drops away under it) is found here, its heights are laid straight from one
// end to the other (what the deck does), and its stretch is kept in the journey file as `bridges`, so
// the 3D view can build it over the water or valley instead of pressing the ground up to the deck.
//
//   node scripts/journeys/bridges.mjs               every shipped journey file that hasn't its bridges yet
//   node scripts/journeys/bridges.mjs stelvio       just one (by id)
//   node scripts/journeys/bridges.mjs --describe    names and structures again, for the files that have them
//
// build.mjs runs the same thing on a fresh build. Responses are cached under scripts/journeys/.cache.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CACHE = join(HERE, '.cache')
// JOURNEYS_DATA: a copy of the data folder to work on instead (a running dev server reloads its page at every file written)
const OUT = process.env.JOURNEYS_DATA ?? join(HERE, '../../src/renderer/src/journeys/data')
const UA = 'CrankHog-journey-builder/1.0 (+https://github.com/raytfitzgerald/CrankHog)'
const OVERPASS = 'https://overpass-api.de/api/interpreter'

/** How the road is sampled to match it against the bridges, m. */
const STEP_M = 5
/** A sample this close to a bridge's centre line, m, running the same way, is on it. */
const NEAR_M = 10
/** And "the same way" is within this, degrees (a road passing under a bridge crosses it). */
const ALIGN_DEG = 35
/** Breaks shorter than this in a run of samples on a bridge are joined over, m (a node off the line, an expansion joint). */
const GAP_M = 25
/** Shorter than this, it's a culvert as far as anyone riding can tell, m. */
const MIN_M = 20
/**
 * The road is asked about in pieces this long, m: one query each, listing the boxes the road passes through
 * (Overpass answers a query with a road-shaped `around` slowly, and a busy server makes every query wait
 * the best part of a minute, so fewer is better).
 */
const CHUNK_M = 150_000
/** The boxes, degrees a side (about a kilometre). */
const CELL_DEG = 0.01
/** A box next door is asked about too where the road comes this close to its edge, m. */
const CELL_PAD_M = 30

const R = 6371008.8
const rad = (d) => (d * Math.PI) / 180
const M_PER_DEG = 111_319.49

function haversine(a, b) {
  const dLat = rad(b[0] - a[0])
  const dLon = rad(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function decodePolyline(s) {
  const out = []
  let i = 0
  let lat = 0
  let lon = 0
  while (i < s.length) {
    for (const which of [0, 1]) {
      let shift = 0
      let result = 0
      let b
      do {
        b = s.charCodeAt(i++) - 63
        result |= (b & 0x1f) << shift
        shift += 5
      } while (b >= 0x20)
      const v = result & 1 ? ~(result >> 1) : result >> 1
      if (which === 0) lat += v
      else lon += v
    }
    out.push([lat / 1e5, lon / 1e5])
  }
  return out
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let lastCall = 0

/** An Overpass query, cached on disk, spaced out and retried as its usage policy asks. */
async function overpass(query) {
  mkdirSync(CACHE, { recursive: true })
  const file = join(CACHE, `${createHash('sha1').update(query).digest('hex')}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  for (let attempt = 1; ; attempt++) {
    const wait = lastCall + 3000 - Date.now()
    if (wait > 0) await sleep(wait)
    lastCall = Date.now()
    try {
      const res = await fetch(OVERPASS, {
        method: 'POST',
        headers: { 'user-agent': UA, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
      })
      const text = await res.text()
      if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 200)}`)
      const json = JSON.parse(text)
      if (json.remark && /runtime error|timed out/i.test(json.remark)) throw new Error(json.remark)
      writeFileSync(file, text)
      return json
    } catch (e) {
      if (attempt >= 5) throw new Error(`overpass: ${e.message}`, { cause: e })
      await sleep(15_000 * attempt)
    }
  }
}

/**
 * The road as the app measures it (src/core/journeys/course.ts: haversine, vertices under half a metre
 * apart don't count), sampled every STEP_M: where, how far along, and which way it's heading.
 */
function walk(pts) {
  const out = []
  let dist = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const seg = haversine(a, b)
    if (seg < 0.5) continue
    const brg = Math.atan2((b[1] - a[1]) * Math.cos(rad(a[0])), b[0] - a[0])
    for (let d = out.length ? Math.ceil(dist / STEP_M) * STEP_M - dist : 0; d < seg; d += STEP_M) {
      const f = d / seg
      out.push({ lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, m: dist + d, brg })
    }
    dist += seg
  }
  return { samples: out, lengthM: dist }
}

/** The angle between two headings as lines (no direction), radians, 0..π/2. */
function lineAngle(a, b) {
  const d = Math.abs(a - b) % Math.PI
  return Math.min(d, Math.PI - d)
}

/**
 * The bridges along a road (`pts`, [lat, lon] in order, as the journey file's line decodes), each the
 * stretch of the road on it in metres from the start, with the bridge's name and structure where
 * OpenStreetMap has them: [{ m: [from, to], name?, structure? }].
 */
export async function findBridges(pts) {
  const { samples, lengthM } = walk(pts)
  const on = new Array(samples.length).fill(null)
  for (let from = 0; from < lengthM; from += CHUNK_M) {
    const to = Math.min(lengthM, from + CHUNK_M)
    const chunk = samples.filter((s) => s.m >= from - 50 && s.m <= to + 50)
    if (chunk.length < 2) continue
    const lat0 = chunk[0].lat
    const lon0 = chunk[0].lon
    const mx = M_PER_DEG * Math.cos(rad(lat0))
    const xy = (lat, lon) => [(lon - lon0) * mx, (lat - lat0) * M_PER_DEG]
    // the boxes the road passes through, joined along each row
    const cells = new Map()
    const padLat = CELL_PAD_M / M_PER_DEG
    for (const s of chunk) {
      const padLon = padLat / Math.cos(rad(s.lat))
      for (const lat of [s.lat - padLat, s.lat + padLat])
        for (const lon of [s.lon - padLon, s.lon + padLon]) {
          const row = Math.floor(lat / CELL_DEG)
          if (!cells.has(row)) cells.set(row, new Set())
          cells.get(row).add(Math.floor(lon / CELL_DEG))
        }
    }
    const boxes = []
    for (const [row, cols] of [...cells].sort((a, b) => a[0] - b[0])) {
      const sorted = [...cols].sort((a, b) => a - b)
      for (let k = 0; k < sorted.length; ) {
        let end = k
        while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++
        const f = (v) => (v * CELL_DEG).toFixed(2)
        boxes.push(`${f(row)},${f(sorted[k])},${f(row + 1)},${f(sorted[end] + 1)}`)
        k = end + 1
      }
    }
    const json = await overpass(`[out:json][timeout:900];(${boxes.map((b) => `way[highway][bridge][bridge!~"^(no|abandoned|disused)$"](${b});`).join('')});out tags geom;`)
    // every bridge's centre line in pieces, on a 50 m grid
    const segs = []
    const grid = new Map()
    const key = (x, y) => `${Math.floor(x / 50)},${Math.floor(y / 50)}`
    for (const way of json.elements ?? []) {
      const g = way.geometry ?? []
      for (let k = 1; k < g.length; k++) {
        const [ax, ay] = xy(g[k - 1].lat, g[k - 1].lon)
        const [bx, by] = xy(g[k].lat, g[k].lon)
        const seg = { ax, ay, bx, by, brg: Math.atan2(bx - ax, by - ay), way }
        const n = segs.push(seg) - 1
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 25))
        for (let s = 0; s <= steps; s++) {
          const x = ax + ((bx - ax) * s) / steps
          const y = ay + ((by - ay) * s) / steps
          for (const dx of [-1, 0, 1])
            for (const dy of [-1, 0, 1]) {
              const c = key(x + dx * 50, y + dy * 50)
              if (!grid.has(c)) grid.set(c, new Set())
              grid.get(c).add(n)
            }
        }
      }
    }
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]
      if (s.m < from || s.m >= to) continue
      const [px, py] = xy(s.lat, s.lon)
      let best = NEAR_M
      for (const n of grid.get(key(px, py)) ?? []) {
        const g = segs[n]
        if (lineAngle(g.brg, s.brg) > rad(ALIGN_DEG)) continue
        const dx = g.bx - g.ax
        const dy = g.by - g.ay
        const len2 = dx * dx + dy * dy || 1e-9
        const t = Math.max(0, Math.min(1, ((px - g.ax) * dx + (py - g.ay) * dy) / len2))
        const d = Math.hypot(px - (g.ax + t * dx), py - (g.ay + t * dy))
        if (d <= best) {
          best = d
          on[i] = g.way
        }
      }
    }
  }
  // runs of samples on a bridge, small breaks joined over
  const out = []
  let run = null
  const close = () => {
    if (!run) return
    const fromM = Math.max(0, run.first - STEP_M / 2)
    const toM = Math.min(lengthM, run.last + STEP_M / 2)
    if (toM - fromM >= MIN_M) {
      // named after the way most of it is on
      const counts = new Map()
      for (const w of run.ways) counts.set(w, (counts.get(w) ?? 0) + 1)
      const way = [...counts].sort((a, b) => b[1] - a[1])[0][0]
      const t = way.tags ?? {}
      const name = t['bridge:name'] ?? t.name
      const structure = t['bridge:structure'] ?? (t.bridge && t.bridge !== 'yes' ? t.bridge : undefined)
      out.push({ m: [Math.round(fromM), Math.round(toM)], ...(name ? { name } : {}), ...(structure ? { structure } : {}) })
    }
    run = null
  }
  for (let i = 0; i < samples.length; i++) {
    const way = on[i]
    if (!way) continue
    const m = samples[i].m
    if (run && m - run.last > GAP_M) close()
    if (!run) run = { first: m, last: m, ways: [] }
    run.last = m
    run.ways.push(way)
  }
  close()
  return out
}

/**
 * Structures OpenStreetMap doesn't have (yet) for bridges the journeys cross, by name. Bixby Creek Bridge is one of the
 * best-known concrete arches anywhere; its road and its outline say only bridge=yes.
 */
const STRUCTURES = { 'Bixby Creek Bridge': 'arch' }

const samePoint = (a, b) => Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7

/** A multipolygon's outer ways, joined end to end into rings. */
function joinRings(pieces) {
  const left = pieces.map((p) => p.slice())
  const rings = []
  while (left.length) {
    let ring = left.shift()
    for (let grew = true; grew && !samePoint(ring[0], ring.at(-1)); ) {
      grew = false
      for (let i = 0; i < left.length; i++) {
        const p = left[i]
        if (samePoint(ring.at(-1), p[0])) ring = ring.concat(p.slice(1))
        else if (samePoint(ring.at(-1), p.at(-1))) ring = ring.concat(p.slice(0, -1).reverse())
        else continue
        left.splice(i, 1)
        grew = true
        break
      }
    }
    rings.push(ring)
  }
  return rings
}

/** Whether a point is inside a ring of {lat, lon} (ray casting). */
function inside(lat, lon, ring) {
  let yes = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]
    const b = ring[j]
    if (a.lat > lat !== b.lat > lat && lon < ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) + a.lon) yes = !yes
  }
  return yes
}

/**
 * Each bridge named and described from its own outline on the map (man_made=bridge), where it has one: OpenStreetMap
 * keeps a bridge's name and structure there as often as on its roads (the Sydney Harbour Bridge's roads say only
 * bridge=yes; its outline says arch).
 */
export async function describeBridges(pts, bridges) {
  if (!bridges.length) return bridges
  const { samples } = walk(pts)
  const along = bridges.map(({ m: [a, b] }) => samples.filter((s) => s.m >= a && s.m <= b))
  const boxes = along.map((on) => {
    const lats = on.map((s) => s.lat)
    const lons = on.map((s) => s.lon)
    const pad = 0.0005
    return `${(Math.min(...lats) - pad).toFixed(5)},${(Math.min(...lons) - pad).toFixed(5)},${(Math.max(...lats) + pad).toFixed(5)},${(Math.max(...lons) + pad).toFixed(5)}`
  })
  const json = await overpass(`[out:json][timeout:300];(${boxes.map((b) => `way[man_made=bridge](${b});relation[man_made=bridge](${b});`).join('')});out geom;`)
  // each outline's rings: a way's own, or a relation's outer members joined end to end
  const outlines = (json.elements ?? []).flatMap((e) => {
    const rings = e.type === 'way' ? [e.geometry ?? []] : joinRings((e.members ?? []).filter((m) => m.role === 'outer' && m.geometry?.length > 1).map((m) => m.geometry))
    return rings.filter((r) => r.length > 3).map((ring) => ({ ring, tags: e.tags ?? {} }))
  })
  const known = (b) => (b.name && !b.structure && STRUCTURES[b.name] ? { ...b, structure: STRUCTURES[b.name] } : b)
  return bridges.map((bridge, k) => known(describeOne(bridge, along[k])))
  function describeOne(bridge, on) {
    if (!on.length) return bridge
    // the outline the most of it is in
    let best = null
    let most = 0
    for (const o of outlines) {
      const n = on.filter((s) => inside(s.lat, s.lon, o.ring)).length
      if (n > most) {
        most = n
        best = o
      }
    }
    // a fifth will do: an outline often covers only the main span of a road that's on viaducts either side (Sydney's)
    if (!best || most < on.length * 0.2) return bridge
    const name = best.tags.name ?? bridge.name
    const structure = best.tags['bridge:structure'] ?? bridge.structure
    return { m: bridge.m, ...(name ? { name } : {}), ...(structure ? { structure } : {}) }
  }
}

/** Elevation at `m` from evenly spaced samples, linearly interpolated (as course.ts reads them). */
function eleAt(ele, stepM, m) {
  if (ele.length === 0) return 0
  const x = Math.max(0, m / stepM)
  const i = Math.min(ele.length - 1, Math.floor(x))
  const j = Math.min(ele.length - 1, i + 1)
  return ele[i] + (ele[j] - ele[i]) * (x - i)
}

/** How far past a bridge's end its height is looked for, m: SRTM's 30 m cells smear a valley or a river a little past the abutment. */
const END_REACH_M = 40
/**
 * A bridge is kept only where the ground drops at least this far under its deck, m. Lower, it's a
 * bridge over a stream that riding over feels like the road either side; and a road running under
 * an elevated one the same way (Tokyo's expressways) can't be told from one on it any other way.
 */
const MIN_DROP_M = 4

/**
 * The bridges worth building, and the elevation samples with each laid straight from one end to the
 * other. An end's height is the higher of the ground there and just beyond it (the approach); a bridge
 * the road starts or ends on is level at its other end's height.
 */
export function layBridges(ele, stepM, bridges, lengthM) {
  const out = ele.slice()
  const kept = []
  for (const bridge of bridges) {
    const [a, b] = bridge.m
    const atA = a <= 0 ? null : Math.max(eleAt(ele, stepM, a), eleAt(ele, stepM, Math.max(0, a - END_REACH_M)))
    const atB = b >= lengthM ? null : Math.max(eleAt(ele, stepM, b), eleAt(ele, stepM, Math.min(lengthM, b + END_REACH_M)))
    const from = atA ?? atB
    const to = atB ?? atA
    if (from === null || to === null) continue
    const deck = (m) => from + (to - from) * (b > a ? (m - a) / (b - a) : 0)
    let drop = 0
    for (let i = Math.ceil(a / stepM); i * stepM <= b && i < ele.length; i++) drop = Math.max(drop, deck(i * stepM) - ele[i])
    if (drop < MIN_DROP_M) continue
    for (let i = Math.ceil(a / stepM); i * stepM <= b && i < out.length; i++) out[i] = Math.round(deck(i * stepM))
    kept.push(bridge)
  }
  return { ele: out, bridges: kept }
}

/**
 * Climbing, on a lightly smoothed profile and ignoring wiggles under 5 m: on steep hillsides the 30 m
 * SRTM grid samples the slope beside the road, not the road.
 */
export function gainOf(ele, stepM) {
  const win = Math.max(1, Math.round(250 / stepM))
  const smooth = ele.map((_, i) => {
    const a = Math.max(0, i - win)
    const b = Math.min(ele.length - 1, i + win)
    let sum = 0
    for (let k = a; k <= b; k++) sum += ele[k]
    return sum / (b - a + 1)
  })
  let gain = 0
  let low = smooth[0]
  let high = smooth[0]
  for (const e of smooth) {
    if (e > high) high = e
    if (high - e > 5) {
      gain += high - low
      low = high = e
    }
    if (e < low) low = high = e
  }
  return gain + high - low
}

/**
 * The shipped files, given their bridges, without re-routing (a new route could differ). A file that
 * already has them is skipped: its heights were laid straight then, and SRTM's are needed to tell
 * which bridges stand over anything (build.mjs starts from SRTM again).
 */
async function main() {
  const describe = process.argv.includes('--describe')
  const only = process.argv.slice(2).find((a) => !a.startsWith('--'))
  const indexFile = join(OUT, 'index.json')
  const index = JSON.parse(readFileSync(indexFile, 'utf8'))
  for (const entry of index) {
    if (only && entry.id !== only) continue
    const file = join(OUT, `${entry.id}.json`)
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (data.bridges) {
      entry.gainM = data.gainM
      // --describe: their names and structures from the bridges' own outlines, nothing else changed
      if (describe && data.bridges.length) {
        try {
          data.bridges = await describeBridges(decodePolyline(data.line), data.bridges)
        } catch (e) {
          console.error(`${entry.id}: FAILED to describe (${e.message})`)
          process.exitCode = 1
          continue
        }
        writeFileSync(file, JSON.stringify(data))
        console.log(`${entry.id}: ${data.bridges.map((b) => `${b.name ?? 'unnamed'}${b.structure ? ` [${b.structure}]` : ''}`).join(', ')}`)
      } else console.log(`${entry.id}: already has its bridges`)
      continue
    }
    if (describe) continue
    const pts = decodePolyline(data.line)
    const { lengthM } = walk(pts)
    let found
    try {
      found = await findBridges(pts)
    } catch (e) {
      console.error(`${entry.id}: FAILED, left as it was (${e.message})`)
      process.exitCode = 1
      continue
    }
    const laid = layBridges(data.ele.m, data.ele.stepM, found, lengthM)
    const { ele } = laid
    const bridges = await describeBridges(pts, laid.bridges)
    const gainM = Math.round(gainOf(ele, data.ele.stepM))
    const { milestones, ...rest } = data
    writeFileSync(file, JSON.stringify({ ...rest, gainM, ele: { ...data.ele, m: ele }, bridges, milestones }))
    entry.gainM = gainM
    const named = bridges.map((b) => `${b.name ?? 'unnamed'} (${b.m[1] - b.m[0]} m)`)
    console.log(`${entry.id}: ${bridges.length} bridges, gain ${data.gainM} → ${gainM} m${named.length ? `; ${named.slice(0, 8).join(', ')}${named.length > 8 ? ', …' : ''}` : ''}`)
  }
  writeFileSync(indexFile, JSON.stringify(index, null, 1))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main()
