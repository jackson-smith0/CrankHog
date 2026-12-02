import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { naturalVoicesStore } from './natural-voices'
import { LATE_FALLBACK_MS, speak, stopSpeaking, type SpeakOpts } from './tts'

/** Records what a line schedules: each chunk's source, when it starts, and whether it was stopped. */
class FakeAudioContext {
  static made: FakeAudioContext[] = []
  currentTime = 5
  state = 'running'
  destination = {}
  sources: { start: number; duration: number; stopped: boolean; onended: (() => void) | null }[] = []
  constructor() {
    FakeAudioContext.made.push(this)
  }
  resume = () => Promise.resolve()
  createGain() {
    return { gain: { value: 1 }, connect: (n: unknown) => n, disconnect: () => undefined }
  }
  createBuffer(_channels: number, length: number, rate: number) {
    return { duration: length / rate, copyToChannel: () => undefined }
  }
  createBufferSource() {
    const s = { start: NaN, duration: 0, stopped: false, onended: null as (() => void) | null }
    this.sources.push(s)
    return {
      set buffer(b: { duration: number }) {
        s.duration = b.duration
      },
      connect: (n: unknown) => n,
      start: (at: number) => (s.start = at),
      stop: () => (s.stopped = true),
      set onended(fn: (() => void) | null) {
        s.onended = fn
      },
      get onended() {
        return s.onended
      },
    }
  }
}

/** A second of "speech": four bursts, so the jaw has beats to follow. */
function speechPcm(rate = 1000): Float32Array {
  const pcm = new Float32Array(rate)
  for (const start of [0, 250, 500, 750]) for (let i = start; i < start + 150; i++) pcm[i] = Math.sin(i) * 0.5
  return pcm
}

let calls: { channel: string; req: unknown }[]
let sayResult: (text: string) => unknown
let macSaid: string[]
/** Whether a Mac line ends by itself (a moment after it starts). */
let macEnds: boolean
let macCancels: number

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

function install() {
  calls = []
  macSaid = []
  macEnds = true
  macCancels = 0
  sayResult = () => ({ ok: true, pcm: speechPcm(), sampleRate: 1000 })
  const bridge = {
    platform: 'electron',
    invoke: (channel: string, req: unknown) => {
      calls.push({ channel, req })
      if (channel === 'voices.say') return Promise.resolve(sayResult((req as { text: string }).text))
      return Promise.resolve({ ok: true })
    },
    on: () => () => undefined,
    send: () => undefined,
  }
  window.crankhog = bridge as unknown as CrankHogBridge
  vi.stubGlobal('AudioContext', FakeAudioContext)
  class Utterance {
    voice: unknown = null
    rate = 1
    pitch = 1
    volume = 1
    onend: (() => void) | null = null
    onerror: (() => void) | null = null
    onboundary: unknown = null
    constructor(public text: string) {}
  }
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [],
    speak: (u: Utterance) => {
      macSaid.push(u.text)
      if (macEnds) setTimeout(() => u.onend?.(), 0)
    },
    cancel: () => {
      macCancels++
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })
}

/** The page keeps one audio context: the sources a line scheduled are the ones made after `from`. */
const sourcesSince = (from: number) => FakeAudioContext.made.at(-1)!.sources.slice(from)
const sourceCount = () => FakeAudioContext.made.at(-1)?.sources.length ?? 0

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
const natural = { voiceName: null, rate: 1.05, volume: 0.9, voiceEngine: 'natural', naturalVoice: null } as const
const fenrir = { rate: 1.15, pitch: 0.9, preferVoices: ['Fred'], naturalVoice: 'am_fenrir' }
const sayCalls = () => calls.filter((c) => c.channel === 'voices.say').map((c) => c.req as { text: string; voice: string; speed: number })

