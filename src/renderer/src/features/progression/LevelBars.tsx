// Seven labelled bars on a 0-10 scale: the progression levels. The bar wears
// the category's zone colour; every number and label stays in text inks.
import { CATEGORIES, CATEGORY_LABEL, CATEGORY_ZONE, type Category, type Levels } from '@core/progression/bands'
import { MAX_LEVEL } from '@core/progression/score'
import { cn } from '../../ui/cn'
import { zoneVar } from '../../ui/zones'
import { formatLevel } from './contribution-text'

export function LevelBars({
  levels,
  compact = false,
  note,
  className,
}: {
  levels: Levels
  compact?: boolean
  /** A short line after the bar (a change, a warning), per category. */
  note?: (c: Category) => string | null
  className?: string
}) {
  return (
    <div className={cn(compact ? 'space-y-1.5' : 'space-y-4', className)} role="list" aria-label="Progression levels">
      {CATEGORIES.map((c) => (
        <div key={c} role="listitem" className="flex items-center gap-3 text-sm" data-testid={`level-${c}`} aria-label={`${CATEGORY_LABEL[c]} ${formatLevel(levels[c])}`}>
          <div className={cn('shrink-0 text-ink-dim', compact ? 'w-20 text-xs' : 'w-24')}>{CATEGORY_LABEL[c]}</div>
          <div className={cn('tabular shrink-0 text-right font-display font-semibold', compact ? 'w-7 text-sm' : 'w-9 text-lg')}>{formatLevel(levels[c])}</div>
          <div className="relative flex-1">
            <div className={cn('rounded-full bg-panel-3', compact ? 'h-2' : 'h-3')}>
              <div className={cn('rounded-full', compact ? 'h-2' : 'h-3')} style={{ width: `${(Math.min(MAX_LEVEL, levels[c]) / MAX_LEVEL) * 100}%`, background: zoneVar(CATEGORY_ZONE[c]) }} />
            </div>
            {!compact && note?.(c) && <div className="absolute right-0 top-full mt-0.5 text-[11px] leading-none text-ink-faint">{note(c)}</div>}
          </div>
        </div>
      ))}
      {!compact && (
        <div className="flex items-center gap-3 text-[11px] text-ink-faint" aria-hidden>
          <div className="w-24 shrink-0" />
          <div className="w-9 shrink-0" />
          <div className="tabular flex flex-1 justify-between">
            {[0, 2, 4, 6, 8, 10].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
