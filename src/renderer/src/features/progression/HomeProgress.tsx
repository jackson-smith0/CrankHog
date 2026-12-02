// The home page's glance at training levels: the seven levels and the power
// skills radar, small, each linking to the full read on the Fitness page.
// Hidden until a ride counts, so a new rider sees nothing empty.
import { Link } from '@tanstack/react-router'
import { SKILL_LABEL, SKILLS, tierName } from '@core/progression/power-skills'
import { SkillsRadar } from '../../charts/SkillsRadar'
import { usePowerSkills, useProgression } from '../../db/use-progression'
import { LevelBars } from './LevelBars'

export function HomeProgress() {
  const progression = useProgression()
  const skills = usePowerSkills()
  if (!progression || progression.scored === 0) return null
  const s = skills?.skills
  const hasSkills = s?.durations.some((d) => d.allTime !== null) ?? false
  const card = 'rounded-2xl border border-line bg-panel px-5 py-4 hover:bg-panel-2'
  return (
    <section className="mt-4 grid gap-4 lg:grid-cols-2" aria-label="Progress" data-testid="home-progress">
      <Link to="/fitness" className={card}>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <div className="eyebrow text-ink-faint">Training levels</div>
          {progression.state.ftpW && <div className="text-xs text-ink-faint">Based on {Math.round(progression.state.ftpW)} W FTP</div>}
        </div>
        <LevelBars levels={progression.state.levels} compact />
      </Link>
      {hasSkills && s && (
        <Link to="/fitness" className={card}>
          <div className="eyebrow mb-1 text-ink-faint">Power skills</div>
          <div className="flex items-center gap-4">
            <SkillsRadar durations={s.durations} compact size={180} className="w-40 shrink-0" />
            <dl className="min-w-0 space-y-2">
              {SKILLS.map((k) => {
                const v = s.skills[k].recent ?? s.skills[k].allTime
                return (
                  <div key={k}>
                    <dt className="text-xs text-ink-faint">{SKILL_LABEL[k]}</dt>
                    <dd className="font-display text-lg font-semibold leading-tight">{v === null ? '—' : tierName(v, s.sex)}</dd>
                  </div>
                )
              })}
            </dl>
          </div>
          {skills.sex === null && <div className="mt-2 text-xs text-ink-faint">Ranked on the men's standards until you choose on the Fitness page.</div>}
        </Link>
      )}
    </section>
  )
}
