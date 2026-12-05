import { SKIN, type PantsLook } from '@core/wardrobe'
import { legLayers, type LegLayers } from '../cyclist-geometry'
import { EDGE, EDGE_W } from './Edged'

// One kitted leg, drawn in layers: an edge, bare skin, the pants, the sock,
// greaves, the shoe. Each path is tagged with its layer so the cyclist's
// animation can rewrite them all from the crank angle every frame.

export type LegSide = 'near' | 'far'

const LEG_W = 6.2

interface Layer {
  layer: keyof LegLayers
  colour: string
  width: number
  dash?: string
}

function layersFor(p: PantsLook): Layer[] {
  const out: Layer[] = [
    { layer: 'leg', colour: EDGE, width: LEG_W + EDGE_W },
    { layer: 'leg', colour: SKIN, width: LEG_W },
    { layer: 'pants', colour: p.base, width: LEG_W + 0.6 },
  ]
  if (p.pattern === 'panel') out.push({ layer: 'pants', colour: p.trim, width: 2 })
  out.push({ layer: 'sock', colour: p.socks, width: LEG_W - 0.4 })
  if (p.pattern === 'knickers') out.push({ layer: 'sock', colour: p.trim, width: 1.4, dash: '1.6 2.2' })
  if (p.pattern === 'greaves') out.push({ layer: 'greave', colour: EDGE, width: LEG_W + 1.6 + EDGE_W }, { layer: 'greave', colour: p.trim, width: LEG_W + 1.6 })
  out.push({ layer: 'shoe', colour: EDGE, width: 4.2 + EDGE_W }, { layer: 'shoe', colour: p.pattern === 'greaves' ? p.socks : '#f1f1ee', width: 4.2 })
  return out
}

export function KitLeg({ side, pants, crank }: { side: LegSide; pants: PantsLook; crank: number }) {
  const d = legLayers(crank, pants.pattern)
  return (
    <g data-leg={side} data-pattern={pants.pattern} style={side === 'far' ? { filter: 'brightness(0.7)' } : undefined}>
      {layersFor(pants).map((l, i) => (
        <path key={i} data-layer={l.layer} d={d[l.layer]} stroke={l.colour} strokeWidth={l.width} strokeDasharray={l.dash} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </g>
  )
}
