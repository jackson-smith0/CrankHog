import type { HelmetLook } from '@core/wardrobe'
import { EDGE } from './Edged'

// The helmet, over a head drawn at (0, 0) with radius 12 (a photo, or
// initials), facing right. It covers the top of the head and never the face.

const DOME = 'M-13 0 C-13.5 -11 -6 -16.5 2 -16 C9 -15.5 14 -10 13.6 -1 L8 -0.5 C4 -3 -6 -3.5 -13 0 Z'

function Dots({ colour }: { colour: string }) {
  return (
    <g fill={colour}>
      {[
        [-8, -8],
        [-2, -12],
        [5, -11],
        [10, -6],
        [-4, -5.5],
        [2, -6.5],
        [-10, -2.5],
      ].map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={1.6} />
      ))}
    </g>
  )
}

export function KitHelmet({ helmet }: { helmet: HelmetLook }) {
  const { shell, trim } = helmet
  const outline = { stroke: EDGE, strokeWidth: 1, strokeLinejoin: 'round' as const }
  switch (helmet.shape) {
    case 'road':
    case 'visor':
      return (
        <g data-part="helmet">
          <path d={DOME} fill={shell} {...outline} />
          {helmet.dots ? <Dots colour={trim} /> : helmet.shape === 'road' && <path d="M-11 -6 C-7 -13 3 -15.5 11 -9" stroke={trim} strokeWidth={2.4} fill="none" strokeLinecap="round" />}
          {/* vents */}
          <path d="M-6 -10 L-2 -12 M1 -12.5 L5 -11.5" stroke="#0007" strokeWidth={1.2} strokeLinecap="round" />
          {helmet.shape === 'visor' && <path d="M7 -3 C11 -3 14.5 -1 15 3 L11 4.5 C10 2 8.5 0.5 6 0 Z" fill={trim} fillOpacity={0.85} {...outline} />}
        </g>
      )
    case 'aero':
      return (
        <g data-part="helmet">
          <path d="M13.6 -1 C14 -10 9 -15.5 2 -16 C-6 -16.5 -14 -13 -20 -8 C-24 -5 -27 -2 -28 0 C-20 -1 -12 -1.5 -6 -2 C1 -3 5 -2.5 8 -0.5 Z" fill={shell} {...outline} />
          <path d="M-24 -4.5 C-14 -10 0 -13 11 -8" stroke={trim} strokeWidth={2.2} fill="none" strokeLinecap="round" />
        </g>
      )
    case 'leather':
      // a padded hairnet: a band round the head and three strips over the top
      return (
        <g data-part="helmet" fill="none" strokeLinecap="round">
          {['M-12 -2 C-12 -13 0 -17 8 -13', 'M-11 -6 C-6 -14 4 -15 11 -8', 'M-9 -2 C-6 -11 4 -13 12 -4'].map((d) => (
            <g key={d}>
              <path d={d} stroke={EDGE} strokeWidth={4.6} />
              <path d={d} stroke={shell} strokeWidth={3.4} />
            </g>
          ))}
          <path d="M-13 -1 C-6 -4 4 -3.5 12.5 -1.5" stroke={EDGE} strokeWidth={4} />
          <path d="M-13 -1 C-6 -4 4 -3.5 12.5 -1.5" stroke={trim} strokeWidth={2.8} />
        </g>
      )
    case 'crested': {
      // a full-face bronze helm: the bowl comes down over the cheeks to the jaw, with an eye slot and a nose guard
      // in front, a flare over the nape, and a tall plume front to back on a stalk (centre (-1, -8), radii 11 to 19)
      const crest = helmet.crest ?? trim
      return (
        <g data-part="helmet">
          <path d="M15.6 -15.5 A19 19 0 0 0 -19.5 -14.5 L-11.3 -11.8 A11 11 0 0 1 9 -12.6 Z" fill={crest} {...outline} />
          <g stroke="#0006" strokeWidth={0.6}>
            {[25, 42, 59, 76, 93, 110, 127, 144, 158].map((a) => {
              const r = (a * Math.PI) / 180
              return <line key={a} x1={-1 + 12 * Math.cos(r)} y1={-8 - 12 * Math.sin(r)} x2={-1 + 18 * Math.cos(r)} y2={-8 - 18 * Math.sin(r)} />
            })}
          </g>
          <path d="M-2.5 -15 L-2.5 -19.5 L0.5 -19.5 L0.5 -15 Z" fill={trim} />
          <path
            d="M-13.5 1 C-14.5 -11 -6 -17 2 -16.6 C10 -16.2 15 -10 14.6 -1 L14 6 C13.6 10.5 11 13.5 6.5 14 L2.5 13.6 L1.5 7.5 L-3 6 L-8 9 L-12 12.5 L-15 11 Q-12.5 7 -13.5 1 Z"
            fill={shell}
            {...outline}
          />
          {/* the eye slot and the opening down the face, either side of the nose guard */}
          <path d="M4.5 -4.2 Q9.5 -5.6 14.6 -4.4 L14.4 -1.2 L11 -1.4 L11.2 10.5 L9.2 10.6 L8.6 -1.2 Q6 -1.4 4.5 -2.2 Z" fill="#1b1d22" fillOpacity={0.85} />
          {/* a raised brow and the rim along the cheek */}
          <path d="M-12.5 -4 Q0 -8.5 14.4 -5.4" stroke={trim} strokeWidth={1.4} fill="none" />
          <path d="M-13 3 Q-7 6 -3 5.6 L1.6 7.6 L2.8 13.4" stroke={trim} strokeWidth={1.2} fill="none" strokeLinejoin="round" />
          <path d="M-6 -12 Q0 -14.6 7 -13" stroke="#e8c374" strokeWidth={1.4} fill="none" strokeLinecap="round" />
        </g>
      )
    }
  }
}
