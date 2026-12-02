import { describe, expect, it } from 'vitest'
import { weightPromptTail, withArticle } from './power-skills-copy'

describe('weightPromptTail', () => {
  it('promises only the rides a weight set now brings in: the last 90 days', () => {
    expect(weightPromptTail(1, 1)).toBe(', and your ride with power from the last 90 days counts.')
    expect(weightPromptTail(12, 12)).toBe(', and your 12 rides with power from the last 90 days count.')
    expect(weightPromptTail(12, 40)).toBe(', and your 12 rides with power from the last 90 days count; 28 older rides stay out.')
    expect(weightPromptTail(2, 3)).toBe(', and your 2 rides with power from the last 90 days count; one older ride stays out.')
  })
  it('says older rides stay out when none are recent, and nothing more with no rides', () => {
    expect(weightPromptTail(0, 30)).toBe('. Rides from more than 90 days before you set it stay out.')
    expect(weightPromptTail(0, 0)).toBe('.')
  })
})

describe('withArticle', () => {
  it('picks a or an', () => {
    expect(withArticle('international pro')).toBe('an international pro')
    expect(withArticle('cat. 3')).toBe('a cat. 3')
    expect(withArticle('all-rounder')).toBe('an all-rounder')
  })
})
