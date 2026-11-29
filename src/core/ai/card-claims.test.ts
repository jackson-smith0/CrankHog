import { describe, expect, it } from 'vitest'
import { claimsCard } from './card-claims'

describe('claimsCard', () => {
  it('spots a reply that talks of a card it may not have made', () => {
    for (const text of [
      "I'm proposing that ride in your library. Open the card, hit Apply, then go and ride it.",
      'The file is in Custom workouts. I’m proposing it on **today, Sunday**. Apply the card and sit on 180.',
      'Card is actually coming this time. Apply it and that session lands on today.',
      'I propose we move Thursday to Friday.',
      "I've put the easy spin on your calendar for tomorrow.",
      "Here's what I'd change: drop the intervals, keep the long ride.",
      'Fine. Drafting the plan now, sit tight.',
      'Hit apply and it lands in Custom workouts.',
    ])
      expect(claimsCard(text), text).toBe(true)
  })

  it('lets plain advice, offers and questions through', () => {
    for (const text of [
      'Your form is -20. Rest tomorrow, then ride easy on Thursday.',
      'Pick a number. Say the word and I will put that bastard on the calendar.',
      'Want me to put it on Saturday?',
      'Your report card says the hour is the scandal.',
      'Before I draft it:\n1. How many hours a week?\n2. Which days?',
      'The same rules apply on the bike.',
      "I'll be honest: 300 W for a minute is not a war.",
    ])
      expect(claimsCard(text), text).toBe(false)
  })
})
