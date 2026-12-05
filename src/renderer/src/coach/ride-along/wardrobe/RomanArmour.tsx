import { useId } from 'react'
import { SKIN, type JerseyLook, type PantsLook } from '@core/wardrobe'
import { ELBOW, HAND, HIP, SHOULDER, lerp, pt } from '../cyclist-geometry'
import { EDGE, EDGE_W, Edged } from './Edged'

// The Roman set in 2D, built to be seen at ride-along size: a bronze cuirass
// sculpted like a chest and deeper than any jersey, bare arms with bronze
// bracers, a red cape streaming back off the shoulders, and a red skirt
// flaring over the thighs. Only the 2D rider changes shape for it; the 3D one
// keeps its body and wears the same pieces.

/** Along the spine from the hip, and across it (+ toward the chest), in viewBox units. */
const LEN = Math.hypot(SHOULDER.x - HIP.x, SHOULDER.y - HIP.y)
const ANGLE = (Math.atan2(SHOULDER.y - HIP.y, SHOULDER.x - HIP.x) * 180) / Math.PI

/** The cuirass's outline in the torso's frame: a deep chest, a flat back, a flared rim at the waist. */
const CUIRASS = `M-5 -8 L${LEN} -9 Q${LEN + 7} -8.4 ${LEN + 6.5} 0 Q${LEN + 5} 9.5 ${LEN - 4} 11 C${LEN * 0.62} 12 ${LEN * 0.3} 10.5 -3 10 L-6.5 11.5 Q-9.5 4 -9 -2 Q-8.5 -7.6 -5 -8 Z`

/** The cape, behind the rider and the bike: pinned at the shoulders, streaming back in folds. */
export function RomanCape({ jersey }: { jersey: JerseyLook }) {
  if (!jersey.cape) return null
  const s = SHOULDER
  return (
    <g data-part="cape">
      <path
        d={`M${s.x + 2} ${s.y - 4} C${s.x - 16} ${s.y - 9} ${s.x - 44} ${s.y - 8} ${s.x - 64} ${s.y - 3} C${s.x - 74} ${s.y - 1} ${s.x - 80} ${s.y + 6} ${s.x - 76} ${s.y + 13} S${s.x - 62} ${s.y + 13} ${s.x - 56} ${s.y + 15} S${s.x - 46} ${s.y + 22} ${s.x - 38} ${s.y + 19} S${s.x - 22} ${s.y + 10} ${s.x - 8} ${s.y + 8} Z`}
        fill={jersey.cape}
        stroke={EDGE}
        strokeWidth={EDGE_W}
        strokeLinejoin="round"
      />
      {/* folds */}
      <path d={`M${s.x - 14} ${s.y - 2} C${s.x - 28} ${s.y + 2} ${s.x - 36} ${s.y + 9} ${s.x - 40} ${s.y + 17} M${s.x - 30} ${s.y - 4} C${s.x - 44} ${s.y} ${s.x - 52} ${s.y + 7} ${s.x - 57} ${s.y + 13} M${s.x - 50} ${s.y - 5} C${s.x - 62} ${s.y - 2} ${s.x - 70} ${s.y + 4} ${s.x - 73} ${s.y + 11}`} stroke="#0004" strokeWidth={1.2} fill="none" strokeLinecap="round" />
    </g>
  )
}

