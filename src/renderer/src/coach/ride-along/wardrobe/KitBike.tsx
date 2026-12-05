import type { BikeLook } from '@core/wardrobe'
import { BB, FRONT, HT_BOT, HT_TOP, R, REAR, SEAT, pt, type Pt } from '../cyclist-geometry'
import { EDGE, Edged } from './Edged'

// The bike in a look: the frame in its colour, the bars for its kind, and the
// wheels. Tyres and rims stay in theme ink like the bare bike's, so they read
// on both grounds; the frame, decals and the chariot's bronze are the kit's.

const M = (...p: Pt[]) => `M${p.map(pt).join(' L')}`

function Wheel({ c, look, rear }: { c: Pt; look: BikeLook; rear: boolean }) {
  const disc = look.wheels === 'disc' && rear
  const deep = look.wheels === 'deep' || (look.wheels === 'disc' && !rear)
  const tyre = look.frame === 'gravel' ? 4.6 : 3
  return (
    <g>
      {disc ? (
        <>
          <circle cx={c.x} cy={c.y} r={R - 1} fill="var(--color-ink-dim)" />
          <path d={`M${c.x - 7} ${c.y - 6} A9 9 0 0 1 ${c.x + 6} ${c.y - 7}`} stroke={look.trim} strokeWidth={2.2} fill="none" strokeLinecap="round" />
        </>
      ) : (
        <g data-part="spokes" stroke={look.spokes ?? 'var(--color-ink-faint)'} strokeWidth={look.spokes ? 1.3 : 0.9}>
          {[0, 60, 120].map((a) => {
            const rad = (a * Math.PI) / 180
            return <line key={a} x1={c.x - (R - 2) * Math.cos(rad)} y1={c.y - (R - 2) * Math.sin(rad)} x2={c.x + (R - 2) * Math.cos(rad)} y2={c.y + (R - 2) * Math.sin(rad)} />
          })}
        </g>
      )}
      {deep && <circle cx={c.x} cy={c.y} r={R - 4.2} fill="none" stroke="var(--color-ink-dim)" strokeWidth={5} />}
      <circle cx={c.x} cy={c.y} r={R} fill="none" stroke="var(--color-ink)" strokeWidth={tyre} />
    </g>
  )
}

/** Bars from the top of the head tube, for each kind of bike. */
function bars(frame: BikeLook['frame']): string {
  const stem = { x: HT_TOP.x + 4, y: HT_TOP.y - 2 }
  if (frame === 'track') return `M${pt(HT_TOP)} L${pt(stem)} C${stem.x + 6} ${stem.y} ${stem.x + 10} ${stem.y - 1} ${stem.x + 12} ${stem.y - 5}`
  if (frame === 'tt') return `M${pt(HT_TOP)} L${pt(stem)} L${stem.x + 13} ${stem.y - 1} M${stem.x} ${stem.y + 0.5} C${stem.x + 4} ${stem.y + 0.5} ${stem.x + 6} ${stem.y + 2} ${stem.x + 6} ${stem.y + 6}`
  const flare = frame === 'gravel' ? 1.5 : 0
  return `M${pt(HT_TOP)} L${pt(stem)} C${stem.x + 5} ${stem.y - 0.5} ${stem.x + 6 + flare} ${stem.y + 4} ${stem.x + 3 + flare} ${stem.y + 8} L${stem.x + flare} ${stem.y + 8.5}`
}

