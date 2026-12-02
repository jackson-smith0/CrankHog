import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { levelsOf } from '@core/progression/bands'
import { powerSkills } from '@core/progression/power-skills'
import { BUILTIN_WORKOUTS } from '@core/workout/builtins'
import { workoutLevels } from '@core/progression/workout-levels'
import { SkillsRadar } from '../../charts/SkillsRadar'
import { LevelBars } from './LevelBars'
import { WorkoutLevelChip } from './WorkoutLevelChip'

afterEach(() => cleanup())

describe('LevelBars', () => {
  it('labels every category with its level', () => {
    render(<LevelBars levels={{ ...levelsOf(1), threshold: 5.46 }} />)
    expect(screen.getByTestId('level-threshold').textContent).toContain('Threshold')
    expect(screen.getByTestId('level-threshold').textContent).toContain('5.5')
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
  })
})

describe('WorkoutLevelChip', () => {
  const th = workoutLevels(BUILTIN_WORKOUTS.find((w) => w.name === 'Threshold 2×20')!, 250)
  it('shows the category, the level and the difficulty for this rider', () => {
    render(<WorkoutLevelChip levels={th} rider={{ ...levelsOf(1), threshold: 5 }} />)
    expect(screen.getByTestId('workout-level').textContent).toBe('Threshold 5.5 · Just right')
  })
  it('leaves out the difficulty before any ride counts, and shows nothing for recovery', () => {
    const { unmount } = render(<WorkoutLevelChip levels={th} rider={null} />)
    expect(screen.getByTestId('workout-level').textContent).toBe('Threshold 5.5')
    unmount()
    const rec = workoutLevels(BUILTIN_WORKOUTS.find((w) => w.name === 'Recovery Spin 30')!, 250)
    render(<WorkoutLevelChip levels={rec} rider={null} />)
    expect(screen.queryByTestId('workout-level')).toBeNull()
  })
})

describe('SkillsRadar', () => {
  it('draws twelve spokes, eight rings, a coloured sector and arc per skill, and both shapes', () => {
    const now = Date.now()
    const p = powerSkills({ rides: [{ startedAt: now, weightKg: 70, mmp: [{ durationS: 300, watts: 300 }, { durationS: 1200, watts: 260 }] }], sex: 'male', now })
    const { container } = render(<SkillsRadar durations={p.durations} />)
    expect(container.querySelectorAll('circle[r]').length).toBeGreaterThanOrEqual(8)
    expect(container.querySelectorAll('line').length).toBe(12)
    // the recent shape is drawn once per skill, clipped to that skill's sector
    expect(container.querySelectorAll('path[clip-path]').length).toBe(3)
    expect(container.querySelectorAll('clipPath').length).toBe(3)
    expect(container.querySelectorAll('path[stroke-dasharray]').length).toBe(1)
    expect(container.querySelector('path[style*="--color-cadence"]')).not.toBeNull()
    expect(container.textContent).toContain('Climb')
  })
})
