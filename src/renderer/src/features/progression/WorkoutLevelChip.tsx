// "Threshold 5.5 · Productive": a workout's primary category and level, and
// how hard that is against the rider's own level there.
import type { Levels } from '@core/progression/bands'
import { CATEGORY_LABEL } from '@core/progression/bands'
import { difficulty, DIFFICULTY_HINT, DIFFICULTY_LABEL } from '@core/progression/difficulty'
import type { WorkoutLevels } from '@core/progression/workout-levels'
import { cn } from '../../ui/cn'
import { formatLevel } from './contribution-text'

export function WorkoutLevelChip({ levels, rider, className }: { levels: WorkoutLevels | null; rider: Levels | null; className?: string }) {
  // a recovery workout says so in its tags already
  if (!levels?.primary) return null
  const p = levels.primary
  const d = rider ? difficulty(p, levels.levels[p], rider) : null
  const text = `${CATEGORY_LABEL[p]} ${formatLevel(levels.levels[p])}${d ? ` · ${DIFFICULTY_LABEL[d]}` : ''}`
  return (
    <span className={cn('rounded bg-panel-3 px-1.5 py-0.5 text-[10px] font-medium text-ink', className)} title={d ? DIFFICULTY_HINT[d] : undefined} data-testid="workout-level">
      {text}
    </span>
  )
}
