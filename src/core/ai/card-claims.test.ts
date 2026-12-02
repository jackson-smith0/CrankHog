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

  // a reply that mentions a card it isn't making ("Making the card…" then nothing, and the rider asks where it is)
  it('lets a card that is none, an earlier one or one for later through', () => {
    for (const text of [
      'Your pending card still demotes Placid to B so Dallas owns the countdown. You have not applied that shit. Leave it, or kill it.',
      'There is **no card** because I did **not** change a goddamn thing.',
      'Words do not print a card. No proposal, no paperwork.',
      "Words don't print a card.",
      'Want **both tagged A**? Say it. I will put the bastard on a card the second you pick one.',
      'Your last card is still sitting there.',
      'Say the word and it goes on a card.',
    ])
      expect(claimsCard(text), text).toBe(false)
  })

  it('still spots a card in this reply next to talk of another', () => {
    for (const text of [
      'There is no excuse. **Card. Now.** Apply it and that session lands on today.',
      'Your pending card is dead. Fine. The new card has both races as A.',
      "Not fake news. Open the card when you're ready.",
    ])
      expect(claimsCard(text), text).toBe(true)
  })
})
