// The natural coach voices, as main runs them: the download (with progress for
// Settings), and the voice process that turns text into audio for the page.
import { rm } from 'node:fs/promises'
import type { NaturalVoicesStatus } from '@shared/ipc/contract'
import type { CoachPrefs } from '@shared/settings'
import { bytesOnDisk, downloadAll, hasAll, type DownloadFile, type Fetch } from './download'
import type { FromWorker, ToWorker } from './protocol'

/** The voice process as the service sees it (an Electron utilityProcess; a fake in tests). */
export interface VoiceProcess {
  post(msg: ToWorker): void
  onMessage(listener: (msg: FromWorker) => void): void
  onExit(listener: () => void): void
  kill(): void
}

export interface Timers {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

export interface NaturalVoicesDeps {
  files: readonly DownloadFile[]
  /** userData/voices/<model folder> */
  dir: string
  runtimeDir: string
  fetch: Fetch
  spawn: () => VoiceProcess
  onStatus: (status: NaturalVoicesStatus) => void
  timers?: Timers
  /** CPU threads for the engine. */
  threads?: number
  /** True while the process should stay loaded however quiet the coach is (see holdForRide). */
  hold?: () => boolean
}

/** The voice process lets go of its memory (about 800 MB with the model loaded) after this long without a line, unless held. */
export const IDLE_STOP_MS = 5 * 60_000
/**
 * The engine gets this long for each chunk, from when it starts on it (chunks queued behind it aren't on the
 * clock). Past it, the engine is stuck: the process is started afresh, and the chunk given up on (the page says
 * the line with a Mac voice, or drops it if it's too late).
 */
export const SAY_TIMEOUT_MS = 15_000
/** An engine that hasn't loaded by this long after its process started counts as failing to load (it takes about 2 s). */
export const LOAD_TIMEOUT_MS = 30_000

/**
 * Whether to keep the voice process loaded through a quiet stretch: a ride is on, and the coach is speaking in a
 * natural voice. A ride with Mac voices, or with the coach or its voice off, lets it go after IDLE_STOP_MS.
 */
export function holdForRide(riding: boolean, coach: Pick<CoachPrefs, 'enabled' | 'voice' | 'voiceEngine'>): boolean {
  return riding && coach.enabled && coach.voice && coach.voiceEngine === 'natural'
}
const PROGRESS_EVERY_MS = 250

const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }

interface Pending {
  resolve: (r: { pcm: Float32Array; sampleRate: number }) => void
  reject: (e: Error) => void
}

interface Proc {
  p: VoiceProcess
  /** Settles once the engine has loaded, or failed to. */
  ready: Promise<void>
  loaded: boolean
  fail: (e: Error) => void
  loadTimer: unknown
  /** The chunk the engine is making, and its clock: kept even if the page let go of the chunk, so a stuck engine is still caught. */
  working: { id: number; timer: unknown } | null
}

export class NaturalVoices {
  private status: NaturalVoicesStatus
  private readonly total: number
  private readonly timers: Timers
  private download: { abort: AbortController; done: Promise<void> } | null = null
  private proc: Proc | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private idle: unknown = null
  /** Set while remove() runs: nothing new starts, so nothing outlives the voices it is deleting. */
  private removing = false

  constructor(private readonly deps: NaturalVoicesDeps) {
    this.total = deps.files.reduce((n, f) => n + f.size, 0)
    this.timers = deps.timers ?? realTimers
    this.status = { state: 'absent', totalBytes: this.total }
  }

  /** Looks at what's on disk. */
  async init(): Promise<NaturalVoicesStatus> {
    if (this.status.state !== 'absent') return this.status
    if (await hasAll(this.deps.files, this.deps.dir)) this.set({ state: 'ready', totalBytes: this.total })
    else this.set(this.absent(await bytesOnDisk(this.deps.files, this.deps.dir)))
    return this.status
  }

  get(): NaturalVoicesStatus {
    return this.status
  }

