// The power skills card's choices and words, shared with Settings.
import { WEIGHT_LOOKAHEAD_DAYS } from '@core/progression/power-skills'
import type { Sex } from '@core/progression/standards'
import { updateProfile } from '../../db/athlete-repo'

/** The standards choice as a picker value: women's, men's, or not set. */
export type StandardsChoice = Sex | 'unset'

export function standardsOptions(short = false): { value: StandardsChoice; label: string }[] {
  return [
    { value: 'female', label: short ? "Women's" : "Women's standards" },
    { value: 'male', label: short ? "Men's" : "Men's standards" },
    { value: 'unset', label: 'Not set' },
  ]
}

/** Saves the standards choice; Not set clears it. */
export function saveStandards(v: StandardsChoice): void {
  void updateProfile({ sex: v === 'unset' ? undefined : v })
}

/**
 * What setting a weight now brings in, after the link to Settings: the rides
 * from the last 90 days (an older ride's snapshot is only the 75 kg default,
 * so it stays out), and every ride after.
 */
export function weightPromptTail(recent: number, unweighed: number, days = WEIGHT_LOOKAHEAD_DAYS): string {
  const older = unweighed - recent
  if (recent === 0) return older > 0 ? `. Rides from more than ${days} days before you set it stay out.` : '.'
  const these = recent === 1 ? `your ride with power from the last ${days} days counts` : `your ${recent} rides with power from the last ${days} days count`
  return `, and ${these}${older > 0 ? `; ${older === 1 ? 'one older ride stays' : `${older} older rides stay`} out` : ''}.`
}

/** "a cat. 3", "an international pro". */
export const withArticle = (noun: string): string => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`