/** The chariot round the back wheel, the blades on its hub, and the horse up front. */
function Chariot({ look }: { look: BikeLook }) {
  const bronze = look.trim
  const outline = { stroke: EDGE, strokeWidth: 1, strokeLinejoin: 'round' as const }
  return (
    <g data-part="chariot">
      {/* a scythe off the rear hub */}
      <path d={`M${REAR.x} ${REAR.y} L${REAR.x - 20} ${REAR.y - 1} Q${REAR.x - 27} ${REAR.y - 3} ${REAR.x - 29} ${REAR.y - 8} Q${REAR.x - 22} ${REAR.y - 4} ${REAR.x - 17} ${REAR.y + 2} L${REAR.x} ${REAR.y + 2} Z`} fill="#c9ccd1" {...outline} />
      {/* the car: a D-shaped side over the back wheel, rising to a scrolled front rail */}
      <path d={`M${REAR.x - 17} ${REAR.y + 3} C${REAR.x - 19} ${REAR.y - 12} ${REAR.x - 10} ${REAR.y - 22} ${REAR.x + 4} ${REAR.y - 23} C${REAR.x + 12} ${REAR.y - 23.5} ${REAR.x + 17} ${REAR.y - 25} ${REAR.x + 18} ${REAR.y - 29} C${REAR.x + 22} ${REAR.y - 27} ${REAR.x + 21} ${REAR.y - 21} ${REAR.x + 17} ${REAR.y - 17} L${REAR.x + 17} ${REAR.y + 3} Z`} fill={bronze} {...outline} />
      <path d={`M${REAR.x - 14} ${REAR.y - 1} C${REAR.x - 14} ${REAR.y - 12} ${REAR.x - 6} ${REAR.y - 18} ${REAR.x + 4} ${REAR.y - 18.5} L${REAR.x + 13} ${REAR.y - 18.5} L${REAR.x + 13} ${REAR.y - 1} Z`} fill="none" stroke={look.spokes ?? '#a8212b'} strokeWidth={1.4} />
      {/* the horse: a bronze head and neck on the stem, a red mane */}
      <path d={`M${HT_TOP.x + 1} ${HT_TOP.y - 1} C${HT_TOP.x + 2} ${HT_TOP.y - 9} ${HT_TOP.x + 6} ${HT_TOP.y - 15} ${HT_TOP.x + 11} ${HT_TOP.y - 17} L${HT_TOP.x + 13} ${HT_TOP.y - 20} L${HT_TOP.x + 14} ${HT_TOP.y - 16.5} C${HT_TOP.x + 18} ${HT_TOP.y - 15} ${HT_TOP.x + 22} ${HT_TOP.y - 11} ${HT_TOP.x + 23} ${HT_TOP.y - 8} C${HT_TOP.x + 22} ${HT_TOP.y - 6} ${HT_TOP.x + 19} ${HT_TOP.y - 6.5} ${HT_TOP.x + 16} ${HT_TOP.y - 9} C${HT_TOP.x + 12} ${HT_TOP.y - 8} ${HT_TOP.x + 9} ${HT_TOP.y - 4} ${HT_TOP.x + 7} ${HT_TOP.y} Z`} fill={bronze} {...outline} />
      <path d={`M${HT_TOP.x + 2} ${HT_TOP.y - 4} C${HT_TOP.x + 3} ${HT_TOP.y - 10} ${HT_TOP.x + 6} ${HT_TOP.y - 14} ${HT_TOP.x + 11} ${HT_TOP.y - 16.5}`} stroke={look.spokes ?? '#a8212b'} strokeWidth={2.4} fill="none" strokeLinecap="round" />
      <circle cx={HT_TOP.x + 16} cy={HT_TOP.y - 13} r={0.9} fill="#1b1d22" />
    </g>
  )
}

export function KitBike({ look }: { look: BikeLook }) {
  const tube = look.frame === 'steel' ? 2.3 : look.frame === 'aero' || look.frame === 'tt' ? 4.2 : 3.2
  const thin = look.frame === 'aero' || look.frame === 'tt' ? 3 : tube
  // aero and TT frames drop the seat stays low and slope the top tube
  const stayTop = look.frame === 'aero' || look.frame === 'tt' ? { x: SEAT.x + 3, y: SEAT.y + 9 } : SEAT
  const htTop = look.frame === 'tt' ? { x: HT_TOP.x, y: HT_TOP.y + 3 } : HT_TOP
  return (
    <g data-part="bike">
      <Wheel c={REAR} look={look} rear />
      <Wheel c={FRONT} look={look} rear={false} />
      <Edged d={M(REAR, BB)} colour={look.colour} width={thin} />
      <Edged d={M(REAR, stayTop)} colour={look.colour} width={thin * 0.8} />
      <Edged d={M(BB, SEAT)} colour={look.colour} width={tube} />
      <Edged d={M(SEAT, htTop, HT_BOT, BB)} colour={look.colour} width={tube} />
      <Edged d={M(HT_BOT, FRONT)} colour={look.colour} width={thin * 0.85} />
      {look.frame === 'steel' && [SEAT, HT_TOP, HT_BOT, BB].map((p) => <circle key={pt(p)} cx={p.x} cy={p.y} r={1.9} fill={look.trim} />)}
      {(look.frame === 'aero' || look.frame === 'tt') && <path d={M({ x: BB.x + 9, y: BB.y - 4.5 }, { x: HT_BOT.x - 9, y: HT_BOT.y - 1.5 })} stroke={look.trim} strokeWidth={1.4} strokeLinecap="round" />}
      <Edged d={bars(look.frame)} colour="#1b1d22" width={2.2} />
      {look.frame === 'chariot' && <Chariot look={look} />}
    </g>
  )
}