  /** Starts or resumes the download; returns at once. */
  startDownload(): NaturalVoicesStatus {
    if (this.removing || (this.status.state !== 'absent' && this.status.state !== 'failed')) return this.status
    const abort = new AbortController()
    let received = this.status.receivedBytes ?? 0
    let lastEmit = 0
    this.set({ state: 'downloading', receivedBytes: received, totalBytes: this.total })
    const done = downloadAll(this.deps.files, this.deps.dir, {
      fetch: this.deps.fetch,
      signal: abort.signal,
      onBytes: (n) => {
        received = n
        const now = Date.now()
        if (now - lastEmit >= PROGRESS_EVERY_MS) {
          lastEmit = now
          this.set({ state: 'downloading', receivedBytes: n, totalBytes: this.total })
        }
      },
    }).then(
      () => {
        if (this.download?.abort !== abort) return
        this.download = null
        this.set({ state: 'ready', totalBytes: this.total })
      },
      (err: unknown) => {
        if (this.download?.abort !== abort) return
        this.download = null
        this.set({ state: 'failed', error: err instanceof Error ? err.message : String(err), receivedBytes: received, totalBytes: this.total })
      },
    )
    this.download = { abort, done }
    return this.status
  }

  /** Stops a download, keeping what it got: the next download picks up from there. */
  async stopDownload(): Promise<NaturalVoicesStatus> {
    if (!this.download) return this.status
    await this.cancelDownload()
    this.set(this.absent(await bytesOnDisk(this.deps.files, this.deps.dir)))
    return this.status
  }

  /** Stops a download and deletes the voices, part-downloaded files and all. */
  async remove(): Promise<NaturalVoicesStatus> {
    this.removing = true
    try {
      this.stopProcess()
      await this.cancelDownload()
      await rm(this.deps.dir, { recursive: true, force: true })
    } finally {
      this.removing = false
    }
    this.set(this.absent(0))
    return this.status
  }

