// The natural coach voices from the page's side: whether this Mac has them
// (mirrored from main), and saying a line with one.
//
// A line is cut into sentence-sized chunks. All are asked for at once; main's
// voice process makes them in order, and each plays the moment it arrives,
// right after the one before, so the coach starts talking as soon as the
// first sentence is ready.
import { createStore, useStore } from 'zustand'
import type { NaturalVoicesStatus } from '@shared/ipc/contract'
import { speechChunks } from '@core/voice/kokoro-text'
import { speechBeats } from '@core/voice/speech-beats'
import { bridge } from '../platform/bridge'

export const naturalVoicesStore = createStore<NaturalVoicesStatus>(() => ({ state: 'unsupported' }))

export function useNaturalVoices<T>(selector: (s: NaturalVoicesStatus) => T): T {
  return useStore(naturalVoicesStore, selector)
}

export function startNaturalVoicesStatus(): void {
  bridge().on('voices.status', (s) => naturalVoicesStore.setState(s, true))
  void bridge()
    .invoke('voices.status', {})
    .then((s) => naturalVoicesStore.setState(s, true))
    .catch(() => undefined)
}

export async function downloadNaturalVoices(): Promise<void> {
  naturalVoicesStore.setState(await bridge().invoke('voices.download', {}), true)
}

/** Stops the download; what it got so far is kept, and the next download picks up from there. */
export async function stopNaturalVoicesDownload(): Promise<void> {
  naturalVoicesStore.setState(await bridge().invoke('voices.stop', {}), true)
}

export async function removeNaturalVoices(): Promise<void> {
  naturalVoicesStore.setState(await bridge().invoke('voices.remove', {}), true)
}

export const naturalVoicesReady = (): boolean => naturalVoicesStore.getState().state === 'ready'

/**
 * Loads the voice engine ahead of the first line (Settings wants a sample). `retry` (a ride is starting, or the
 * rider pressed Try again) also tries again after the engine failed to load; until then lines use a Mac voice.
 */
export function warmNaturalVoices(opts: { retry?: boolean } = {}): void {
  const state = naturalVoicesStore.getState().state
  if (state !== 'ready' && !(opts.retry && state === 'error')) return
  void bridge()
    .invoke('voices.warm', opts.retry ? { retry: true } : {})
    .catch(() => undefined)
}

let ctx: AudioContext | null = null
function context(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
  return ctx
}

export interface NaturalLine {
  /** Stops the line now; its chunks still waiting are forgotten. */
  cancel(): void
}

export interface SayNaturalOpts {
  voice: string
  speed: number
  volume: number
  /** Once, when the line has been said, cut off, or given up after it started. */
  onEnd: () => void
  /** The line failed before a sound came out: say it another way. onEnd is not called. */
  onFail: () => void
  /** A beat for the caricature's jaw. */
  onWord?: () => void
}

/** Says a line with a natural voice. Null when there is nothing to say or no way to play it. */
export function sayNatural(text: string, opts: SayNaturalOpts): NaturalLine | null {
  const chunks = speechChunks(text)
  const ac = context()
  if (chunks.length === 0 || !ac) return null
  void ac.resume().catch(() => undefined)

  const gain = ac.createGain()
  gain.gain.value = Math.max(0, Math.min(1, opts.volume))
  gain.connect(ac.destination)
  const sources: AudioBufferSourceNode[] = []
  const timers: ReturnType<typeof setTimeout>[] = []
  let over = false
  let started = false
  /** When the next chunk may start, on the audio clock. */
  let nextAt = 0
  let lastEnd: AudioBufferSourceNode | null = null

  const finish = (how: 'end' | 'fail') => {
    if (over) return
    over = true
    for (const t of timers) clearTimeout(t)
    for (const s of sources) {
      s.onended = null
      try {
        s.stop()
      } catch {
        // never started
      }
    }
    gain.disconnect()
    if (how === 'fail') opts.onFail()
    else opts.onEnd()
  }

  const requests = chunks.map((chunk) => bridge().invoke('voices.say', { text: chunk, voice: opts.voice, speed: opts.speed }))
  void (async () => {
    for (const [i, request] of requests.entries()) {
      const res = await request.catch(() => ({ ok: false as const, pcm: undefined, sampleRate: undefined }))
      if (over) return
      if (!res.ok || !res.pcm || !res.sampleRate) {
        // forget this line's other chunks first: finishing may start the next line, whose chunks must not be hushed
        void bridge().invoke('voices.hush', {}).catch(() => undefined)
        // nothing said yet: let the caller use a Mac voice; mid-line: stop where it got to
        if (!started) finish('fail')
        else if (!lastEnd || ac.currentTime >= nextAt) finish('end')
        else lastEnd.onended = () => finish('end')
        return
      }
      const buffer = ac.createBuffer(1, res.pcm.length, res.sampleRate)
      buffer.copyToChannel(res.pcm as Float32Array<ArrayBuffer>, 0)
      const src = ac.createBufferSource()
      src.buffer = buffer
      src.connect(gain)
      const at = Math.max(ac.currentTime + 0.02, nextAt)
      src.start(at)
      sources.push(src)
      started = true
      nextAt = at + buffer.duration
      if (opts.onWord) {
        const onWord = opts.onWord
        const lead = (at - ac.currentTime) * 1000
        for (const beat of speechBeats(res.pcm, res.sampleRate)) timers.push(setTimeout(onWord, lead + beat))
      }
      lastEnd = src
      if (i === requests.length - 1) src.onended = () => finish('end')
    }
  })()

  return {
    cancel: () => {
      if (over) return
      void bridge().invoke('voices.hush', {}).catch(() => undefined)
      finish('end')
    },
  }
}
