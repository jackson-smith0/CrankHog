// The natural voices: Kokoro-82M's English speakers, and which one a coach
// uses. Grades are Kokoro's own ratings from its voice list (VOICES.md).

export type KokoroAccent = 'american' | 'british'

export interface KokoroVoice {
  id: string
  name: string
  accent: KokoroAccent
  gender: 'female' | 'male'
  /** Kokoro's quality grade, A to F. */
  grade: string
}

const v = (id: string, grade: string): KokoroVoice => {
  const name = id.slice(3)
  return {
    id,
    name: name.charAt(0).toUpperCase() + name.slice(1),
    accent: id[0] === 'a' ? 'american' : 'british',
    gender: id[1] === 'f' ? 'female' : 'male',
    grade,
  }
}

/** Every English voice the download brings, best first within each group. */
export const KOKORO_VOICES: readonly KokoroVoice[] = [
  v('af_heart', 'A'), v('af_bella', 'A-'), v('af_nicole', 'B-'), v('af_aoede', 'C+'), v('af_kore', 'C+'), v('af_sarah', 'C+'),
  v('af_alloy', 'C'), v('af_nova', 'C'), v('af_sky', 'C-'), v('af_jessica', 'D'), v('af_river', 'D'),
  v('am_fenrir', 'C+'), v('am_michael', 'C+'), v('am_puck', 'C+'), v('am_echo', 'D'), v('am_eric', 'D'), v('am_liam', 'D'),
  v('am_onyx', 'D'), v('am_santa', 'D-'), v('am_adam', 'F+'),
  v('bf_emma', 'B-'), v('bf_isabella', 'C'), v('bf_alice', 'D'), v('bf_lily', 'D'),
  v('bm_george', 'C'), v('bm_fable', 'C'), v('bm_lewis', 'D+'), v('bm_daniel', 'D'),
]

const BY_ID = new Map(KOKORO_VOICES.map((x) => [x.id, x]))

export function kokoroVoice(id: string | null | undefined): KokoroVoice | null {
  return (id && BY_ID.get(id)) || null
}

/** For a coach with no natural voice of its own (a custom coach). */
export const DEFAULT_KOKORO_VOICE = 'af_heart'

/** The voice-related part of a persona's hint (see VoiceHint in src/core/persona/types.ts). */
export interface NaturalHint {
  rate?: number
  /** The coach's natural voice; null keeps a Mac voice (a novelty voice Kokoro has nothing like). */
  naturalVoice?: string | null
}

/**
 * Which natural voice says a line, or null to use a Mac voice for it.
 * The rider's pick wins; then the coach's own; a coach that asked for a Mac
 * voice keeps it unless the rider picked a natural one.
 */
export function resolveNaturalVoice(riderPick: string | null | undefined, hint: NaturalHint | undefined): string | null {
  const pick = kokoroVoice(riderPick)
  if (pick) return pick.id
  if (hint?.naturalVoice === null) return null
  return kokoroVoice(hint?.naturalVoice)?.id ?? DEFAULT_KOKORO_VOICE
}

/** Kokoro's speed for a line: the rider's speed times the coach's, kept where Kokoro still sounds like speech. */
export function kokoroSpeed(riderRate: number, hint: NaturalHint | undefined): number {
  const s = riderRate * (hint?.rate ?? 1)
  return Math.round(Math.max(0.7, Math.min(1.5, s)) * 100) / 100
}
