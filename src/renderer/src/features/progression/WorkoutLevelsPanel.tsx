// A workout's level in every category it trains, with the difficulty of its
// primary category for this rider.
import { CATEGORIES, CATEGORY_LABEL, CATEGORY_ZONE, type Levels } from '@core/progression/bands'
import { difficulty, DIFFICULTY_HINT, DIFFICULTY_LABEL } from '@core/progression/difficulty'
import { MAX_LEVEL } from '@core/progression/score'
import type { WorkoutLevels } from '@core/progression/workout-levels'
import { zoneVar } from '../../ui/zones'
import { formatLevel } from './contribution-text'

export function WorkoutLevelsPanel({ levels, rider }: { levels: WorkoutLevels; rider: Levels | null }) {
  const p = levels.primary
  const d = rider ? difficulty(p, p ? levels.levels[p] : 0, rider) : null
  const shown = CATEGORIES.filter((c) => levels.levels[c] >= 0.1)
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-4 py-3" aria-label="Workout levels">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="eyebrow text-ink-faint">Workout level</div>
        <div className="text-sm">
          {p ? (
            <>
              <span className="font-semibold">
                {CATEGORY_LABEL[p]} {formatLevel(levels.levels[p])}
              </span>
              {d && rider && p && (
                <span className="text-ink-dim">
                  {' · '}
                  {DIFFICULTY_LABEL[d]} for you (your level {formatLevel(rider[p])})
                </span>
              )}
            </>
          ) : (
            <span className="text-ink-dim">Recovery: it trains no category</span>
          )}
        </div>
      </div>
      {d && <div className="mt-0.5 text-xs text-ink-faint">{DIFFICULTY_HINT[d]}</div>}
      {shown.length > 0 && (
        <div className="mt-2 space-y-1">
          {shown.map((c) => (
            <div key={c} className="flex items-center gap-3 text-xs">
              <div className="w-20 shrink-0 text-ink-dim">{CATEGORY_LABEL[c]}</div>
              <div className="tabular w-7 shrink-0 text-right font-display font-semibold">{formatLevel(levels.levels[c])}</div>
              <div className="h-2 flex-1 rounded-full bg-panel-3">
                <div className="h-2 rounded-full" style={{ width: `${(Math.min(MAX_LEVEL, levels.levels[c]) / MAX_LEVEL) * 100}%`, background: zoneVar(CATEGORY_ZONE[c]) }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
