// The power skills radar: twelve durations clockwise from the top, sprint then
// attack then climb, on eight rings (the floors of the rider tiers). Recent
// bests are a filled shape, all-time bests an outline. Hand-drawn SVG so it
// scales with its card.
import type { DurationSkill, Skill } from '@core/progression/power-skills'
import { durationLabel, MAX_TIER, SKILL_LABEL, SKILLS } from '@core/progression/power-skills'
import { cn } from '../ui/cn'
import { SLOT } from './slots'

const RECENT = SLOT[0]
const ALL_TIME = SLOT[1]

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
  const pad = compact ? 14 : 62
  // room either side for the skill names
  const side = compact ? 0 : 40
  const c = size / 2
  const R = c - pad
  const n = durations.length
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n
  const at = (i: number, r: number) => [c + r * Math.cos(angle(i)), c + r * Math.sin(angle(i))] as const
  const radius = (t: number | null) => (t === null ? 0 : (Math.min(MAX_TIER, Math.max(0, t)) / MAX_TIER) * R)
  const shape = (pick: (d: DurationSkill) => number | null) =>
    durations
      .map((d, i) => at(i, radius(pick(d))))
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ') + ' Z'
  const hasRecent = durations.some((d) => d.recentTier !== null)
  const hasAll = durations.some((d) => d.allTimeTier !== null)

  // each skill's arc spans its spokes, half a step either side
  const arc = (skill: Skill) => {
    const idx = durations.map((d, i) => (d.skill === skill ? i : -1)).filter((i) => i >= 0)
    if (idx.length === 0) return null
    const step = (2 * Math.PI) / n
    const a0 = angle(idx[0]!) - step / 2 + 0.04
    const a1 = angle(idx.at(-1)!) + step / 2 - 0.04
    const r = R + (compact ? 7 : 12)
    const p = (a: number) => `${(c + r * Math.cos(a)).toFixed(1)},${(c + r * Math.sin(a)).toFixed(1)}`
    const mid = (a0 + a1) / 2
    const lr = R + (compact ? 7 : 46)
    const cos = Math.cos(mid)
    const anchor = cos > 0.35 ? 'start' : cos < -0.35 ? 'end' : 'middle'
    return { d: `M${p(a0)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`, lx: c + lr * cos, ly: c + lr * Math.sin(mid), anchor, skill } as const
  }

  return (
    <svg viewBox={`${-side} 0 ${size + 2 * side} ${size}`} className={cn('h-auto w-full', className)} role="img" aria-label="Power skills: best watts per kilogram at twelve durations, recent against all time">
      {Array.from({ length: MAX_TIER }, (_, k) => (
        <circle key={k} cx={c} cy={c} r={((k + 1) / MAX_TIER) * R} fill="none" style={{ stroke: 'var(--color-line)' }} strokeWidth={1} />
      ))}
      {durations.map((_, i) => {
        const [x, y] = at(i, R)
        return <line key={i} x1={c} y1={c} x2={x} y2={y} style={{ stroke: 'var(--color-line)' }} strokeWidth={1} />
      })}
      {SKILLS.map((s) => {
        const a = arc(s)
        if (!a) return null
        return (
          <g key={s}>
            <path d={a.d} fill="none" style={{ stroke: 'var(--color-line-strong)' }} strokeWidth={compact ? 3 : 4} strokeLinecap="round" />
            {!compact && (
              <text x={a.lx} y={a.ly} textAnchor={a.anchor} dominantBaseline="middle" className="fill-ink font-display text-[12px] font-semibold uppercase tracking-wider">
                {SKILL_LABEL[s]}
              </text>
            )}
          </g>
        )
      })}
      {!compact &&
        durations.map((d, i) => {
          const [x, y] = at(i, R + 24)
          return (
            <text key={d.durationS} x={x} y={y} textAnchor="middle" dominantBaseline="middle" className="tabular fill-ink-faint text-[10px]">
              {durationLabel(d.durationS)}
            </text>
          )
        })}
      {hasAll && <path d={shape((d) => d.allTimeTier)} fill="none" style={{ stroke: `var(${ALL_TIME})` }} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />}
      {hasRecent && <path d={shape((d) => d.recentTier)} style={{ fill: `var(${RECENT})`, stroke: `var(${RECENT})` }} fillOpacity={0.3} strokeWidth={2} strokeLinejoin="round" />}
      {!compact &&
        durations.map((d, i) => {
          const t = d.recentTier ?? d.allTimeTier
          if (t === null) return null
          const [x, y] = at(i, radius(t))
          const best = d.recent ?? d.allTime
          return (
            <circle key={d.durationS} cx={x} cy={y} r={4} style={{ fill: `var(${d.recentTier !== null ? RECENT : ALL_TIME})`, stroke: 'var(--color-panel)' }} strokeWidth={2}>
              <title>{`${durationLabel(d.durationS)}: ${best ? `${best.wkg.toFixed(2)} W/kg (${Math.round(best.watts)} W)` : ''}${tierLabel ? `, ${tierLabel(t)}` : ''}${d.recentTier === null ? ', all time' : ''}`}</title>
            </circle>
          )
        })}
    </svg>
  )
}

export function SkillsLegend({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-4 text-xs text-ink-dim', className)}>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: `var(${RECENT})`, opacity: 0.6 }} /> Last 8 weeks
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="16" height="4" aria-hidden>
          <line x1="0" y1="2" x2="16" y2="2" style={{ stroke: `var(${ALL_TIME})` }} strokeWidth={2} strokeDasharray="4 3" />
        </svg>
        All time
      </span>
    </div>
  )
}
