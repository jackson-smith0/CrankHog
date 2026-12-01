// The power skills radar: twelve durations clockwise from the top, sprint then
// attack then climb, on eight rings (the floors of the rider tiers). Each
// skill has its own colour: its sector, its arc and its part of the recent
// shape, which is filled. All-time bests are a neutral dashed outline over it.
// Hand-drawn SVG so it scales with its card. Labels stay in text inks.
import { useId } from 'react'
import type { DurationSkill, Skill } from '@core/progression/power-skills'
import { durationLabel, MAX_TIER, SKILL_LABEL, SKILLS } from '@core/progression/power-skills'
import { cn } from '../ui/cn'
import { SKILL_COLOR } from './slots'

const v = (token: string) => `var(${token})`

export function SkillsRadar({
  durations,
  size = 320,
  compact = false,
  tierLabel,
  className,
}: {
  durations: DurationSkill[]
  size?: number
  compact?: boolean
  /** Names a ring position for the hover text. */
  tierLabel?: (position: number) => string
  className?: string
}) {
  const uid = useId().replace(/:/g, '')
  const pad = compact ? 10 : 62
  // room either side for the skill names
  const side = compact ? 0 : 40
  const c = size / 2
  const R = c - pad
  const n = durations.length
  const step = (2 * Math.PI) / n
  const angle = (i: number) => -Math.PI / 2 + i * step
  const pt = (a: number, r: number) => [c + r * Math.cos(a), c + r * Math.sin(a)] as const
  const at = (i: number, r: number) => pt(angle(i), r)
  const radius = (t: number | null) => (t === null ? 0 : (Math.min(MAX_TIER, Math.max(0, t)) / MAX_TIER) * R)
  const shape = (pick: (d: DurationSkill) => number | null) =>
    durations
      .map((d, i) => at(i, radius(pick(d))))
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ') + ' Z'
  const hasRecent = durations.some((d) => d.recentTier !== null)
  const hasAll = durations.some((d) => d.allTimeTier !== null)
  const recentPath = shape((d) => d.recentTier)

  /** A skill's angular span: half a step either side of its first and last spokes. */
  const span = (skill: Skill) => {
    const idx = durations.map((d, i) => (d.skill === skill ? i : -1)).filter((i) => i >= 0)
    if (idx.length === 0) return null
    return { a0: angle(idx[0]!) - step / 2, a1: angle(idx.at(-1)!) + step / 2 }
  }
  const arcPath = (a0: number, a1: number, r: number) => {
    const [x0, y0] = pt(a0, r)
    const [x1, y1] = pt(a1, r)
    return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}`
  }
  const wedge = (a0: number, a1: number, r: number) => `M${c},${c} L${arcPath(a0, a1, r).slice(1)} Z`

  return (
    <svg viewBox={`${-side} 0 ${size + 2 * side} ${size}`} className={cn('h-auto w-full', className)} role="img" aria-label="Power skills: best watts per kilogram at twelve durations, recent against all time">
      <defs>
        {SKILLS.map((s) => {
          const sp = span(s)
          return sp ? (
            <clipPath key={s} id={`${uid}-${s}`}>
              <path d={wedge(sp.a0, sp.a1, R + 4)} />
            </clipPath>
          ) : null
        })}
      </defs>
      {/* each skill's sector, faintly in its colour */}
      {SKILLS.map((s) => {
        const sp = span(s)
        return sp ? <path key={s} d={wedge(sp.a0, sp.a1, R)} style={{ fill: v(SKILL_COLOR[s]) }} fillOpacity={0.12} /> : null
      })}
      {Array.from({ length: MAX_TIER }, (_, k) => (
        <circle key={k} cx={c} cy={c} r={((k + 1) / MAX_TIER) * R} fill="none" style={{ stroke: v('--color-line') }} strokeWidth={1} />
      ))}
      {durations.map((_, i) => {
        const [x, y] = at(i, R)
        return <line key={i} x1={c} y1={c} x2={x} y2={y} style={{ stroke: v('--color-line') }} strokeWidth={1} />
      })}
      {/* the recent shape, coloured skill by skill */}
      {hasRecent &&
        SKILLS.map((s) => (
          <path key={s} d={recentPath} clipPath={`url(#${uid}-${s})`} style={{ fill: v(SKILL_COLOR[s]), stroke: v(SKILL_COLOR[s]) }} fillOpacity={0.45} strokeWidth={2} strokeLinejoin="round" />
        ))}
      {hasAll && <path d={shape((d) => d.allTimeTier)} fill="none" style={{ stroke: v('--color-ink-dim') }} strokeWidth={1.5} strokeDasharray="5 4" strokeLinejoin="round" />}
      {/* arcs round the outside, with the skill names */}
      {SKILLS.map((s) => {
        const sp = span(s)
        if (!sp) return null
        const gap = compact ? 0.05 : 0.04
        const mid = (sp.a0 + sp.a1) / 2
        const cos = Math.cos(mid)
        const [lx, ly] = pt(mid, R + 46)
        return (
          <g key={s}>
            <path d={arcPath(sp.a0 + gap, sp.a1 - gap, R + (compact ? 5 : 12))} fill="none" style={{ stroke: v(SKILL_COLOR[s]) }} strokeWidth={compact ? 4 : 6} strokeLinecap="round" />
            {!compact && (
              <text x={lx} y={ly} textAnchor={cos > 0.35 ? 'start' : cos < -0.35 ? 'end' : 'middle'} dominantBaseline="middle" className="fill-ink font-display text-[12px] font-semibold uppercase tracking-wider">
                {SKILL_LABEL[s]}
              </text>
            )}
          </g>
        )
      })}
      {!compact &&
        durations.map((d, i) => {
          const [x, y] = at(i, R + 26)
          return (
            <text key={d.durationS} x={x} y={y} textAnchor="middle" dominantBaseline="middle" className="tabular fill-ink-dim text-[10px]">
              {durationLabel(d.durationS)}
            </text>
          )
        })}
      {!compact &&
        durations.map((d, i) => {
          const t = d.recentTier ?? d.allTimeTier
          if (t === null) return null
          const [x, y] = at(i, radius(t))
          const best = d.recent ?? d.allTime
          const recent = d.recentTier !== null
          return (
            <circle key={d.durationS} cx={x} cy={y} r={4} style={{ fill: recent ? v(SKILL_COLOR[d.skill]) : v('--color-panel'), stroke: recent ? v('--color-panel') : v('--color-ink-dim') }} strokeWidth={2}>
              <title>{`${durationLabel(d.durationS)}: ${best ? `${best.wkg.toFixed(2)} W/kg (${Math.round(best.watts)} W)` : ''}${tierLabel ? `, ${tierLabel(t)}` : ''}${recent ? '' : ', all time'}`}</title>
            </circle>
          )
        })}
    </svg>
  )
}

export function SkillsLegend({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-ink-dim', className)}>
      {SKILLS.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: v(SKILL_COLOR[s]) }} /> {SKILL_LABEL[s]}
        </span>
      ))}
      <span className="text-ink-faint">Filled: last 8 weeks</span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="16" height="4" aria-hidden>
          <line x1="0" y1="2" x2="16" y2="2" style={{ stroke: v('--color-ink-dim') }} strokeWidth={1.5} strokeDasharray="4 3" />
        </svg>
        All time
      </span>
    </div>
  )
}
