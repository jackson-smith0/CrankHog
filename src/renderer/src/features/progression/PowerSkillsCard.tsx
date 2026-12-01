// The Fitness tab's power skills: the radar, a tier for each skill, and the
// table behind the chart. The rings are the Allen and Coggan rider standards,
// which differ for women and men, so the rider picks which to rank against.
import { durationLabel, riderType, RIDER_TYPE_LABEL, SKILL_LABEL, SKILLS, tierName } from '@core/progression/power-skills'
import { TIER_EXAMPLES } from '@core/progression/standards'
import type { Sex } from '@core/progression/standards'
import { SkillsLegend, SkillsRadar } from '../../charts/SkillsRadar'
import { updateProfile } from '../../db/athlete-repo'
import type { PowerSkillsData } from '../../db/progression'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Segmented } from '../../ui/Segmented'
import { formatDate } from '../../ui/format'

const STANDARDS_NAME: Record<Sex, string> = { female: "women's", male: "men's" }

export function SexChoice({ value, label = 'Rank me against' }: { value: Sex | null; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-ink-dim">{label}</span>
      <Segmented
        ariaLabel="Rider standards"
        value={value ?? ('' as Sex)}
        onChange={(v) => void updateProfile({ sex: v })}
        options={[
          { value: 'female', label: "Women's standards" },
          { value: 'male', label: "Men's standards" },
        ]}
      />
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
        subtitle={`Your best W/kg at twelve durations, the last 8 weeks against all time, on the Allen and Coggan rider standards${sex ? ` (${STANDARDS_NAME[sex]})` : ''}. Each ring is the floor of the next tier.`}
      />
      <CardBody className="space-y-4">
        {sex === null && (
          <div className="rounded-xl border border-line bg-panel-2 px-4 py-3">
            <SexChoice value={null} />
            <div className="mt-1 text-xs text-ink-faint">The standards differ for women and men. Until you choose, the chart uses the men's table. You can change it in Settings.</div>
          </div>
        )}
        {!skills || !any ? (
          <div className="flex h-40 items-center justify-center text-sm text-ink-faint">Ride with power and set your weight, and your skills fill in.</div>
        ) : (
          <>
            <div className="space-y-4">
              <div className="mx-auto w-full max-w-md">
                <SkillsRadar durations={skills.durations} tierLabel={name} />
                <SkillsLegend className="mt-2 justify-center" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {SKILLS.map((s) => {
                  const v = skills.skills[s].recent ?? skills.skills[s].allTime
                  return (
                    <div key={s} className="rounded-xl border border-line px-4 py-2.5">
                      <div className="eyebrow text-ink-faint">{SKILL_LABEL[s]}</div>
                      <div className="font-display text-xl font-semibold">{v === null ? '—' : name(v)}</div>
                      {v !== null && Math.floor(v) >= 1 && <div className="text-xs text-ink-faint">Like a {TIER_EXAMPLES[Math.min(7, Math.floor(v) - 1)]} rider</div>}
                    </div>
                  )
                })}
              </div>
              {type && <div className="text-sm text-ink-dim">The shape says {type === 'all-rounder' ? 'an' : 'a'} {RIDER_TYPE_LABEL[type]}.</div>}
            </div>
            <div className="overflow-x-auto">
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
            </div>
          </>
        )}
      </CardBody>
    </Card>
  )
}
