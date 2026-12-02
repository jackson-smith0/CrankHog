// The power skills card's choices and words, shared with Settings.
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

/** "a cat. 3", "an international pro". */
export const withArticle = (noun: string): string => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`