  /** Makes one chunk of a line. Chunks are made in the order asked. Refused at once unless the voices are ready (downloaded, and the engine hasn't failed). */
  say(text: string, voice: string, speed: number): Promise<{ pcm: Float32Array; sampleRate: number }> {
    if (this.removing) return Promise.reject(new Error('The natural voices are being removed'))
    if (this.status.state !== 'ready') return Promise.reject(new Error(this.status.state === 'error' ? this.status.error : 'The natural voices aren’t downloaded'))
    const proc = this.ensureProcess()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      // a line waits for the engine to load (one that fails to load fails every waiting line); a chunk hushed
      // meanwhile is never sent, so the engine doesn't make it ahead of the next line's
      proc.ready.then(
        () => {
          if (this.pending.has(id) && this.proc === proc) proc.p.post({ type: 'say', id, text, voice, speed })
        },
        (err: Error) => this.settle(id, err),
      )
    })
  }

  /** Forgets every chunk still waiting: the coach was cut off. */
  hush(): void {
    this.proc?.p.post({ type: 'hush' })
    for (const id of [...this.pending.keys()]) this.settle(id, new Error('hushed'))
  }

  /**
   * Loads the engine ahead of the first line. After the engine failed to load, the voices stay on a Mac voice
   * (no new process per line) until `retry`: a ride is starting, or the rider pressed Try again.
   */
  warm(retry = false): boolean {
    if (this.removing) return false
    if (retry && this.status.state === 'error') this.set({ state: 'ready', totalBytes: this.total })
    if (this.status.state !== 'ready') return false
    this.ensureProcess()
    return true
  }

  /** Does the engine load in this build? A short-lived process of its own, no model needed. */
  check(spawn: () => VoiceProcess = this.deps.spawn): Promise<{ ok: boolean; runtime: string | null; error: string | null }> {
    return new Promise((resolve) => {
      const p = spawn()
      const done = (r: { ok: boolean; runtime: string | null; error: string | null }) => {
        this.timers.clear(timer)
        p.kill()
        resolve(r)
      }
      const timer = this.timers.set(() => done({ ok: false, runtime: null, error: 'timeout' }), 10_000)
      p.onMessage((m) => {
        if (m.type === 'probe') done({ ok: true, runtime: m.runtime, error: null })
        else if (m.type === 'error') done({ ok: false, runtime: null, error: m.message })
      })
      p.onExit(() => done({ ok: false, runtime: null, error: 'the voice process quit' }))
      p.post({ type: 'probe', runtimeDir: this.deps.runtimeDir })
    })
  }

  dispose(): void {
    this.download?.abort.abort()
    this.download = null
    this.stopProcess()
  }

  private set(status: NaturalVoicesStatus): void {
    this.status = status
    this.deps.onStatus(status)
  }

  private absent(receivedBytes: number): NaturalVoicesStatus {
    return receivedBytes > 0 ? { state: 'absent', totalBytes: this.total, receivedBytes } : { state: 'absent', totalBytes: this.total }
  }

  /** Aborts a download and waits for it to let go of its files. */
  private async cancelDownload(): Promise<void> {
    const d = this.download
    this.download = null
    if (!d) return
    d.abort.abort()
    await d.done.catch(() => undefined)
  }

  private ensureProcess(): Proc {
    this.touch()
    if (this.proc) return this.proc
    const p = this.deps.spawn()
    let settle!: { resolve: () => void; reject: (e: Error) => void }
    const ready = new Promise<void>((resolve, reject) => (settle = { resolve, reject }))
    // nobody may be waiting on it yet (warm)
    ready.catch(() => undefined)
    const proc: Proc = { p, ready, loaded: false, fail: (e) => settle.reject(e), loadTimer: null, working: null }
    proc.loadTimer = this.timers.set(() => {
      if (!proc.loaded) this.engineFailed(proc, 'The voice engine took too long to load')
    }, LOAD_TIMEOUT_MS)
    p.onMessage((m) => {
      if (m.type === 'ready') {
        proc.loaded = true
        this.timers.clear(proc.loadTimer)
        settle.resolve()
      } else if (m.type === 'started') this.startClock(proc, m.id)
      else if (m.type === 'audio') {
        this.stopClock(proc, m.id)
        this.settle(m.id, null, { pcm: m.pcm, sampleRate: m.sampleRate })
      } else if (m.type === 'error' && m.id === null) this.engineFailed(proc, m.message)
      else if (m.type === 'error' && m.id !== null) {
        this.stopClock(proc, m.id)
        this.settle(m.id, new Error(m.message))
      }
    })
    p.onExit(() => {
      if (this.proc !== proc) return
      if (!proc.loaded) return this.engineFailed(proc, 'The voice process quit while loading')
      // it crashed mid-line: the next line starts it again
      this.proc = null
      this.clearClocks(proc)
      for (const id of [...this.pending.keys()]) this.settle(id, new Error('The voice process quit'))
    })
    p.post({ type: 'init', runtimeDir: this.deps.runtimeDir, voicesDir: this.deps.dir, threads: this.deps.threads ?? 4 })
    this.proc = proc
    return proc
  }

  /** The engine didn't load: every waiting line fails, and lines use a Mac voice until warm(retry). */
  private engineFailed(proc: Proc, message: string): void {
    if (this.proc !== proc) return
    const err = new Error(message)
    proc.fail(err)
    for (const id of [...this.pending.keys()]) this.settle(id, err)
    this.stopProcess()
    this.set({ state: 'error', error: message, totalBytes: this.total })
  }

  /** The engine began a chunk: it has SAY_TIMEOUT_MS from now. */
  private startClock(proc: Proc, id: number): void {
    if (proc.working) this.timers.clear(proc.working.timer)
    proc.working = { id, timer: this.timers.set(() => this.stuck(proc, id), SAY_TIMEOUT_MS) }
  }

  private stopClock(proc: Proc, id: number): void {
    if (proc.working?.id !== id) return
    this.timers.clear(proc.working.timer)
    proc.working = null
  }

  private stuck(proc: Proc, id: number): void {
    if (this.proc !== proc || proc.working?.id !== id) return
    proc.working = null
    this.settle(id, new Error('The natural voice took too long'))
    // start afresh, so the lines after it aren't stuck behind it
    this.stopProcess()
    this.ensureProcess()
  }

  private settle(id: number, err: Error | null, audio?: { pcm: Float32Array; sampleRate: number }): void {
    const job = this.pending.get(id)
    if (!job) return
    this.pending.delete(id)
    if (err) job.reject(err)
    else job.resolve(audio!)
    if (this.proc) this.touch()
  }

  /** Restarts the idle clock: the process goes after a while without lines, unless it is held (a ride with natural voices). */
  private touch(): void {
    if (this.idle !== null) this.timers.clear(this.idle)
    this.idle = this.timers.set(() => {
      this.idle = null
      if (this.pending.size === 0 && !this.deps.hold?.()) this.stopProcess()
      else this.touch()
    }, IDLE_STOP_MS)
  }

  private stopProcess(): void {
    const proc = this.proc
    this.proc = null
    if (proc) this.clearClocks(proc)
    for (const id of [...this.pending.keys()]) this.settle(id, new Error('The voice process stopped'))
    if (this.idle !== null) this.timers.clear(this.idle)
    this.idle = null
    proc?.p.kill()
  }

  private clearClocks(proc: Proc): void {
    this.timers.clear(proc.loadTimer)
    if (proc.working) this.timers.clear(proc.working.timer)
    proc.working = null
  }
}
