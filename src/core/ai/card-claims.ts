// A coach reply that tells the rider about a card it never made. Only a tool
// call makes a card, but a model sometimes writes "I'm proposing it, hit
// Apply" and calls nothing, and the rider is left looking for a card that
// isn't there. The chat spots such a reply and asks the coach once, straight
// away, for the call it described (CARD_NUDGE); if there's still none, the
// rider's next message tells the coach so (NO_CARD_NOTE).

const APOS = `['’]`

/** "open the card", "card is coming", but not a report card or a red card */
const CARD = /(?<!\b(?:report|red|yellow|credit|wild|trump|post|birthday|business|score)\s)\bcards?\b/i

/**
 * A sentence about a card that isn't this reply's: none ("there is no card",
 * "words don't print a card"), an earlier one ("your pending card still
 * demotes Placid"), or one offered for later ("I'll put it on a card the
 * second you pick one"). Talking about those is fine; only a reply that
 * talks as though it has a card needs its call.
 */
const NOT_THIS_REPLY = new RegExp(
  `\\b(?:no|not|never|without|pending|earlier|last|previous|old|existing|if|once|when|the second|the moment|as soon as|say the word)\\b|n${APOS}t\\b`,
  'i',
)

/** Words a reply only uses when it comes with a card: a proposal, a plan draft, or a change it claims to have made. */
const CLAIMS: readonly RegExp[] = [
  // "Apply the card", "open this card"
  /\b(?:apply|open|check)\s+(?:the|this)\s+cards?\b/i,
  // "hit Apply", "press apply"
  /\b(?:hit|press|tap|click|smash|push)\s+(?:the\s+)?apply\b/i,
  // "Apply it and…", "apply the change"
  /\bapply\s+(?:it|that|this|them|the\s+(?:card|change|changes|proposal|draft))\b/i,
  // "I'm proposing", "I've proposed", "I propose"
  new RegExp(`\\bI(?:${APOS}m| am|${APOS}ve| have)?\\s+(?:now\\s+|just\\s+)?propos(?:e|ed|ing)\\b`, 'i'),
  // "here's what I'd change", "here's the draft"
  new RegExp(`\\bhere(?:${APOS}s| is)\\s+(?:what\\s+I${APOS}d\\s+change|the\\s+(?:change|changes|proposal|draft))\\b`, 'i'),
  // "drafting it now", "I'm drafting the plan"
  /\bdrafting\s+(?:it|the\s+plan|your\s+plan|that)\b/i,
  // "I've put it on your calendar", "I've saved that workout" (the coach never changes anything itself)
  new RegExp(`\\bI(?:${APOS}ve| have)\\s+(?:just\\s+)?(?:put|added|moved|scheduled|saved|logged|swapped|dropped|planned)\\b`, 'i'),
]

/** Whether a reply talks as though it came with a card. */
export function claimsCard(text: string): boolean {
  return CLAIMS.some((re) => re.test(text)) || text.split(/(?<=[.!?])\s+|\n+/).some((s) => CARD.test(s) && !NOT_THIS_REPLY.test(s))
}

/** What CrankHog says, straight after a reply that talks of a card it didn't make, to get the call. */
export const CARD_NUDGE =
  "[App] Your reply talks about a card, but it made no tool call, so CrankHog has nothing to show: the rider sees no card. Only a tool call makes one. Make the call now, exactly as your reply describes it, and write nothing else: the rider already has your reply. If your reply wasn't proposing anything or drafting a plan, answer only: no card."

/** The [App] note, in the rider's next message, after a reply that talked of a card and still made none. */
export const NO_CARD_NOTE = 'Your last reply made no tool call, so the rider saw no card from it: words alone never make one.'