beforeEach(() => {
  install()
  naturalVoicesStore.setState({ state: 'ready', totalBytes: 1 }, true)
})
afterEach(() => {
  stopSpeaking()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('speak with the natural voices', () => {
  it("asks for the line in chunks, in the coach's voice and speed, and plays them back to back", async () => {
    const onEnd = vi.fn()
    const from = sourceCount()
    expect(speak('Here, in the half-light of the garage, a lone rider stirs. Let us watch quietly.', { prefs: natural, hint: fenrir, onEnd })).toBe(true)
    expect(sayCalls()).toEqual([
      { text: 'Here, in the half-light of the garage, a lone rider stirs.', voice: 'am_fenrir', speed: 1.21 },
      { text: 'Let us watch quietly.', voice: 'am_fenrir', speed: 1.21 },
    ])
    await settle()
    const [a, b] = sourcesSince(from)
    expect(b!.start).toBeCloseTo(a!.start + a!.duration)
    expect(onEnd).not.toHaveBeenCalled()
    b!.onended?.()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(macSaid).toEqual([])
  })

  it('moves the jaw with the beats in the audio', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const onWord = vi.fn()
    speak('Ten seconds.', { prefs: natural, hint: fenrir, onWord })
    await vi.runOnlyPendingTimersAsync()
    await vi.runOnlyPendingTimersAsync()
    await vi.advanceTimersByTimeAsync(1500)
    expect(onWord).toHaveBeenCalledTimes(4)
  })

  it('falls back to a Mac voice when the voice process fails before a word', async () => {
    sayResult = () => ({ ok: false, error: 'The voice process quit' })
    const onEnd = vi.fn()
    expect(speak('Ten seconds.', { prefs: natural, hint: fenrir, onEnd })).toBe(true)
    await settle()
    expect(macSaid).toEqual(['Ten seconds.'])
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('stops where it got to when a later chunk fails', async () => {
    sayResult = (text) => (text.startsWith('Let') ? { ok: false, error: 'hushed' } : { ok: true, pcm: speechPcm(), sampleRate: 1000 })
    const onEnd = vi.fn()
    const from = sourceCount()
    speak('Here, in the half-light of the garage, a lone rider stirs. Let us watch quietly.', { prefs: natural, hint: fenrir, onEnd })
    await settle()
    expect(sourcesSince(from)).toHaveLength(1)
    expect(onEnd).not.toHaveBeenCalled()
    sourcesSince(from)[0]!.onended?.()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(macSaid).toEqual([])
  })

  it('tells the voice process to forget the rest of a failed line before the next line can start', async () => {
    const second = deferred<unknown>()
    sayResult = (text) => (text.startsWith('Let') ? second.promise : { ok: true, pcm: speechPcm(), sampleRate: 1000 })
    const next = vi.fn()
    speak('Here, in the half-light of the garage, a lone rider stirs. Let us watch quietly.', {
      prefs: natural,
      hint: fenrir,
      // what the coach's queue does: start the next line as soon as this one ends
      onEnd: () => speak('Go.', { prefs: natural, hint: fenrir, onEnd: next }),
    })
    await settle()
    // the first chunk has played out by the time the second fails
    FakeAudioContext.made.at(-1)!.currentTime += 10
    second.resolve({ ok: false, error: 'The natural voice took too long' })
    await settle()
    const hush = calls.findIndex((c) => c.channel === 'voices.hush')
    const go = calls.findIndex((c) => c.channel === 'voices.say' && (c.req as { text: string }).text === 'Go.')
    expect(hush).toBeGreaterThan(-1)
    expect(go).toBeGreaterThan(hush)
  })

  it('cuts off a natural line still playing when the next line starts, rather than talk over it', async () => {
    const first = vi.fn()
    const from = sourceCount()
    speak('Here, in the half-light of the garage, a lone rider stirs. Let us watch quietly.', { prefs: natural, hint: fenrir, onEnd: first })
    await settle()
    const playing = sourcesSince(from)
    expect(playing).toHaveLength(2)
    // the coach's queue gave up waiting on it (its watchdog) and moves on
    speak('Ten seconds.', { prefs: natural, hint: fenrir })
    expect(playing.every((s) => s.stopped)).toBe(true)
    expect(first).toHaveBeenCalledTimes(1)
    const hush = calls.findIndex((c) => c.channel === 'voices.hush')
    const ten = calls.findIndex((c) => c.channel === 'voices.say' && (c.req as { text: string }).text === 'Ten seconds.')
    expect(ten).toBeGreaterThan(hush)
    await settle()
    expect(sourcesSince(from)).toHaveLength(3)
  })

  it('never says a replaced line with a Mac voice when it fails late', async () => {
    const slow = deferred<unknown>()
    sayResult = (text) => (text === 'Ten seconds.' ? slow.promise : { ok: true, pcm: speechPcm(), sampleRate: 1000 })
    speak('Ten seconds.', { prefs: natural, hint: fenrir })
    speak('Go.', { prefs: natural, hint: fenrir })
    slow.resolve({ ok: false, error: 'hushed' })
    await settle()
    expect(macSaid).toEqual([])
  })

  it('drops a line that fails too late to be worth saying, rather than say it late with a Mac voice', async () => {
    const slow = deferred<unknown>()
    sayResult = () => slow.promise
    const onEnd = vi.fn()
    // the clock pinned from the start: read live, a tick between this test's reading and speak()'s own made the line
    // exactly LATE_FALLBACK_MS late, not past it, and the Mac voice said it (the v1.6.1 tag run)
    const t0 = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0)
    speak('Ten seconds.', { prefs: natural, hint: fenrir, onEnd })
    now.mockReturnValue(t0 + LATE_FALLBACK_MS + 1)
    slow.resolve({ ok: false, error: 'The natural voice took too long' })
    await settle()
    expect(macSaid).toEqual([])
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('cuts off a Mac line still speaking when a natural line starts', async () => {
    macEnds = false
    speak('Ten seconds.', { prefs: { ...natural, voiceEngine: 'mac' }, hint: fenrir })
    const before = macCancels
    speak('Go.', { prefs: natural, hint: fenrir })
    expect(macCancels).toBe(before + 1)
  })

  it('cuts off, and tells the voice process to forget the rest', async () => {
    const onEnd = vi.fn()
    const from = sourceCount()
    speak('Here, in the half-light of the garage, a lone rider stirs. Let us watch quietly.', { prefs: natural, hint: fenrir, onEnd })
    await settle()
    stopSpeaking()
    expect(sourcesSince(from)).toHaveLength(2)
    expect(sourcesSince(from).every((s) => s.stopped)).toBe(true)
    expect(calls.some((c) => c.channel === 'voices.hush')).toBe(true)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })
})

describe('speak keeps a Mac voice', () => {
  const said = async (opts: Partial<SpeakOpts>) => {
    speak('Ten seconds.', { prefs: natural, hint: fenrir, ...opts })
    await settle()
    return { mac: macSaid, natural: sayCalls().length }
  }

  it('until the natural voices are downloaded', async () => {
    naturalVoicesStore.setState({ state: 'downloading', receivedBytes: 1, totalBytes: 2 }, true)
    expect(await said({})).toEqual({ mac: ['Ten seconds.'], natural: 0 })
  })

  it('when the rider chose Mac voices', async () => {
    expect(await said({ prefs: { ...natural, voiceEngine: 'mac' } })).toEqual({ mac: ['Ten seconds.'], natural: 0 })
  })

  it('for a coach with a novelty voice Kokoro has nothing like', async () => {
    expect(await said({ hint: { rate: 1.15, pitch: 1.3, preferVoices: ['Bahh'], naturalVoice: null } })).toEqual({ mac: ['Ten seconds.'], natural: 0 })
  })

  it('once the natural voices failed to load (until the next ride or Try again)', async () => {
    naturalVoicesStore.setState({ state: 'error', error: 'bad model', totalBytes: 1 }, true)
    expect(await said({})).toEqual({ mac: ['Ten seconds.'], natural: 0 })
  })

  it('and a Mac line waits behind one still speaking, as Web Speech always did', async () => {
    macEnds = false
    const mac = { ...natural, voiceEngine: 'mac' } as const
    speak('Ten seconds.', { prefs: mac, hint: fenrir })
    const before = macCancels
    speak('Go.', { prefs: mac, hint: fenrir })
    expect(macCancels).toBe(before)
    expect(macSaid).toEqual(['Ten seconds.', 'Go.'])
  })
})