/** The breastplate: the sculpted cuirass, the bare arm with a bracer, and the cape gathered over the shoulder. */
export function RomanCuirass({ jersey }: { jersey: JerseyLook }) {
  const clip = useId()
  const [shadow = '#7a5a1e', shine = '#e8c374'] = jersey.trim
  return (
    <g data-part="torso" data-roman="">
      <g transform={`translate(${pt(HIP)}) rotate(${ANGLE.toFixed(2)})`}>
        <clipPath id={clip}>
          <path d={CUIRASS} />
        </clipPath>
        <path d={CUIRASS} fill={jersey.base} stroke={EDGE} strokeWidth={EDGE_W} strokeLinejoin="round" />
        <g clipPath={`url(#${clip})`} fill="none" strokeLinecap="round">
          {/* light down the back, the chest's curve, the belly's ridges, the rim at the waist */}
          <path d={`M-2 -6.2 L${LEN} -7.2`} stroke={shine} strokeWidth={2.2} />
          <path d={`M${LEN - 9} 11 Q${LEN - 6} 3 ${LEN + 4} 2`} stroke={shadow} strokeWidth={1.6} />
          <path d={`M${LEN - 8} 8 Q${LEN - 5} 4.5 ${LEN + 1} 4`} stroke={shine} strokeWidth={1} />
          {[6, 12, 18].map((x) => (
            <path key={x} d={`M${x} 10.5 Q${x + 2.5} 6.5 ${x + 5} 10.5`} stroke={shadow} strokeWidth={1.2} />
          ))}
          <path d="M-9 4 L-2 9.5" stroke={shadow} strokeWidth={1.6} />
          <path d={`M-7.5 -1 Q${LEN * 0.4} 4 ${LEN * 0.55} 10.5`} stroke={shine} strokeWidth={0.8} opacity={0.7} />
        </g>
      </g>
      {/* the bare arm, a bronze bracer on the forearm */}
      <Edged d={`M${pt(SHOULDER)} L${pt(ELBOW)} L${pt(HAND)}`} colour={SKIN} width={5} part="arm" />
      <Edged d={`M${pt(lerp(ELBOW, HAND, 0.3))} L${pt(lerp(ELBOW, HAND, 0.8))}`} colour={jersey.base} width={5.6} part="bracer" />
      {/* the cape gathered over the shoulder, pinned with a brass disc */}
      {jersey.cape && (
        <g data-part="cape-shoulder">
          <path d={`M${SHOULDER.x - 8} ${SHOULDER.y - 5} Q${SHOULDER.x + 1} ${SHOULDER.y - 9} ${SHOULDER.x + 6} ${SHOULDER.y - 3} Q${SHOULDER.x + 4} ${SHOULDER.y + 3} ${SHOULDER.x - 2} ${SHOULDER.y + 3} Q${SHOULDER.x - 7} ${SHOULDER.y + 1} ${SHOULDER.x - 8} ${SHOULDER.y - 5} Z`} fill={jersey.cape} stroke={EDGE} strokeWidth={EDGE_W} strokeLinejoin="round" />
          <circle cx={SHOULDER.x + 1} cy={SHOULDER.y - 3} r={1.8} fill={shine} stroke={EDGE} strokeWidth={0.6} />
        </g>
      )}
    </g>
  )
}

/** The red skirt flaring over the near thigh (leg armour), drawn after it. */
export function RomanOver({ pants }: { pants: PantsLook }) {
  if (pants.pattern !== 'greaves') return null
  const h = HIP
  return (
    <g data-part="tunic">
      {/* a scalloped hem, from behind the hip round over the top of the thigh */}
      <path
        d={`M${h.x - 10} ${h.y - 3} L${h.x + 6} ${h.y - 1} Q${h.x + 12} ${h.y + 4} ${h.x + 15} ${h.y + 10} Q${h.x + 12.5} ${h.y + 12.5} ${h.x + 10} ${h.y + 11} Q${h.x + 7.5} ${h.y + 14} ${h.x + 5} ${h.y + 12} Q${h.x + 2.5} ${h.y + 14.5} ${h.x} ${h.y + 12.5} Q${h.x - 2.5} ${h.y + 14.5} ${h.x - 5} ${h.y + 12} Q${h.x - 8} ${h.y + 13} ${h.x - 9.5} ${h.y + 10} Z`}
        fill={pants.base}
        stroke={EDGE}
        strokeWidth={EDGE_W}
        strokeLinejoin="round"
      />
      <path d={`M${h.x + 2} ${h.y + 1} L${h.x + 4} ${h.y + 12} M${h.x + 7} ${h.y + 1} L${h.x + 9.5} ${h.y + 10.5} M${h.x - 3} ${h.y + 1} L${h.x - 2} ${h.y + 12}`} stroke="#0003" strokeWidth={1} fill="none" />
    </g>
  )
}
