// How hard a workout is for this rider: its level in its primary category
// against the rider's training level there. The internal keys predate the
// labels; only the labels are shown.

import type { Category, Levels } from './bands'

export type Difficulty = 'recovery' | 'achievable' | 'productive' | 'stretch' | 'breakthrough' | 'notRecommended'

export const DIFFICULTY_LABEL: Readonly<Record<Difficulty, string>> = {
  recovery: 'Easy',
  achievable: 'Doable',
  productive: 'Just right',
  stretch: 'Hard',
  breakthrough: 'Very hard',
  notRecommended: 'Too hard for now',
}

export const DIFFICULTY_HINT: Readonly<Record<Difficulty, string>> = {
  recovery: 'Easy riding: it trains no category.',
  achievable: 'At or below your level. Good for a busy or tired day.',
  productive: 'Up to one level above yours. This is what raises your level.',
  stretch: 'One to two levels above yours. Expect it to hurt, and rest after.',
  breakthrough: 'Two to three levels above yours. Save it for a fresh day.',
  notRecommended: 'More than three levels above yours. You will probably not finish it.',
}

/** The difficulty of a workout whose primary category is `primary` at `workoutLevel`, for a rider at `levels`. */
export function difficulty(primary: Category | null, workoutLevel: number, levels: Levels): Difficulty {
  if (primary === null) return 'recovery'
  const gap = workoutLevel - levels[primary]
  if (gap <= 0) return 'achievable'
  if (gap <= 1) return 'productive'
  if (gap <= 2) return 'stretch'
  if (gap <= 3) return 'breakthrough'
  return 'notRecommended'
}
