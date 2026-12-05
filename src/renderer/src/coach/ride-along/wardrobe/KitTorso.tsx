import { useId, type ReactNode } from 'react'
import { GLOVES, SKIN, type JerseyLook } from '@core/wardrobe'
import { ELBOW, HAND, HIP, SHOULDER, lerp, pt } from '../cyclist-geometry'
import { EDGE, EDGE_W, Edged } from './Edged'

// The jersey: the torso as a capsule from hip to shoulder, the pattern drawn
// in the torso's own frame (x up the spine from the hip, y across it; +y is
// the chest) and clipped to it; the sleeve to the elbow, then a bare forearm.
// Patterns are bold: at 104 px tall, anything finer is mush.

const W = 13
const HALF = W / 2
const LEN = Math.hypot(SHOULDER.x - HIP.x, SHOULDER.y - HIP.y)
const ANGLE = (Math.atan2(SHOULDER.y - HIP.y, SHOULDER.x - HIP.x) * 180) / Math.PI

function pattern(j: JerseyLook): ReactNode {
  const [a = j.base, b = a] = j.trim
  const across = (x: number, w: number, fill: string, key: string | number) => <rect key={key} x={x} y={-HALF - 1} width={w} height={W + 2} fill={fill} />
  switch (j.pattern) {
    case 'plain':
      return null
    case 'band':
      return across(LEN * 0.5, 6, a, 'band')
    case 'hoops':
      return [-6, 2, 10, 18, 26, 34].map((x) => across(x, 4, a, x))
    case 'sash':
      // from the back of the shoulder down to the front of the hip
      return <path d={`M${LEN + 4} ${-HALF - 1} L${LEN + 10} ${-HALF - 1} L${LEN * 0.15} ${HALF + 1} L${LEN * 0.15 - 6} ${HALF + 1} Z`} fill={a} />
    case 'dots':
      return [-3, 4, 11, 18, 25, 32, 39].flatMap((x, i) => [-3.2, 2.6].map((y) => <circle key={`${x},${y}`} cx={x + (y > 0 ? 3.5 : 0)} cy={y + (i % 2 ? 0.6 : -0.6)} r={1.9} fill={a} />))
    case 'lanes':
      // the four track lines round the chest, stayers' at the top (nearest the shoulder)
      return j.trim.map((c, i) => across(LEN * 0.74 - i * 3, 1.9, c, i))
    case 'lorica':
      // iron bands round the body, with a bronze buckle down the chest
      return (
        <>
          {[-4, 0.5, 5, 9.5, 14, 18.5, 23, 27.5].map((x) => across(x, 0.9, a, x))}
          <rect x={LEN * 0.55} y={HALF - 2.4} width={LEN * 0.4} height={1.6} fill={b} />
        </>
      )
  }
}

export function KitTorso({ jersey }: { jersey: JerseyLook }) {
  const clip = useId()
  const roman = jersey.pattern === 'lorica'
  return (
    <g data-part="torso">
      <g transform={`translate(${pt(HIP)}) rotate(${ANGLE.toFixed(2)})`}>
        <clipPath id={clip}>
          <rect x={-HALF} y={-HALF} width={LEN + W} height={W} rx={HALF} />
        </clipPath>
        <rect x={-HALF - EDGE_W / 2} y={-HALF - EDGE_W / 2} width={LEN + W + EDGE_W} height={W + EDGE_W} rx={HALF + EDGE_W / 2} fill={EDGE} />
        <g clipPath={`url(#${clip})`}>
          <rect x={-HALF} y={-HALF} width={LEN + W} height={W} fill={jersey.base} />
          {pattern(jersey)}
        </g>
      </g>
      {/* the arm: a sleeve to the elbow (bare under a breastplate, with a plate over the shoulder), then the forearm */}
      <Edged d={`M${pt(ELBOW)} L${pt(HAND)}`} colour={SKIN} width={4.6} part="forearm" />
      {!roman && <path d={`M${pt(lerp(ELBOW, HAND, 0.72))} L${pt(HAND)}`} stroke={GLOVES} strokeWidth={4.8} strokeLinecap="round" data-part="glove" />}
      <Edged d={`M${pt(SHOULDER)} L${pt(ELBOW)}`} colour={roman ? SKIN : jersey.base} width={5.5} part="sleeve" />
      {roman && <Edged d={`M${SHOULDER.x - 4} ${SHOULDER.y - 3} Q${SHOULDER.x + 4} ${SHOULDER.y - 4} ${SHOULDER.x + 6} ${SHOULDER.y + 5}`} colour={jersey.base} width={4} part="pauldron" />}
    </g>
  )
}
