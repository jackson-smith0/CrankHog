// The Fitness tab's power skills: the radar, a tier for each skill, and the
// table behind the chart. The rings are the Allen and Coggan rider standards,
// which differ for women and men, so the rider picks which to rank against.
import { durationLabel, riderType, RIDER_TYPE_LABEL, SKILL_LABEL, SKILLS, tierName } from '@core/progression/power-skills'
import { TIER_EXAMPLES } from '@core/progression/standards'
import type { Sex } from '@core/progression/standards'
import { Link } from '@tanstack/react-router'
import { SkillsLegend, SkillsRadar } from '../../charts/SkillsRadar'
import { SKILL_COLOR } from '../../charts/slots'
import type { PowerSkillsData } from '../../db/progression'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Segmented } from '../../ui/Segmented'
import { formatDate } from '../../ui/format'
import { saveStandards, standardsOptions, withArticle } from './power-skills-copy'

const STANDARDS_NAME: Record<Sex, string> = { female: "women's", male: "men's" }

export function SexChoice({ value, label = 'Rank me against' }: { value: Sex | null; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-ink-dim">{label}</span>
      <Segmented ariaLabel="Rider standards" value={value ?? 'unset'} onChange={saveStandards} options={standardsOptions()} />
    </div>
  )
}

/** Where to set a weight, when none is set. */
function WeightPrompt({ unweighed }: { unweighed: number }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-4 py-3 text-sm" data-testid="power-skills-weight">
      <span className="text-ink-dim">Power skills are W/kg, so they need your weight. </span>
      <Link to="/settings" search={{ tab: 'athlete' }} className="text-accent underline underline-offset-2">
        Set your weight in Settings
      </Link>
      {unweighed > 0 && <span className="text-ink-dim">, and {unweighed === 1 ? 'your ride with power counts' : `your ${unweighed} rides with power count`}.</span>}
    </div>
  )
}

export function PowerSkillsCard({ data }: { data: PowerSkillsData | undefined }) {
  const skills = data?.skills
  const sex = data?.sex ?? null
  const any = skills?.durations.some((d) => d.allTime !== null) ?? false
  const type = skills ? riderType(skills) : null
  const name = (t: number) => tierName(t, skills?.sex ?? 'male')
  return (
    <Card data-testid="power-skills">
      <CardHeader
        title="Power skills"
        subtitle={`Best W/kg at twelve durations on the Allen and Coggan rider standards${sex ? ` (${STANDARDS_NAME[sex]})` : ''}. Each ring is the floor of the next tier.`}
      />
      <CardBody className="@container space-y-4">
        {data && !data.weightSet && <WeightPrompt unweighed={data.unweighed} />}
        {sex === null && (
          <div className="rounded-xl border border-line bg-panel-2 px-4 py-3">
            <SexChoice value={null} />
            <div className="mt-1 text-xs text-ink-faint">The standards differ for women and men. Until you choose, the chart uses the men's table. You can change it in Settings.</div>
          </div>
        )}
        {!skills || !any ? (
          <div className="flex h-40 items-center justify-center text-sm text-ink-faint">
            {data && !data.weightSet ? 'Your skills fill in once your weight is set.' : 'Ride with power, and your skills fill in.'}
          </div>
        ) : (
          <>
            <div className="mx-auto w-full max-w-md">
              <SkillsRadar durations={skills.durations} tierLabel={name} />
              <SkillsLegend className="mt-2" />
            </div>
            <div className="grid gap-2 @xs:grid-cols-3">
              {SKILLS.map((s) => {
                const v = skills.skills[s].recent ?? skills.skills[s].allTime
                return (
                  <div key={s} className="rounded-xl border border-line px-3 py-2">
                    <div className="eyebrow flex items-center gap-1.5 text-ink-faint">
                      <span className="inline-block size-2 rounded-full" style={{ background: `var(${SKILL_COLOR[s]})` }} aria-hidden />
                      {SKILL_LABEL[s]}
                    </div>
                    <div className="font-display text-base font-semibold leading-tight">{v === null ? '—' : name(v)}</div>
                    {v !== null && Math.floor(v) >= 1 && <div className="text-xs text-ink-faint">Like {withArticle(TIER_EXAMPLES[Math.min(7, Math.floor(v) - 1)]!)} rider</div>}
                  </div>
                )
              })}
            </div>
            {type && <div className="text-sm text-ink-dim">The shape says {withArticle(RIDER_TYPE_LABEL[type])}.</div>}
          </>
        )}
        {data && data.weightSet && data.unweighed > 0 && (
          <div className="text-xs text-ink-faint">
            {data.unweighed} older ride{data.unweighed === 1 ? '' : 's'} left out: no weight was set near {data.unweighed === 1 ? 'it' : 'them'}.
          </div>
        )}
      </CardBody>
    </Card>
  )
}

/** The numbers behind the radar: each duration's best, recent and all time. */
export function PowerBestsCard({ data }: { data: PowerSkillsData | undefined }) {
  const skills = data?.skills
  if (!skills || !skills.durations.some((d) => d.allTime !== null)) return null
  const name = (t: number) => tierName(t, skills.sex)
  return (
    <Card data-testid="power-bests">
      <CardHeader title="Best efforts" subtitle="The numbers behind the power skills chart, with the tier each one reaches." />
      <CardBody className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-faint">
            <tr>
              <th className="py-1.5 pr-3 font-normal">Duration</th>
              <th className="py-1.5 pr-3 text-right font-normal">Last 8 weeks</th>
              <th className="py-1.5 pr-3 font-normal">Tier</th>
              <th className="py-1.5 pr-3 text-right font-normal">All time</th>
              <th className="py-1.5 font-normal">Set on</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y divide-line">
            {skills.durations.map((d) => (
              <tr key={d.durationS}>
                <td className="py-1.5 pr-3 text-ink-dim">
                  <span className="mr-1.5 inline-block size-2 rounded-full align-middle" style={{ background: `var(${SKILL_COLOR[d.skill]})` }} aria-hidden />
                  {durationLabel(d.durationS)} <span className="text-ink-faint">{SKILL_LABEL[d.skill].toLowerCase()}</span>
                </td>
                <td className="py-1.5 pr-3 text-right">{d.recent ? `${d.recent.wkg.toFixed(2)} W/kg · ${Math.round(d.recent.watts)} W` : '—'}</td>
                <td className="py-1.5 pr-3 text-ink-dim">{d.recentTier !== null ? name(d.recentTier) : '—'}</td>
                <td className="py-1.5 pr-3 text-right">{d.allTime ? `${d.allTime.wkg.toFixed(2)} W/kg` : '—'}</td>
                <td className="py-1.5 text-ink-faint">{d.allTime ? formatDate(d.allTime.startedAt) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  )
}
