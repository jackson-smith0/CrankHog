import type { Skill } from '@core/progression/power-skills'

/** Categorical series slots 1-3 (validated all-pairs in both modes). */
export const SLOT = ['--color-cadence', '--color-power', '--color-speed'] as const

/** The power skills wear the three validated slots: sprint blue, attack green, climb orange. */
export const SKILL_COLOR: Readonly<Record<Skill, string>> = {
  sprint: '--color-cadence',
  attack: '--color-speed',
  climb: '--color-power',
}
