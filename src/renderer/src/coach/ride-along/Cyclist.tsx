import { useEffect, useRef, type ReactNode } from 'react'
import type { Look, PantsLook } from '@core/wardrobe'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { BB, CYCLIST_VIEW, FRONT, HAND, HEAD, HIP, HT_BOT, HT_TOP, R, REAR, SEAT, SHOULDER, ELBOW, leg, legLayers, pt, type LegLayers } from './cyclist-geometry'
import { KitBike } from './wardrobe/KitBike'
import { KitHelmet } from './wardrobe/KitHelmet'
import { KitLeg } from './wardrobe/KitLeg'
import { KitTorso } from './wardrobe/KitTorso'
import { RomanCape, RomanOver } from './wardrobe/RomanArmour'

// A little cartoon cyclist for the ride-along: the same bike as the coach
// caricatures, with a round head instead of a photo. The legs follow a
// cadence read every frame and are written straight onto the SVG. Given a
// look (the rider's wardrobe), it wears it: helmet, jersey, pants and bike.

export interface CyclistProps {
  /** Jersey colour (a CSS colour or var); a look's jersey wins over it. */
  jersey: string
  /** What sits on the shoulders: drawn centred on (0, 0), about 24 units across. */
  head: ReactNode
  /** rpm, read every frame; null or 0 coasts. */
  cadence: () => number | null
  height: number
  label: string
  testId?: string
  /** The rider's wardrobe; without one, the plain cyclist the coaches and Sir Loin ride. */
  look?: Look
}

const START = 0.6

/** Writes every leg path for the crank angle: the bare legs, or a kit's layers. */
function writeLegs(svg: SVGSVGElement, crank: number, pattern: PantsLook['pattern'] | null): void {
  if (!pattern) {
    svg.querySelector('[data-part="leg-near"]')?.setAttribute('d', leg(crank))
    svg.querySelector('[data-part="leg-far"]')?.setAttribute('d', leg(crank + Math.PI))
    return
  }
  for (const [side, a] of [['near', crank], ['far', crank + Math.PI]] as const) {
    const d = legLayers(a, pattern)
    svg.querySelectorAll<SVGPathElement>(`[data-leg="${side}"] [data-layer]`).forEach((p) => p.setAttribute('d', d[p.dataset.layer as keyof LegLayers]))
  }
}

export function Cyclist({ jersey, head, cadence, height, label, testId, look }: CyclistProps) {
  const reduced = useReducedMotion()
  const ref = useRef<SVGSVGElement>(null)
  const pattern = look?.pants.pattern ?? null
  useEffect(() => {
    const svg = ref.current
    if (!svg || reduced) return
    const wheels = [...svg.querySelectorAll('[data-part="spokes"]')]
    let crank = START
    let last = performance.now()
    let raf = 0
    const step = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000)
      last = t
      const rpm = cadence() ?? 0
      crank += (rpm / 60) * 2 * Math.PI * dt
      writeLegs(svg, crank, pattern)
      const deg = ((crank * 180) / Math.PI) * 2.2
      wheels.forEach((w, i) => w.setAttribute('transform', `rotate(${deg.toFixed(1)} ${pt(i === 0 ? REAR : FRONT)})`))
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [cadence, reduced, pattern])

  const width = (height * CYCLIST_VIEW.w) / CYCLIST_VIEW.h
  const svgProps = { ref, viewBox: `0 0 ${CYCLIST_VIEW.w} ${CYCLIST_VIEW.h}`, width, height, role: 'img', 'aria-label': label, 'data-testid': testId, className: 'overflow-visible' }

  if (look) {
    return (
      <svg {...svgProps} data-look="">
        <KitLeg side="far" pants={look.pants} crank={START + Math.PI} />
        <KitBike look={look.bike} />
        <RomanCape jersey={look.jersey} />
        <KitTorso jersey={look.jersey} />
        <KitLeg side="near" pants={look.pants} crank={START} />
        <RomanOver pants={look.pants} />
        <g transform={`translate(${HEAD.x} ${HEAD.y})`}>
          {head}
          <KitHelmet helmet={look.helmet} />
        </g>
      </svg>
    )
  }

  const wheel = (c: { x: number; y: number }, i: number) => (
    <g key={i}>
      <circle cx={c.x} cy={c.y} r={R} fill="none" stroke="var(--color-ink)" strokeWidth={3} />
      <g data-part="spokes" stroke="var(--color-ink-faint)" strokeWidth={0.9}>
        {[0, 60, 120].map((a) => {
          const rad = (a * Math.PI) / 180
          return <line key={a} x1={c.x - (R - 2) * Math.cos(rad)} y1={c.y - (R - 2) * Math.sin(rad)} x2={c.x + (R - 2) * Math.cos(rad)} y2={c.y + (R - 2) * Math.sin(rad)} />
        })}
      </g>
    </g>
  )
  return (
    <svg {...svgProps}>
      <path data-part="leg-far" d={leg(START + Math.PI)} stroke="var(--color-ink-faint)" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {[REAR, FRONT].map(wheel)}
      <g stroke="var(--color-ink-dim)" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d={`M${pt(REAR)} L${pt(BB)} L${pt(SEAT)} Z`} />
        <path d={`M${pt(SEAT)} L${pt(HT_TOP)} L${pt(HT_BOT)} L${pt(BB)}`} />
        <path d={`M${pt(HT_BOT)} L${pt(FRONT)}`} />
      </g>
      <path d={`M${pt(HIP)} L${pt(SHOULDER)}`} stroke={jersey} strokeWidth={13} strokeLinecap="round" fill="none" />
      <path d={`M${pt(SHOULDER)} L${pt(ELBOW)} L${pt(HAND)}`} stroke={jersey} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <path data-part="leg-near" d={leg(START)} stroke="var(--color-ink)" strokeWidth={6.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <g transform={`translate(${HEAD.x} ${HEAD.y})`}>{head}</g>
    </svg>
  )
}
